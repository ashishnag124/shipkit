// Step 3: start the things that make you wait (Apple's approval, the Xcode download),
// so they run while the rest is set up. Only shown for "iPhone apps: now".
// When the app belongs to a company or someone else's business (apple.owner 'company'|'other'),
// the OWNER enrolls and adds this person to their team; that is recorded as apple.invited.
import { h, para, steps, button, callout, externalLink, term, details, copyButton } from '../ui.js';
import { GLOSSARY, OWNER_PATH, isOwnerPath, ownerMessage } from '../copy.js';

const st = (view) => (view && view.state) || {};
// Apple's item counts as started once the iPhone step records approval (apple.approved), or on
// the owner path once the owner has added them (apple.invited).
const ticks = (s) => {
  const t = { ...(((s.status || {}).ticks) || {}) };
  const ap = s.apple || {};
  if (isOwnerPath(ap.owner) ? ap.invited === true : ap.approved === true) t.appleEnroll = 'started';
  return t;
};
const ITEMS = ['appleEnroll', 'xcodeDownload'];

let xcodeNote = '';

function answerRow(ctx, key, value, startedLabel = 'I’ve started it') {
  if (value) {
    return h('div', { class: 'sk-row' },
      h('span', { class: `wait-answer ${value}` }, value === 'started' ? '✓ Started' : 'Later — ShipKit will remind you'),
      button('Change', async () => { await ctx.patch({ status: { ticks: { [key]: null } } }); ctx.rerender(); }, { kind: 'link' }));
  }
  return h('div', { class: 'sk-row' },
    button(startedLabel, async () => { await ctx.patch({ status: { ticks: { [key]: 'started' } } }); ctx.rerender(); }),
    button('I’ll do it later', async () => { await ctx.patch({ status: { ticks: { [key]: 'later' } } }); ctx.rerender(); }, { kind: 'secondary' }));
}

// You enroll yourself (just me / my own one-person business).
function selfEnroll(owner) {
  return [
    callout('money', 'Cost', para('$99 a year, paid to Apple. It’s the only way to put apps on other people’s iPhones. Apple’s approval can take up to 2 days.')), // VERIFY
    callout('info', 'Sign up as an Individual',
      para('Apple shows your legal name as the seller on the App Store.'
        + (owner === 'mine' ? ' That’s right for a one-person business that isn’t a registered company.' : ' If you later make an app for a registered company, that company should sign up instead.'))),
    steps([
      h('span', null, 'Check your Apple Account first: open ', externalLink('account.apple.com', 'https://account.apple.com'),
        ' → Sign-In and Security. Two-factor authentication must be on, and your first and last name must be your legal name (nicknames slow down approval).'),
      h('span', null, 'Easiest way to sign up: on your iPhone, install the Apple Developer app from the App Store → Account → Enroll Now. Or on this Mac: ',
        externalLink('developer.apple.com/programs/enroll', 'https://developer.apple.com/programs/enroll/'), ' → Start your enrollment.'),
      'Choose Individual and pay the $99.',
      'Apple emails you “Welcome to the Apple Developer Program” when you’re approved. ShipKit’s iPhone step picks up from there.',
    ]),
  ];
}

// The owner enrolls the business; this person sends them one message.
function ownerEnroll(ctx, s, owner) {
  const biz = owner === 'company' ? 'the company' : 'the business owner';
  const msg = ownerMessage(s.name, owner);
  return [
    callout('info', owner === 'company' ? 'The company signs up, not you' : 'The owner should sign up, not you',
      para(`The app will be listed under ${owner === 'company' ? 'the company’s' : 'the business’s'} name, so ${biz} enrolls with Apple and pays the ${OWNER_PATH.fee}. Then they add you to their team, and you do the rest from ShipKit.`)), // VERIFY fee
    h('h4', null, `What ${biz} needs to do`),
    steps([
      h('span', null, 'Enroll the business in the Apple Developer Program ', h('b', null, 'as an organization'), ` (${OWNER_PATH.fee}).`),
      h('span', null, 'Apple asks for the business’s ', term(...GLOSSARY.duns), `. Getting one can take ${OWNER_PATH.dunsWait}.`),
      h('span', null, 'Once Apple approves it, add ', h('b', null, s.name || 'you'), ' as an ', h('b', null, 'Admin'), ' in App Store Connect → Users and Access.'),
      'Approve API access if Apple asks (Users and Access → Integrations → Request Access).',
    ]),
    h('div', { class: 'owner-text' },
      h('div', { class: 'owner-text-head' }, h('strong', null, 'Text this to the owner'), copyButton(msg, 'Copy message')),
      h('pre', { class: 'owner-text-body' }, msg)),
    callout('pending', 'This can take a couple of weeks',
      para(`Mostly waiting for the D-U-N-S number and Apple’s approval. Everything else in ShipKit can be finished meanwhile. When ${biz} has added you, come back to the iPhone step.`)),
  ];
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
    const ownerPath = isOwnerPath(owner);

    return h('div', null,
      para({ class: 'lede' }, 'Two things take Apple a while. Start them now, then carry on with the other steps while you wait.'),

      h('section', { class: 'wait-item' },
        h('h3', null, '1. Apple’s developer membership'),
        ...(ownerPath ? ownerEnroll(ctx, s, owner) : selfEnroll(owner)),
        answerRow(ctx, 'appleEnroll', t.appleEnroll, ownerPath ? 'I’ve sent it to the owner' : 'I’ve started it')),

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
    if (!t.appleEnroll) return isOwnerPath((st(view).apple || {}).owner)
      ? 'For Apple’s membership, click “I’ve sent it to the owner” or “I’ll do it later”.'
      : 'For Apple’s membership, click “I’ve started it” or “I’ll do it later”.';
    if (!t.xcodeDownload) return 'For Xcode, click “I’ve started it” or “I’ll do it later”.';
    return true;
  },

  // Shell addition: a step that passes but was put off is marked pending (amber), not ✓.
  pending(view) {
    const t = ticks(st(view));
    return ITEMS.some((k) => t[k] === 'later') ? 'later' : null;
  },
  // Nothing here waits on someone else: "later" is the person's own choice (the shell says so).
  waitingFor() { return null; },
};
