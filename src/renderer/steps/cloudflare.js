// Step: Cloudflare — account (with the "click Skip" caution) and connect this Mac
// (wrangler login as a job; Option A: the code flow, wrangler login --device).
import { h, para, term, jobPanel, externalLink } from '../ui.js';
import { st, isVerified, counter, part, helperBlock, terminalLine, caution, hasAccountChoice, hasAccount, loginDone } from './_shared.js';

// Connected = either login job finished, or the last real check passed, or a login recorded
// the account's email and no check has run since. The shell's own check then decides the ✓.
function connected(view) {
  return loginDone(view, 'cloudflare', ['login-cloudflare', 'login-cloudflare-device'], 'email');
}

// The domain choice made in "What you'll build" decides what "Skip" means here.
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
      h('p', null, term('Cloudflare'),
        ' puts your websites on the internet. Stay on the ', h('b', null, 'Free'), ' plan. If a Cloudflare page asks for a card, stop: you don\'t need one here.'),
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
      body.push(part('Connect this Mac to Cloudflare', isOn,
        isOn ? para(cf.email ? `Connected as ${cf.email}.` : 'Connected.')
          : para('Click the button. Your browser opens a Cloudflare page (sign in if asked). It lists many permissions — that\'s normal. Click Allow, then come back here; ShipKit notices by itself.'),
        jobPanel({
          key: 'login-cloudflare',
          start: (opts) => ctx.call('login.start', { service: 'cloudflare', ...(opts || {}) }),
          labels: { start: 'Connect Cloudflare', running: 'Waiting for you to click Allow in your browser…', done: 'Cloudflare is connected', failed: 'Cloudflare didn\'t connect', site: 'Cloudflare', retry: 'Connect Cloudflare' },
          bigCode: false,
          onDone: refreshAfter,
        }),
      ));
      if (!isOn) {
        body.push(
          h('section', { class: 'sk-option' },
            h('h4', { class: 'sk-option-title' }, 'Option A: connect with a code instead'),
            para({ class: 'sk-hint' }, 'If the browser page never finished, try this. ShipKit shows a code; paste it on the Cloudflare page that opens and click Allow.'),
            jobPanel({
              key: 'login-cloudflare-device',
              start: (opts) => ctx.call('login.start', { service: 'cloudflare-device', ...(opts || {}) }),
              labels: { start: 'Connect with a code', running: 'Waiting for you to approve in your browser…', done: 'Cloudflare is connected', failed: 'Cloudflare didn\'t connect', site: 'Cloudflare', retry: 'Connect with a code' },
              bigCode: true,
              onDone: refreshAfter,
            })),
          helperBlock(
            terminalLine('npx wrangler login',
              'Answer y to "Ok to proceed?". A browser page opens — click Allow, then come back to ShipKit.')),
        );
      }
    }
    return h('div', { class: 'sk-step' }, ...body);
  },
};
