// Step: Cloudflare — account (with the "click Skip" warning) and connect this Mac
// (wrangler login as a job; fallback: the code flow, wrangler login --device).
import { h, para, term, callout, choice, jobPanel, externalLink } from '../ui.js';
import { st, isVerified, counter, part, trouble, terminalLine } from './_shared.js';

let hasAccount = null; // only shapes this screen

function connected(view) {
  const j = view.jobs || {};
  const done = (k) => j[k] && j[k].state === 'done';
  return isVerified(view, 'cloudflare') || done('login-cloudflare') || done('login-cloudflare-device');
}

export default {
  id: 'cloudflare',
  title: 'Cloudflare',
  applies() { return true; },
  service: 'cloudflare',
  minutes(view) { return isVerified(view, 'cloudflare') ? 0 : hasAccount === 'no' ? 10 : 5; },

  render(ctx) {
    const { view } = ctx;
    const cf = st(view).cloudflare || {};
    const isOn = connected(view);
    const n = counter();
    const refreshAfter = async () => { await ctx.refresh(); ctx.rerender(); };
    const body = [
      h('p', null, term('Cloudflare', 'A company that puts websites on the internet and runs the address book for domain names.'),
        ' puts your websites on the internet. It\'s free — stay on the ', h('b', null, 'Free'), ' plan. If a Cloudflare page asks for a card, stop: you don\'t need one here.'),
    ];

    if (!isOn) {
      body.push(
        h('p', { class: 'sk-q' }, 'Do you already have a Cloudflare account?'),
        choice({
          name: 'cf-has-account', value: hasAccount,
          options: [{ value: 'yes', label: 'Yes, I have one' }, { value: 'no', label: 'No, not yet' }],
          onchange: (v) => { hasAccount = v; ctx.rerender(); },
        }),
      );
      if (hasAccount === 'no') {
        body.push(part('Make your account', false,
          callout('warning', h('b', null, 'If Cloudflare asks you to add a website or domain, click Skip — we\'ll do that later (or never, if you chose Don\'t touch it).')),
          n.list([
            h('span', null, 'Go to ', externalLink('dash.cloudflare.com/sign-up', 'https://dash.cloudflare.com/sign-up'), ' and sign up with your email.'),
            'Open the email Cloudflare sends you and confirm your address.',
            'Close or skip any "what do you want to do" questions. Stay on the **Free** plan.',
          ])));
      }
    }

    if (isOn || hasAccount) {
      body.push(part('Connect this Mac to Cloudflare', isOn,
        ...(isOn ? [para(cf.email ? `Connected as ${cf.email}.` : 'Connected.')] : [n.list([
          'Click **Connect Cloudflare** below. Your browser opens a Cloudflare page (sign in if asked).',
          'The page lists many permissions — that\'s normal. Click **Allow**.',
          'Come back to ShipKit. This page notices by itself when you\'re done.',
        ])]),
        jobPanel({
          key: 'login-cloudflare',
          start: (opts) => ctx.call('login.start', { service: 'cloudflare', ...(opts || {}) }),
          labels: { start: 'Connect Cloudflare', running: 'Waiting for you to click Allow in your browser…', done: 'Cloudflare is connected', failed: 'Cloudflare didn\'t connect', site: 'Cloudflare', retry: 'Try again' },
          bigCode: false,
          onDone: refreshAfter,
        }),
        isOn ? '' : trouble(ctx, 'The browser page never finished?',
          para('Use a code instead. Click the button below, then Copy code & open Cloudflare, paste the code there, and click Allow.'),
          jobPanel({
            key: 'login-cloudflare-device',
            start: (opts) => ctx.call('login.start', { service: 'cloudflare-device', ...(opts || {}) }),
            labels: { start: 'Connect with a code', running: 'Waiting for you to approve in your browser…', done: 'Cloudflare is connected', failed: 'Cloudflare didn\'t connect', site: 'Cloudflare', retry: 'Try again' },
            bigCode: true,
            onDone: refreshAfter,
          }),
          terminalLine('npx wrangler login',
            'If it asks "Ok to proceed?", type y and press Return. A browser page opens — click Allow, then come back and press Continue.')),
      ));
    }
    return h('div', { class: 'sk-step' }, ...body);
  },
};
