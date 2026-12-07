// Background jobs (installs, logins, finish): one running job per key, output
// redacted line by line before it is stored or shown. No Electron imports.
import { spawn as nodeSpawn } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { redact } from './secrets.js';

const MAX_LINES = 200;
const TAIL_LINES = 12;
// A line still waiting for its newline is shown once it has been quiet this long
// (prompts like "Press Enter…"); a token split across two chunks arrives much faster.
const PARTIAL_FLUSH_MS = 300;

// eslint-disable-next-line no-control-regex -- terminal escape codes are control characters
export const stripAnsi = (t) => String(t).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r\n?/g, '\n');

// Variables that would make a CLI use a token instead of the person's own login.
export const TOKEN_ENV = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'RAILWAY_TOKEN', 'RAILWAY_API_TOKEN', 'EXPO_TOKEN'];
export function stripTokenEnv(env) {
  const out = { ...env };
  for (const k of TOKEN_ENV) delete out[k];
  return out;
}

// PATH lookup in JS (no shell). Returns the full path or null.
export function which(cmd, env = process.env) {
  if (typeof cmd !== 'string' || !cmd || cmd.includes('/')) return null;
  for (const dir of String(env.PATH || '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    const file = join(dir, cmd);
    try {
      if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return file; }
    } catch { /* not here */ }
  }
  return null;
}

