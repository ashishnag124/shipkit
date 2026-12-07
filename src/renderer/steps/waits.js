// Step 3: start the things that make you wait (Apple's approval, the Xcode download),
// so they run while the rest is set up. Only shown for "iPhone apps: now".
import { h, para, steps, button, callout, externalLink, term, details } from '../ui.js';
import { GLOSSARY } from '../copy.js';

const st = (view) => (view && view.state) || {};
// Apple's item counts as started once the iPhone step records approval (apple.approved).
const ticks = (s) => {
  const t = { ...(((s.status || {}).ticks) || {}) };
  if ((s.apple || {}).approved === true) t.appleEnroll = 'started';
  return t;
};
const ITEMS = ['appleEnroll', 'xcodeDownload'];

let xcodeNote = '';

function answerRow(ctx, key, value) {
  if (value) {
    return h('div', { class: 'sk-row' },
      h('span', { class: `wait-answer ${value}` }, value === 'started' ? '✓ Started' : 'Later — ShipKit will remind you'),
      button('Change', async () => { await ctx.patch({ status: { ticks: { [key]: null } } }); ctx.rerender(); }, { kind: 'link' }));
  }
  return h('div', { class: 'sk-row' },
    button('I’ve started it', async () => { await ctx.patch({ status: { ticks: { [key]: 'started' } } }); ctx.rerender(); }),
    button('I’ll do it later', async () => { await ctx.patch({ status: { ticks: { [key]: 'later' } } }); ctx.rerender(); }, { kind: 'secondary' }));
}

function ownerAdvice(owner) {
  switch (owner) {
    case 'company':
      return callout('warning', 'Sign up as an Organization',
        para('Apple will list your company as the seller. You’ll need the company’s ', term(...GLOSSARY.duns),
          ', a company website, and the right to sign for the company. Apple’s enrollment page checks whether you already have a D-U-N-S number; getting one can take several days, so start today.')); // VERIFY timing
    case 'other':
      return callout('warning', 'The owner should sign up, not you',
        para('If you sign up yourself, Apple lists you as the seller of their app. Instead, ask the business owner to enroll the business with their own Apple Account, then add you to their team in App Store Connect with the Admin role.'),
        para('Click “I’ve started it” once you’ve asked them.'));
    default:
      return callout('info', 'Sign up as an Individual',
        para('Apple shows your legal name as the seller on the App Store. If you later make the app for a registered company, that company should sign up instead.'));
  }
}

export default {
  id: 'waits',
  title: 'Start the long waits',
  applies(view) { return ((st(view).plans || {}).ios) === 'now'; },
  service: null,
  minutes() { return 10; },

  render(ctx) {
    const s = st(ctx.view);
    const t = ticks(s);
    const owner = (s.apple || {}).owner;
    const enrollWord = owner === 'company' || owner === 'other' ? 'Organization' : 'Individual';

    return h('div', null,
      para({ class: 'lede' }, 'Two things take Apple a while. Start them now, then carry on with the other steps while you wait.'),

      h('section', { class: 'wait-item' },
        h('h3', null, '1. Apple’s developer membership'),
        callout('money', 'Cost', para('$99 a year, paid to Apple. It’s the only way to put apps on other people’s iPhones. Apple’s approval can take up to 2 days.')), // VERIFY
        ownerAdvice(owner),
        owner === 'other' ? null : steps([
          h('span', null, 'Check your Apple Account first: open ', externalLink('account.apple.com', 'https://account.apple.com'),
            ' → Sign-In and Security. Two-factor authentication must be on, and your first and last name must be your legal name (nicknames slow down approval).'),
          h('span', null, 'Easiest way to sign up: on your iPhone, install the Apple Developer app from the App Store → Account → Enroll Now. Or on this Mac: ',
            externalLink('developer.apple.com/programs/enroll', 'https://developer.apple.com/programs/enroll/'), ' → Start your enrollment.'),
          `Choose ${enrollWord} and pay the $99.`,
          'Apple emails you “Welcome to the Apple Developer Program” when you’re approved. ShipKit’s iPhone step picks up from there.',
        ]),
        answerRow(ctx, 'appleEnroll', t.appleEnroll)),

      h('section', { class: 'wait-item' },
        h('h3', null, '2. Download Xcode'),
        para(term(...GLOSSARY.xcode), ' is free from the Mac App Store. It’s very large, so the download can take an hour or more — that’s why we start it now.'),
        ((s.plans || {}).iosPath) !== 'native'
          ? para({ class: 'sk-hint' }, 'Expo builds your app online, but Xcode is still needed to try the app on a pretend iPhone on your Mac.')
          : null,
        h('div', { class: 'sk-row' },
          button('Open Xcode in the App Store', async () => {
            await ctx.call('mac.start', { action: 'xcode' });
            xcodeNote = 'The App Store should now show Xcode. Click Get (or the cloud icon), then Install. You can keep going here while it downloads.';
            ctx.rerender();
          }, { kind: 'secondary' })),
        xcodeNote ? para({ class: 'sk-hint', role: 'status' }, xcodeNote) : null,
        answerRow(ctx, 'xcodeDownload', t.xcodeDownload)),

      ctx.level === 'new'
        ? details('What if I close ShipKit while I wait?', para('That’s fine. Everything is saved. When you open ShipKit again it brings you back to whatever is still waiting.'))
        : null,
    );
  },

  canContinue(view) {
    const t = ticks(st(view));
    if (!t.appleEnroll) return 'For Apple’s membership, click “I’ve started it” or “I’ll do it later”.';
    if (!t.xcodeDownload) return 'For Xcode, click “I’ve started it” or “I’ll do it later”.';
    return true;
  },

  // Shell addition: a step that passes but was put off is marked pending (amber), not ✓.
  pending(view) {
    const t = ticks(st(view));
    return ITEMS.some((k) => t[k] === 'later') ? 'later' : null;
  },

  waitingFor(view) {
    const t = ticks(st(view));
    const later = [t.appleEnroll === 'later' && 'Apple’s sign-up', t.xcodeDownload === 'later' && 'the Xcode download'].filter(Boolean);
    return later.length ? `a good moment to start ${later.join(' and ')}` : 'Apple';
  },
};
