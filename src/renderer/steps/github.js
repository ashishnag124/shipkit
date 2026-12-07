// Step: GitHub — account, connect this Mac (gh auth login --web as a job), git identity.
import { h, para, term, callout, jobPanel } from '../ui.js';
import { st, isVerified, rich, counter, part, helperBlock, terminalLine, asyncButton, hasAccountChoice, hasAccount, loginDone, mini } from './_shared.js';

let ident = null; // last git.identity answer
let identLoading = false;

// Connected = github.connected from main (see loginDone). The shell's own check then decides the ✓.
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
  doneWord: 'connected',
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
        // One trip: GitHub's sign-in page (opened by Connect GitHub) has "Create an account".
        // Worded to survive small changes to GitHub's sign-up pages. VERIFY against github.com/signup
        // (two-factor choices offered to new accounts: passkey / authenticator app / SMS).
        body.push(part('Make your account and connect, in one go', false,
          para('No need to sign up separately. Click Connect GitHub below, then Copy code & open GitHub. GitHub\'s sign-in page opens: click Create an account there first. Once you\'re signed up, GitHub asks for the code — paste it (hold the Command key and press V) and approve.'),
          mini('github-signup', 'What GitHub will ask when you sign up', n.list([
            'Your email, a password and a username. Pick a username you\'re happy for people to see.',
            'GitHub emails you a code — type it in. If it shows a short puzzle, solve it. If it asks about a plan, choose **Free**.',
            h('span', null, 'GitHub will ask how to protect your account. If it offers a ', h('b', null, 'passkey'), ', choose it and use your fingerprint or Mac password. If it shows a square barcode (QR code) for an "authenticator app", look for ',
              h('b', null, 'SMS'), ' or ', h('b', null, 'text message'), ' and choose that instead. If neither is offered, click ',
              h('b', null, 'Finish this later'), ' and ask someone to help with this one screen.'),
            'If it shows **recovery codes**, save them somewhere safe, like your Notes app, or print them — they get you back in if you lose your Mac.',
            'If GitHub shows its home page after you sign up instead of asking for the code, come back to ShipKit and click **Open the page again** (or **Connect GitHub**, if that button is showing).',
            'If the code from ShipKit has run out by the time you\'re signed up, click **Connect GitHub** again for a new one.',
          ]))));
      }
    }

    if (isOn || has) {
      body.push(part('Connect this Mac to GitHub', isOn,
        isOn ? para(gh.username ? `Connected as ${gh.username}.` : 'Connected.')
          : para('Click the button. ShipKit shows a short code and opens GitHub for you — paste the code there and approve. Sign in first if GitHub asks.'),
        jobPanel({
          key: 'login-github',
          start: (opts) => ctx.call('login.start', { service: 'github', ...(opts || {}) }),
          labels: {
            start: 'Connect GitHub', running: 'Waiting for you to approve in your browser…', done: '', failed: 'GitHub didn\'t connect', site: 'GitHub', retry: 'Connect GitHub',
            causes: 'the GitHub page was closed before you clicked Authorize, the code ran out (it lasts 15 minutes), or the internet dropped', // VERIFY 15 minutes
          },
          bigCode: true,
          small: isOn, // already connected: signing in again is a quiet option, not the main button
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
