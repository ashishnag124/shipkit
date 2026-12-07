// Step: GitHub — account, connect this Mac (gh auth login --web as a job), git identity.
import { h, para, term, callout, choice, jobPanel, externalLink } from '../ui.js';
import { st, isVerified, rich, counter, part, trouble, terminalLine, asyncButton } from './_shared.js';

let hasAccount = null; // 'yes' | 'no' — only shapes this screen, so it isn't saved
let ident = null; // last git.identity answer
let identLoading = false;

function connected(view) {
  const job = view.jobs && view.jobs['login-github'];
  return isVerified(view, 'github') || (job && job.state === 'done');
}

function loadIdentity(ctx) {
  if (identLoading) return;
  identLoading = true;
  ctx.call('git.identity', {})
    .then((r) => { ident = r; })
    .catch(() => { ident = { error: true }; })
    .finally(() => { identLoading = false; ctx.rerender(); });
}

function identityPart(ctx) {
  if (!ident) { loadIdentity(ctx); return part('Your name on your work', false, para('Looking up your settings…')); }
  if (ident.error) return part('Your name on your work', false, para('We couldn\'t read this yet. Press Continue and it will be checked.'));
  const cur = ident.current || {}, prop = ident.proposed || null;
  const label = (x) => `${x.name || ''} <${x.email}>`;
  const children = [
    para('Every change saved to GitHub carries a name and an email, like a signature.'),
  ];
  if (cur.email) {
    children.push(rich(`Your work is labelled: **${label(cur)}**`));
    if (/@users\.noreply\.github\.com$/i.test(cur.email)) {
      children.push(callout('info', 'This is GitHub\'s private address, so your real email isn\'t shown on your work. It does not change your email account, and nothing is ever sent to it.'));
    }
    if (prop && prop.email && prop.email !== cur.email) {
      children.push(
        h('p', null, 'You could use GitHub\'s ', term('private email', 'An address GitHub makes for you so your real email isn\'t shown publicly on your work. Nothing is ever sent to it.'), ' instead: ', h('b', null, prop.email), '.'),
        callout('info', 'This does not change your email account. It is only the label on your work.'),
        asyncButton('Use the private email', async () => {
          ident = await ctx.call('git.identity', { apply: true });
          ctx.rerender();
        }, { busyLabel: 'Saving…' }),
        para('Happy with the one you have? Then there\'s nothing to do here.'),
      );
    }
  } else if (prop && prop.email) {
    children.push(
      para('This isn\'t set yet, so we\'ll use GitHub\'s private email for you.'),
      callout('info', 'This does not change your email account. It is only the label on your work.'),
      asyncButton('Set it now', async () => {
        ident = await ctx.call('git.identity', { apply: true });
        ctx.rerender();
      }, { kind: 'primary', busyLabel: 'Saving…' }),
    );
  } else {
    children.push(para('This gets set for you once GitHub is connected.'));
  }
  return part('Your name on your work', !!cur.email, ...children);
}

export default {
  id: 'github',
  title: 'GitHub',
  applies() { return true; },
  service: 'github',
  minutes(view) { return isVerified(view, 'github') ? 0 : hasAccount === 'no' ? 10 : 5; },

  render(ctx) {
    const { view } = ctx;
    const gh = st(view).github || {};
    const isOn = connected(view);
    const n = counter();
    const body = [
      h('p', null, term('GitHub', 'A website that stores the code for your projects, safely, with every change remembered.'),
        ' is where your projects are kept. Claude creates projects there, suggests changes, and saves them. It\'s free.'),
    ];

    if (!isOn) {
      body.push(
        h('p', { class: 'sk-q' }, 'Do you already have a GitHub account?'),
        choice({
          name: 'gh-has-account', value: hasAccount,
          options: [{ value: 'yes', label: 'Yes, I have one' }, { value: 'no', label: 'No, not yet' }],
          onchange: (v) => { hasAccount = v; ctx.rerender(); },
        }),
      );
      if (hasAccount === 'no') {
        body.push(part('Make your account', false, n.list([
          h('span', null, 'Go to ', externalLink('github.com/signup', 'https://github.com/signup'), ' and sign up with your personal email.'),
          'Pick a username you\'re happy for people to see — it shows up in your project links.',
          'Open the email GitHub sends you and confirm your address.',
          h('span', null, 'GitHub asks you to turn on ', term('two-factor authentication', 'A second check when you sign in, so nobody can get in with just your password.'),
            '. Choose ', h('b', null, 'passkey'), ' — it uses your fingerprint (Touch ID), the easiest option.'),
          'GitHub then shows **recovery codes**. Save them in your Notes app or password manager — they get you back in if you lose your Mac.',
        ])));
      } else if (hasAccount === 'yes') {
        body.push(para('Good. Make sure you remember your password — you\'ll sign in once in a moment.'));
      }
    }

    if (isOn || hasAccount) {
      const intro = isOn ? [] : [n.list([
        'Click **Connect GitHub** below.',
        'A short code appears. Click **Copy code & open GitHub** — your browser opens GitHub.',
        'Sign in if asked, paste the code (⌘V), and click **Continue**, then **Authorize**.',
        'Come back to ShipKit. This page notices by itself when you\'re done.',
      ])];
      body.push(part('Connect this Mac to GitHub', isOn,
        ...(isOn ? [para(gh.username ? `Connected as ${gh.username}.` : 'Connected.')] : intro),
        jobPanel({
          key: 'login-github',
          start: (opts) => ctx.call('login.start', { service: 'github', ...(opts || {}) }),
          labels: { start: 'Connect GitHub', running: 'Waiting for you to approve in your browser…', done: 'GitHub is connected', failed: 'GitHub didn\'t connect', site: 'GitHub', retry: 'Try again' },
          bigCode: true,
          onDone: async () => { ident = null; await ctx.refresh(); ctx.rerender(); },
        }),
        isOn ? '' : trouble(ctx, 'Having trouble?',
          para('If the button above doesn\'t work, you can connect from Terminal instead (Terminal is the Mac\'s app for typing commands).'),
          terminalLine('gh auth login --hostname github.com --git-protocol https --web',
            'If it asks "Authenticate Git with your GitHub credentials?", type Y and press Return. It shows a code: press Return, sign in, type the code, and click Authorize. When it says "Logged in as …", come back and press Continue.')),
      ));
    }

    if (isOn) body.push(identityPart(ctx));
    return h('div', { class: 'sk-step' }, ...body);
  },
};
