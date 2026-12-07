// Step: GitHub — account, connect this Mac (gh auth login --web as a job), git identity.
import { h, para, term, callout, jobPanel, externalLink } from '../ui.js';
import { st, isVerified, rich, counter, part, helperBlock, terminalLine, asyncButton, hasAccountChoice, hasAccount, loginDone } from './_shared.js';

let ident = null; // last git.identity answer
let identLoading = false;

// Connected = the login job finished, or the last real check passed, or the login recorded
// a username and no check has run since. The shell's own check then decides the ✓.
function connected(view) {
  return loginDone(view, 'github', ['login-github'], 'username');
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
  if (ident.error) return part('Your name on your work', false, para('We couldn\'t read this yet. ShipKit checks it with GitHub.'));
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
        h('p', null, 'You could use GitHub\'s ', term('private email', 'an address GitHub makes for you so your real email isn\'t shown publicly on your work; nothing is ever sent to it'), ' instead: ', h('b', null, prop.email), '.'),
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
  minutes(view) { return isVerified(view, 'github') ? 0 : hasAccount(view, 'github') === 'no' ? 10 : 5; },
  ready(view) { return connected(view); },

  render(ctx) {
    const { view } = ctx;
    const gh = st(view).github || {};
    const isOn = connected(view);
    const has = hasAccount(view, 'github');
    const n = counter();
    const body = [
      h('p', null, term('GitHub'),
        ' is where your projects are kept. Claude creates projects there and saves every change. It\'s free.'),
    ];

    if (!isOn) {
      body.push(hasAccountChoice(ctx, 'github', 'GitHub'));
      if (has === 'no') {
        // Worded to survive small changes to GitHub's sign-up pages. Re-verify against github.com/signup.
        body.push(part('Make your account', false, n.list([
          h('span', null, 'Go to ', externalLink('github.com/signup', 'https://github.com/signup'), ' and sign up with your personal email. Pick a username you\'re happy for people to see.'),
          'GitHub emails you a code — type it in. If it shows a short puzzle, solve it. If it asks about a plan, choose **Free**.',
          h('span', null, 'If it asks you to set up ', term('two-factor authentication', 'a second check when you sign in, so nobody can get in with just your password'),
            ', use whichever it offers; a ', h('b', null, 'passkey'), ' (your fingerprint) is easiest if offered.'),
          'If it shows **recovery codes**, save them in your Notes app or password manager — they get you back in if you lose your Mac.',
        ])));
      }
    }

    if (isOn || has) {
      body.push(part('Connect this Mac to GitHub', isOn,
        isOn ? para(gh.username ? `Connected as ${gh.username}.` : 'Connected.')
          : para('Click the button. ShipKit shows a short code and opens GitHub for you — paste the code there and approve. Sign in first if GitHub asks.'),
        jobPanel({
          key: 'login-github',
          start: (opts) => ctx.call('login.start', { service: 'github', ...(opts || {}) }),
          labels: { start: 'Connect GitHub', running: 'Waiting for you to approve in your browser…', done: 'GitHub is connected', failed: 'GitHub didn\'t connect', site: 'GitHub', retry: 'Connect GitHub' },
          bigCode: true,
          onDone: async () => { ident = null; await ctx.refresh(); ctx.rerender(); },
        }),
        isOn ? '' : helperBlock(
          terminalLine('gh auth login --hostname github.com --git-protocol https --web',
            'Answer Y to "Authenticate Git with your GitHub credentials?", then follow the code prompt in the browser. When it says "Logged in as …", come back to ShipKit.')),
      ));
    }

    if (isOn) body.push(identityPart(ctx));
    return h('div', { class: 'sk-step' }, ...body);
  },
};
