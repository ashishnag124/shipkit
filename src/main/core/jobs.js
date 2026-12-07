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

export function createJobs({ spawn = nodeSpawn, log = null, now = () => Date.now() } = {}) {
  const jobs = new Map();

  function view(key) {
    const j = jobs.get(key);
    if (!j) return { key, state: 'none', code: null, url: null, tail: '', seconds: 0, progress: null };
    return {
      key: j.key,
      state: j.state,
      code: j.code,
      url: j.url,
      tail: j.lines.slice(-TAIL_LINES).join('\n'),
      seconds: Math.round(((j.ended ?? now()) - j.started) / 1000),
      progress: j.progress ? { ...j.progress } : null,
    };
  }

  function newJob(key, opts) {
    return { key, state: 'running', lines: [], code: null, url: null, progress: null, started: now(), ended: null, proc: null, partial: {}, timers: {}, labels: opts.progressLabel };
  }

  // Store one complete line: redact first, then parse, then keep.
  function addLine(job, raw) {
    const line = redact(raw).trimEnd();
    const p = line.match(PROGRESS_RE);
    if (p) {
      const [done, total] = [Number(p[1]), Number(p[2])];
      job.progress = { done, total, label: p[3] && p[3] !== '-' ? (job.labels?.(p[3]) ?? p[3]) : '' };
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
    job.proc = null;
  }

  // Start (or return the running) job. cmd/args are an argument array, never a shell string.
  // `spawn` overrides the process starter for this job (mock mode).
  function start(key, { cmd, args = [], env, timeoutMs = 15 * 60_000, onDone, progressLabel, spawn: spawnOverride } = {}) {
    const cur = jobs.get(key);
    if (cur && cur.state === 'running') return view(key);
    const job = newJob(key, { progressLabel });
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
  function startTask(key, fn) {
    const cur = jobs.get(key);
    if (cur && cur.state === 'running') return view(key);
    const job = newJob(key, {});
    jobs.set(key, job);
    const api = {
      line: (t) => addLine(job, String(t)),
      progress: (done, total, label = '') => { job.progress = { done, total, label }; },
    };
    Promise.resolve()
      .then(() => fn(api))
      .then((result) => { job.result = result; finish(job, 'done'); })
      .catch((e) => {
        log?.warn?.(`task ${key} failed: ${redact(e?.message)}`);
        finish(job, 'failed', e?.plain ? e.message : 'Something went wrong. Try again, or use Copy diagnostics in Help.');
      });
    return view(key);
  }

  function cancel(key) {
    const j = jobs.get(key);
    if (j && j.state === 'running' && j.proc) {
      j.cancelled = true;
      try { j.proc.kill(); } catch { /* already gone */ }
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
