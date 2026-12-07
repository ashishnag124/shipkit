// Step: Cloudflare — account (with the "click Skip" caution) and connect this Mac
// (wrangler login as a job). Only after that has failed once is the code method
// (wrangler login --device) offered, inside the failure box; one panel shows at a time.
import { h, para, term, button, jobPanel, externalLink } from '../ui.js';
import { st, isVerified, counter, part, helperBlock, terminalLine, caution, hasAccountChoice, hasAccount, loginDone } from './_shared.js';

// Connected = cloudflare.connected from main (see loginDone). The shell's own check then decides the ✓.
function connected(view) {
  return loginDone(view, 'cloudflare', ['login-cloudflare', 'login-cloudflare-device'], 'email');
}

// The domain choice made in "What you'll build" decides what "Skip" means here.
// Screen memory: which method is on screen ('device' only after the browser one failed).
const ui = { mode: 'browser' };

// Adds a small link-style button to the job panel's own button row (next to its retry
// button), so the alternative sits inside the one failure area.
function addToFailRow(panel, label, onClick) {
  queueMicrotask(() => {
    const row = panel.querySelector('.sk-row');
    if (!row || row.querySelector('.sk-alt')) return;
    const b = button(label, onClick, { kind: 'link' });
    b.classList.add('sk-alt');
    row.append(b);
  });
}

function skipText(view) {
  const d = st(view).domain || {};
  const keep = d.situation === 'elsewhere-live' && d.dnsPlan !== 'cloudflare';
  if (keep) return 'You chose to leave your domain alone, so if Cloudflare asks you to add a website or domain, click Skip.';
  if (d.situation && d.situation !== 'none') return 'If Cloudflare asks you to add a website or domain, click Skip for now; we\'ll add it together in the next step.';
  return 'If Cloudflare asks you to add a website or domain, click Skip. You don\'t need one here.';
}

export default {
  id: 'cloudflare',
  title: 'Cloudflare',
  applies() { return true; },
  service: 'cloudflare',
  doneWord: 'connected',
  minutes(view) { return isVerified(view, 'cloudflare') ? 0 : hasAccount(view, 'cloudflare') === 'no' ? 10 : 5; },
  ready(view) { return connected(view); },

  render(ctx) {
    const { view } = ctx;
    const cf = st(view).cloudflare || {};
    const isOn = connected(view);
    const has = hasAccount(view, 'cloudflare');
    const n = counter();
    const refreshAfter = async () => { await ctx.refresh(); ctx.rerender(); };
    const body = [
      h('p', null, 'ShipKit connects this Mac to ', term('Cloudflare'),
        '. Stay on the ', h('b', null, 'Free'), ' plan. If a Cloudflare page asks for a card, stop: you don\'t need one here.'),
    ];

    if (!isOn) {
      body.push(hasAccountChoice(ctx, 'cloudflare', 'Cloudflare'));
      if (has === 'no') {
        body.push(part('Make your account', false,
          caution(h('b', null, skipText(view))),
          n.list([
            h('span', null, 'Go to ', externalLink('dash.cloudflare.com/sign-up', 'https://dash.cloudflare.com/sign-up'), ' and sign up with your email.'),
            'Open the email Cloudflare sends you and confirm your address.',
            'Skip any "what do you want to do" questions. Stay on the **Free** plan.',
          ])));
      }
    }

    if (isOn || has) {
      const causes = 'the Cloudflare page was closed before you clicked Allow, you signed in to a different Cloudflare account, or the internet dropped';
      const device = !isOn && ui.mode === 'device';
      let panel;
      if (device) {
        panel = jobPanel({
          key: 'login-cloudflare-device',
          start: (opts) => ctx.call('login.start', { service: 'cloudflare-device', ...(opts || {}) }),
          labels: { start: 'Connect with a code', running: 'Waiting for you to approve in your browser…', done: '', failed: 'Cloudflare didn\'t connect', site: 'Cloudflare', retry: 'Connect with a code', causes },
          bigCode: true,
          onDone: refreshAfter,
          onUpdate: (job) => {
            if (job.state === 'failed') addToFailRow(panel, 'Use the browser page instead', () => { ui.mode = 'browser'; ctx.rerender(); });
          },
        });
      } else {
        panel = jobPanel({
          key: 'login-cloudflare',
          start: (opts) => ctx.call('login.start', { service: 'cloudflare', ...(opts || {}) }),
          labels: { start: 'Connect Cloudflare', running: 'Waiting for you to click Allow in your browser…', done: '', failed: 'Cloudflare didn\'t connect', site: 'Cloudflare', retry: 'Connect Cloudflare', causes },
          bigCode: false,
          small: isOn, // already connected: signing in again is a quiet option, not the main button
          onDone: refreshAfter,
          onUpdate: (job) => {
            if (job.state !== 'failed' || isOn) return;
            addToFailRow(panel, 'Try the code method instead', async () => {
              await ctx.call('login.start', { service: 'cloudflare-device', restart: true });
              ui.mode = 'device';
              ctx.rerender();
            });
          },
        });
      }
      body.push(part('Connect this Mac to Cloudflare', isOn,
        isOn ? para(cf.email ? `Connected as ${cf.email}.` : 'Connected.')
          : device ? para('ShipKit shows a code. Click Copy code & open Cloudflare, paste the code on that page and click Allow, then come back here; ShipKit notices by itself.')
            : para('Click the button. Your browser opens a Cloudflare page (sign in if asked). It lists many permissions — that\'s normal. Click Allow, then come back here; ShipKit notices by itself.'),
        panel,
        isOn ? '' : helperBlock(
          terminalLine('npx wrangler login',
            'Answer y to "Ok to proceed?". A browser page opens — click Allow, then come back to ShipKit.')),
      ));
    }
    return h('div', { class: 'sk-step' }, ...body);
  },
};