const CODE_RE = /code[^A-Z0-9]{0,20}([A-Z0-9]{4}-[A-Z0-9]{4})\b/i;
const URL_RE = /https:\/\/[^\s"'<>]+/g;
const PROGRESS_RE = /^progress (\d+) (\d+) ?(\S*)$/;

// ---------- why a job failed, in plain words (JobView.reason) ----------
// `opts.retry` is the button to click again (e.g. "Connect GitHub"), `opts.tool` the plain name
// of the program the job runs, `opts.login` true for a login. Never includes raw CLI output.
const NETWORK_RE = /could not resolve host|couldn'?t resolve|getaddrinfo|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network is unreachable|network error|no internet|internet connection|couldn'?t reach|failed to connect|unable to access|download failed|you are offline/i;
const DENIED_RE = /access[_ ]denied|authori[sz]ation (was )?denied|denied by (the )?user|user denied|declined|not authori[sz]ed|login was not completed|cancell?ed by (the )?user|user cancell?ed|(browser|window|page) (was )?closed|aborted/i;

export const GENERIC_REASON = (retry) => `It didn't finish. Click ${retry} again; if it keeps happening, use Copy diagnostics in Help and send it to whoever helps you.`;

export function failureReason(job, opts = {}) {
  const retry = opts.retry || 'the button';
  if (job.cancelled) return `You stopped this. Click ${retry} to start again.`;
  if (job.timedOut) {
    return opts.login
      ? `The browser page wasn't finished in time. Click ${retry} again and finish on the page that opens.`
      : `This took too long and was stopped. Check your internet connection, then click ${retry} again.`;
  }
  if (job.notFound) return `${opts.tool || 'The tool this step needs'} isn't installed yet. Go back to Set up your Mac.`;
  const text = job.lines.join('\n');
  const custom = opts.reason?.(text, job);
  if (custom) return custom;
  if (NETWORK_RE.test(text)) return `ShipKit couldn't reach the internet. Check your Wi-Fi or network, then click ${retry} again.`;
  if (opts.login && DENIED_RE.test(text)) return `The sign-in was closed or not allowed on the website. Click ${retry} again and choose Allow or Authorize on the page that opens.`;
  return GENERIC_REASON(retry);
}

export function createJobs({ spawn = nodeSpawn, log = null, now = () => Date.now() } = {}) {
  const jobs = new Map();
  // Failures per key since the app started (kept across restarts of the job), so the
  // renderer's "Still not working?" survives a reload. Stopping a job yourself doesn't count.
  const failures = new Map();

  function view(key) {
    const j = jobs.get(key);
    if (!j) return { key, state: 'none', code: null, url: null, tail: '', seconds: 0, progress: null, reason: null, waitingOn: null, failures: failures.get(key) || 0 };
    return {
      key: j.key,
      state: j.state,
      code: j.code,
      url: j.url,
      tail: j.lines.slice(-TAIL_LINES).join('\n'),
      seconds: Math.round(((j.ended ?? now()) - j.started) / 1000),
      progress: j.progress ? { ...j.progress } : null,
      reason: j.state === 'failed' ? (j.reason ?? failureReason(j, j.opts)) : null,
      waitingOn: j.state === 'running' ? (j.waitingOn ?? null) : null,
      failures: failures.get(key) || 0,
    };
  }

  function newJob(key, opts) {
    return { key, state: 'running', lines: [], code: null, url: null, progress: null, started: now(), ended: null, proc: null, partial: {}, timers: {}, labels: opts.progressLabel, opts, waitingOn: null, reason: null };
  }

  // Store one complete line: redact first, then parse, then keep.
  function addLine(job, raw) {
    const line = redact(raw).trimEnd();
    const p = line.match(PROGRESS_RE);
    if (p) {
      const [done, total] = [Number(p[1]), Number(p[2])];
      const progress = { done, total, label: p[3] && p[3] !== '-' ? (job.labels?.(p[3]) ?? p[3]) : '' };
      if (job.onProgress) job.onProgress(progress, p[3]);
      else job.progress = progress;
      return;
    }
    if (!line.trim()) return;
    job.lines.push(line);
    if (job.lines.length > MAX_LINES) job.lines.splice(0, job.lines.length - MAX_LINES);
    const code = line.match(CODE_RE);
    if (code) job.code = code[1].toUpperCase();
    const urls = line.match(URL_RE);
    if (urls) job.url = urls[urls.length - 1];
  }

  function flushPartial(job, stream) {
    clearTimeout(job.timers[stream]);
    const rest = job.partial[stream];
    job.partial[stream] = '';
    if (rest) addLine(job, rest);
  }

  function feed(job, stream, chunk) {
    const text = (job.partial[stream] || '') + stripAnsi(chunk);
    const parts = text.split('\n');
    job.partial[stream] = parts.pop();
    for (const l of parts) addLine(job, l);
    clearTimeout(job.timers[stream]);
    if (job.partial[stream]) job.timers[stream] = setTimeout(() => flushPartial(job, stream), PARTIAL_FLUSH_MS);
  }

  function finish(job, state, note) {
    flushPartial(job, 'stdout');
    flushPartial(job, 'stderr');
    if (note) addLine(job, note);
    job.state = state;
    job.ended = now();
    if (state === 'failed' && !job.cancelled) failures.set(job.key, (failures.get(job.key) || 0) + 1);
    job.proc = null;
  }

  // Start (or return the running) job. cmd/args are an argument array, never a shell string.
  // `spawn` overrides the process starter for this job (mock mode).
  // retry/tool/login/reason feed JobView.reason (see failureReason).
  function start(key, { cmd, args = [], env, timeoutMs = 15 * 60_000, onDone, progressLabel, spawn: spawnOverride, retry, tool, login, reason } = {}) {
    const cur = jobs.get(key);
    if (cur && cur.state === 'running') return view(key);
    const job = newJob(key, { progressLabel, retry, tool, login, reason });
    jobs.set(key, job);
    let proc;
    try {
      proc = (spawnOverride || spawn)(cmd, args, { env: env || process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      log?.warn?.(`job ${key} could not start: ${redact(e.message)}`);
      finish(job, 'failed', "Couldn't start this step on your Mac.");
      return view(key);
    }
    job.proc = proc;
    proc.stdout?.on('data', (b) => feed(job, 'stdout', b));
    proc.stderr?.on('data', (b) => feed(job, 'stderr', b));
    let settled = false;
    proc.on('error', (e) => {
      log?.warn?.(`job ${key} error: ${redact(e.message)}`);
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (e.code === 'ENOENT') job.notFound = true;
      finish(job, 'failed', e.code === 'ENOENT' ? "The tool this step needs isn't installed yet." : "This step couldn't run.");
    });
    const timer = setTimeout(() => {
      job.timedOut = true;
      try { proc.kill(); } catch { /* already gone */ }
    }, timeoutMs);
    proc.on('close', async (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      flushPartial(job, 'stdout');
      flushPartial(job, 'stderr');
      job.exit = code;
      if (job.cancelled) return finish(job, 'failed', 'Stopped.');
      if (job.timedOut) return finish(job, 'failed', 'This took too long and was stopped.');
      if (code === 0 && onDone) {
        try { await onDone(job); } catch (e) {
          log?.warn?.(`job ${key} follow-up failed: ${redact(e.message)}`);
          addLine(job, 'Signed in, but a follow-up step did not finish.');
        }
      }
      finish(job, code === 0 ? 'done' : 'failed');
    });
    return view(key);
  }

  // A job that runs JS instead of a process (e.g. finish). fn(api) may call api.line(text)
  // and api.progress(done, total, label); it resolves to the job's result.
  // api.exec(spec, { onProgress }) runs one process (same spec as start) inside the task, its output
  // going to this job; resolves to { code, notFound }. api.sleep(ms) waits, ending early on cancel.
  // api.cancelled() is true once job.cancel was called; a cancelled task fails with "Stopped.".
  // api.waiting(text|null) sets JobView.waitingOn. A thrown error with `reason` sets JobView.reason.
  function startTask(key, fn, { retry } = {}) {
    const cur = jobs.get(key);
    if (cur && cur.state === 'running') return view(key);
    const job = newJob(key, { retry });
    jobs.set(key, job);
    job.wakers = new Set();
    const STOP = new Error('Stopped.');
    const api = {
      line: (t) => addLine(job, String(t)),
      text: () => job.lines.join('\n'),
      progress: (done, total, label = '') => { job.progress = { done, total, label }; },
      waiting: (text) => { job.waitingOn = text || null; },
      cancelled: () => !!job.cancelled,
      sleep: (ms) => new Promise((resolve) => {
        if (job.cancelled) return resolve();
        const wake = () => { clearTimeout(t); job.wakers.delete(wake); resolve(); };
        const t = setTimeout(wake, ms);
        job.wakers.add(wake);
      }),
      exec: (spec, { onProgress } = {}) => new Promise((resolve) => {
        if (job.cancelled) return resolve({ code: null });
        let proc;
        try {
          proc = (spec.spawn || spawn)(spec.cmd, spec.args || [], { env: spec.env || process.env, stdio: ['pipe', 'pipe', 'pipe'] });
        } catch (e) {
          log?.warn?.(`task ${key} could not start a step: ${redact(e.message)}`);
          return resolve({ code: null, notFound: e.code === 'ENOENT' });
        }
        job.proc = proc;
        job.onProgress = onProgress || (() => {});
        job.labels = spec.progressLabel;
        let done = false;
        const end = (res) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          flushPartial(job, 'stdout');
          flushPartial(job, 'stderr');
          job.proc = null;
          job.onProgress = null;
          job.labels = null;
          resolve(res);
        };
        const timer = setTimeout(() => { job.stepTimedOut = true; try { proc.kill(); } catch { /* gone */ } }, spec.timeoutMs ?? 15 * 60_000);
        proc.stdout?.on('data', (b) => feed(job, 'stdout', b));
        proc.stderr?.on('data', (b) => feed(job, 'stderr', b));
        proc.on('error', (e) => end({ code: null, notFound: e.code === 'ENOENT' }));
        proc.on('close', (code) => end({ code }));
      }),
    };
    Promise.resolve()
      .then(() => fn(api))
      .then((result) => {
        if (job.cancelled) throw STOP;
        job.result = result;
        finish(job, 'done');
      })
      .catch((e) => {
        job.waitingOn = null;
        if (job.cancelled) return finish(job, 'failed', 'Stopped.');
        log?.warn?.(`task ${key} failed: ${redact(e?.message)}`);
        if (e?.reason) job.reason = e.reason;
        finish(job, 'failed', e?.plain ? e.message : 'Something went wrong. Try again, or use Copy diagnostics in Help.');
      });
    return view(key);
  }

  function cancel(key) {
    const j = jobs.get(key);
    if (j && j.state === 'running' && (j.proc || j.wakers)) {
      j.cancelled = true;
      if (j.proc) { try { j.proc.kill(); } catch { /* already gone */ } }
      for (const wake of j.wakers || []) wake();
    }
    return view(key);
  }

  // Forget a job (used by `restart`); kills it if running.
  function reset(key) {
    cancel(key);
    jobs.delete(key);
  }

  const all = () => Object.fromEntries([...jobs.keys()].map((k) => [k, view(k)]));
  const get = (key) => jobs.get(key);
  const killAll = () => { for (const k of jobs.keys()) cancel(k); };
  // True while any install, login or finish job is still running (ask before quitting/restarting).
  const hasRunningJobs = () => [...jobs.values()].some((j) => j.state === 'running');

  return { start, startTask, view, cancel, reset, all, get, killAll, hasRunningJobs };
}
