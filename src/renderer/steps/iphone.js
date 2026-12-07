// Step: iPhone apps. Covers three checks: 'apple' (the App Store Connect key really
// works), 'expo' (unless native) and 'xcode'. `service` returns all of them, so the
// shell's check runs every one and the step can never be ✓ while any fails.
//
// The page adapts to who the app belongs to (state apple.owner, asked in "What you'll build"):
//   me / mine        — they enrolled themselves (Individual); we ask apple.approved.
//   other            — the business owner enrolls and adds them to the team as Admin; we ask apple.invited.
//   company          — either they signed the company up (apple.approved) or someone else
//                      did and added them (apple.invited). Organization by default.
// Parts show one at a time and fold to a one-line "✓" when done:
//   Part 1 (now, no need to wait for Apple): Expo + Xcode.  Part 2: the Apple key, once they have access.
import { h, para, term, callout, choice, textField, button, jobPanel, externalLink, copyButton } from '../ui.js';
import { ownerMessage, OWNER_PATH } from '../copy.js';
import { st, isVerified, counter, part, helperBlock, terminalLine, asyncButton, checkNow, autoCheck, pickP8, loginDone, lastCheck, forgetCheck, mini } from './_shared.js';

const ui = { teamErr: '', issuerErr: '', replaceIssuer: false, keyMsg: null, showKeySteps: false, editTeam: false, keyNow: false, saving: false, flipping: false, appleTries: 0 };

const isExpo = (view) => ((st(view).plans || {}).iosPath) !== 'native';
const apple = (view) => st(view).apple || {};
const group = (ap) => (ap.owner === 'other' || ap.owner === 'company' ? ap.owner : 'self');
const hasAccess = (ap) => ap.approved === true || ap.invited === true;
// They reach Apple through someone else's team (so only the owner can do owner-only clicks).
const viaTeam = (ap) => group(ap) === 'other' || (group(ap) === 'company' && ap.invited === true);
const expoOn = (view) => loginDone(view, 'expo', ['login-expo'], 'username');
const part1Done = (view) => isVerified(view, 'xcode') && (!isExpo(view) || expoOn(view));

// The one "Text this to the owner" message and D-U-N-S figure, shared with the waits step (copy.js).
const ownerText = (view) => ownerMessage(view);
const dunsWait = () => OWNER_PATH.dunsWait; // VERIFY

// The apple check's "you're not on the team / not approved yet" line (same wording as main's
// APPLE_WAIT), from the last real check this session. Null when there is none.
const APPLE_WAIT = /Apple hasn't finished approving|owner hasn't added you to their Apple team|company's Apple account isn't ready yet/;
function appleWait() {
  const r = lastCheck('apple');
  if (!r || r.ok) return null;
  const it = (r.items || []).find((i) => i.status === 'bad' && (i.waiting === true || APPLE_WAIT.test(i.text || '')));
  if (!it) return null;
  const why = String(it.text || '').replace(/^App Store Connect:\s*/, '');
  return why.charAt(0).toUpperCase() + why.slice(1) + (/[.!?]$/.test(why) ? '' : '.');
}

// A text field with a visible Save button next to it (Return and leaving the field save too).
function withSave(field, save) {
  const input = field.querySelector('input');
  const row = h('div', { class: 'sk-row' });
  input.replaceWith(row);
  row.append(input, button('Save', () => save(input.value), { kind: 'secondary' }));
  return field;
}

function textBox(label, text) {
  return h('div', { class: 'sk-textbox' },
    h('div', { class: 'sk-textbox-label' }, label),
    h('p', { class: 'sk-textbox-text' }, text),
    copyButton(text, 'Copy message'));
}

// A finished part folds to one line: "✓ <text>" with an optional link to open it again.
function doneLine(text, onClick, label = 'Show') {
  return h('p', { class: 'sk-done-line' }, h('span', { class: 'sk-done-mark' }, '✓ '), text, ' ',
    onClick ? button(label, onClick, { kind: 'link' }) : '');
}

// ---------- Part 1: Expo and Xcode ----------
function expoBlock(ctx, view) {
  const n = counter();
  const ex = st(view).expo || {};
  if (expoOn(view)) return doneLine(ex.username ? `Expo is connected (${ex.username}).` : 'Expo is connected.');
  return h('div', { class: 'sk-sub' },
    h('h4', { class: 'sk-subhead' }, 'Expo — builds your iPhone app online'),
    n.list([
      h('span', null, 'Make a free account at ', externalLink('expo.dev/signup', 'https://expo.dev/signup'), ' — "Sign in with GitHub" is fine. (Already have one? Skip this.)'),
      'Click **Connect Expo**. Your browser opens Expo — approve, then come back.',
    ]),
    jobPanel({
      key: 'login-expo',
      start: (opts) => ctx.call('login.start', { service: 'expo', ...(opts || {}) }),
      labels: { start: 'Connect Expo', running: 'Waiting for you to approve in your browser…', done: 'Expo is connected', failed: 'Expo didn\'t connect', site: 'Expo', retry: 'Connect Expo',
        causes: 'the Expo page was closed before you approved, you aren\'t signed in to Expo in that browser, or the internet dropped' },
      bigCode: false,
      onDone: async () => { await ctx.refresh(); ctx.rerender(); },
    }),
    para({ class: 'sk-hint' }, 'Good to know: the first time Claude builds each new app, it needs you for a minute (your Apple ID and a code on your phone). Claude walks you through it then.'),
    helperBlock(terminalLine('eas login --browser', 'Approve in the browser page that opens, then come back to ShipKit.')));
}

function xcodeBlock(ctx, view, expo) {
  const n = counter();
  if (isVerified(view, 'xcode')) return doneLine('Xcode is installed and ready.');
  autoCheck(ctx, 'xcode');
  return h('div', { class: 'sk-sub' },
    h('h4', { class: 'sk-subhead' }, 'Xcode — Apple\'s free app-making program'),
    para('A big download from the Mac App Store (about an hour). Claude uses it to try your app on a pretend iPhone on your screen.'),
    n.list([
      h('span', null, 'Install it: ', button('Open Xcode in the App Store', () => ctx.call('mac.start', { action: 'xcode' }).catch(() => {}), { kind: 'secondary' }),
        ' (skip this if you started it earlier).'),
      'When it\'s installed, open Xcode once. Click **Agree**, and if it offers the **iOS** platform, click **Install** (or **Download**).',
      'In the menu bar: **Xcode** → **Settings** → **Locations**. Next to **Command Line Tools**, choose **Xcode**. Your Mac may ask for your password.',
      ...(expo ? [] : ['Still in **Settings**, open **Accounts** → **+** → **Apple ID**, and sign in with the Apple ID on the developer team.']),
    ]),
    xcodeCheck(ctx, view));
}

// "Check Xcode" with its result: the reasons sit inside the box, without "in the iPhone step"
// (he is in it). Only "not installed yet" after he said he started the download: a calm line.
function xcodeCheck(ctx, view) {
  const r = ui.xcodeCheck || lastCheck('xcode');
  const bad = r && !r.ok ? (r.items || []).filter((i) => i.status === 'bad').map((i) => String(i.text || '').replace(/ in the iPhone step/, '')) : [];
  const started = ((st(view).status || {}).ticks || {}).xcodeDownload === 'started';
  const result = !r ? ''
    : r.ok ? callout('success', 'This part works.')
      : started && bad.length && bad.every((t) => /not installed yet/.test(t))
        ? para({ class: 'sk-hint', role: 'status' }, 'Still downloading? Come back when it\'s installed and click Check Xcode.')
        : callout('pending', 'Not working yet', ...bad.map((t) => para(t)));
  return h('div', { class: 'sk-check' },
    asyncButton('Check Xcode', async () => {
      ui.xcodeCheck = await ctx.call('check.run', { service: 'xcode' });
      await ctx.refresh(); ctx.rerender();
    }, { busyLabel: 'Checking…' }),
    result);
}

function part1(ctx, view, expo) {
  const title = expo ? 'Part 1 — Expo and Xcode' : 'Part 1 — Xcode';
  if (part1Done(view)) return part(title, true, doneLine(expo ? 'Expo and Xcode are ready.' : 'Xcode is ready.'));
  return part(title, false,
    para({ class: 'sk-hint' }, 'You can do these now — no need to wait for Apple.'),
    expo ? expoBlock(ctx, view) : '',
    xcodeBlock(ctx, view, expo));
}

// ---------- Part 2: Apple ----------
function accessQuestion(ctx, ap) {
  const g = group(ap);
  // A fresh answer means a fresh check: forget the old "not on the team yet" result.
  const patch = async (p) => { forgetCheck('apple'); ui.appleTries += 1; await ctx.patch({ apple: p }); ctx.rerender(); };
  if (g === 'other') {
    return choice({
      name: 'apple-invited', label: 'Has the owner added you to their Apple team as Admin?',
      value: ap.invited === true ? 'yes' : ap.invited === false ? 'no' : null,
      options: [
        { value: 'yes', label: 'Yes, I accepted their invitation', hint: 'Apple emailed you an invitation to join their team, and you accepted it.' },
        { value: 'no', label: 'Not yet' },
      ],
      onchange: (v) => patch({ invited: v === 'yes' }),
    });
  }
  if (g === 'company') {
    return choice({
      name: 'apple-company', label: 'Is your company\'s Apple account ready?',
      value: ap.approved === true ? 'approved' : ap.invited === true ? 'invited' : (ap.approved === false || ap.invited === false) ? 'no' : null,
      options: [
        { value: 'approved', label: 'Yes — I signed the company up and Apple approved it', hint: 'You got the "Welcome to the Apple Developer Program" email.' },
        { value: 'invited', label: 'Yes — someone at the company added me to its Apple team as Admin' },
        { value: 'no', label: 'Not yet' },
      ],
      onchange: (v) => patch({ approved: v === 'approved', invited: v === 'invited' }),
    });
  }
  return choice({
    name: 'apple-approved', label: 'Has Apple approved your developer account?',
    value: ap.approved === true ? 'yes' : ap.approved === false ? 'no' : null,
    options: [
      { value: 'yes', label: 'Yes', hint: 'I got the "Welcome to the Apple Developer Program" email (or I was already a member).' },
      { value: 'no', label: 'Not yet', hint: 'I\'m still waiting for Apple.' },
    ],
    onchange: (v) => patch({ approved: v === 'yes' }),
  });
}

function waitingNote(ctx, view, ap) {
  const g = group(ap);
  const meanwhile = part1Done(view)
    ? para('You can close ShipKit — when you open it again, it brings you back here.')
    : para('Do Part 1 meanwhile. You can close ShipKit — when you open it again, it brings you back here.');
  if (g === 'other') {
    return callout('pending', 'Waiting for the owner.',
      para(`The owner signs the business up with Apple ($99 a year; a business first needs a free D-U-N-S number, which can take ${dunsWait()}). Then they add you to their team, and you accept Apple's email invitation.`), // VERIFY
      textBox('Text this to the owner', ownerText(view)),
      meanwhile);
  }
  if (g === 'company') {
    return callout('pending', 'Waiting for Apple to approve the company.',
      para(`Apple needs the company's free D-U-N-S number first, which can take ${dunsWait()}, then usually up to 2 days to approve.`), // VERIFY
      textBox('If someone else at the company signed it up, text them this', ownerText(view)),
      meanwhile);
  }
  return callout('pending', 'Waiting for Apple (usually up to 2 days).', // VERIFY
    meanwhile,
    h('p', null, 'Haven\'t started Apple\'s sign-up yet? ', button('Start it now', () => ctx.goto('waits'), { kind: 'link' })));
}

// Amber: the real apple check says they aren't on the team / approved yet. The reason sits inside.
function notYetBox(ap, why) {
  const g = group(ap);
  const title = g === 'other' ? 'Apple says you\'re not on the team yet'
    : g === 'company' ? 'Apple says the company\'s account isn\'t ready yet'
      : 'Apple says your account isn\'t approved yet';
  const next = g === 'other' ? 'When you\'ve accepted the owner\'s email invitation from Apple, answer Yes below again.'
    : g === 'company' ? 'When Apple has approved the company, or you\'ve accepted an invitation to its team, answer below again.'
      : 'When Apple\'s welcome email arrives, answer Yes below again.';
  return callout('attention', title, para(why), para(next));
}

// ✓ only once the real apple check has passed; until then it is only what they told us.
function accessLine(ap, works) {
  if (works) {
    if (ap.invited === true) return group(ap) === 'other' ? 'You\'re on the owner\'s Apple team.' : 'You\'re on the company\'s Apple team.';
    return group(ap) === 'company' ? 'Apple approved the company.' : 'Apple approved your account.';
  }
  const said = ap.invited === true ? (group(ap) === 'other' ? 'the owner added you' : 'someone at the company added you')
    : group(ap) === 'company' ? 'Apple approved the company' : 'Apple approved your account';
  return `You said ${said} — ShipKit checks this once the key is in.`;
}

// What "asked to enroll or pay / no Membership details" means for them.
function notAddedYet(ap) {
  if (ap.invited === true) return group(ap) === 'other' ? 'the owner hasn\'t added you yet' : 'you haven\'t been added to the company\'s team yet';
  return group(ap) === 'company' ? 'Apple hasn\'t approved the company yet' : 'Apple hasn\'t approved you yet';
}

function teamBlock(ctx, ap) {
  const n = counter();
  const org = group(ap) !== 'self';
  const defType = org ? 'COMPANY_OR_ORGANIZATION' : 'INDIVIDUAL';
  const typeWord = (t) => (t === 'COMPANY_OR_ORGANIZATION' ? 'Organization' : 'Individual');
  const saved = !!ap.teamId && !!ap.teamType;
  if (saved && !ui.editTeam) {
    return h('p', { class: 'sk-done-line' }, 'Team ID ', h('b', null, ap.teamId), ' ', h('span', { class: 'sk-saved' }, 'Saved ✓'),
      ` — enrolled as ${ap.teamType === 'COMPANY_OR_ORGANIZATION' ? 'an organization' : 'an individual'}. `,
      button('Change', () => { ui.editTeam = true; ctx.rerender(); }, { kind: 'link' }));
  }
  const save = async (v) => {
    if (ui.saving) return; // leaving the field and clicking Save fire together: save once
    const id = String(v || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(id)) { ui.teamErr = 'A Team ID is exactly 10 letters and numbers, like A1B2C3D4E5.'; ctx.rerender(); return; }
    ui.teamErr = '';
    ui.saving = true;
    try { await ctx.call('apple.setIds', { teamId: id, teamType: ap.teamType || defType }); ui.editTeam = false; } catch (e) { ui.teamErr = e.message; } finally { ui.saving = false; }
    await ctx.refresh(); ctx.rerender();
  };
  return h('div', { class: 'sk-sub' },
    h('h4', { class: 'sk-subhead' }, 'Your Team ID'),
    n.list([
      h('span', null, 'Open ', externalLink('developer.apple.com/account', 'https://developer.apple.com/account'), org ? ' and sign in. If it asks which team, choose the business.' : ' and sign in.',
        ` If Apple asks you to enroll or pay, or you can't find Membership details, stop — ${notAddedYet(ap)}. Click Finish this later.`),
      'Scroll to **Membership details** and copy the **Team ID** (10 letters and numbers). Paste it below and click **Save**.',
    ]),
    withSave(textField({ label: 'Team ID', value: ap.teamId || '', placeholder: 'A1B2C3D4E5', onchange: save }), save),
    ui.teamErr ? callout('warning', ui.teamErr) : '',
    choice({
      name: 'apple-team-type', label: 'The team is enrolled as',
      value: ap.teamType || defType,
      options: [
        { value: 'INDIVIDUAL', label: 'Individual', hint: 'A person (including a one-person business without a company)' },
        { value: 'COMPANY_OR_ORGANIZATION', label: 'Organization', hint: 'A company, with a D-U-N-S number' },
      ].map((o) => ({ ...o, recommended: o.value === defType })),
      onchange: async (v) => {
        try { await ctx.call('apple.setIds', { teamType: v }); } catch (e) { ui.teamErr = e.message; }
        await ctx.refresh(); ctx.rerender();
      },
    }),
    para({ class: 'sk-hint' }, `Not sure? Keep ${typeWord(defType)}.`));
}

function keyBlock(ctx, view, ap) {
  const n = counter();
  const sec = view.secrets || {};
  const works = isVerified(view, 'apple');
  const issuerSaved = !!sec.ASC_ISSUER_ID;
  const keySaved = !!ap.keyId && !!sec.ASC_KEY_PATH;
  if (works && !ui.showKeySteps) return doneLine('The Apple key works.', () => { ui.showKeySteps = true; ctx.rerender(); });
  if (issuerSaved && keySaved && !works) autoCheck(ctx, 'apple', `apple:${ap.keyId}:${ui.appleTries}`);
  const team = viaTeam(ap);
  const saveIssuer = async (v) => {
    if (ui.saving) return;
    const id = String(v || '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) { ui.issuerErr = 'That doesn\'t look like an Issuer ID. It looks like 57246542-96fe-1a63-e053-0824d011072a — use the Copy button next to it.'; ctx.rerender(); return; }
    ui.issuerErr = '';
    ui.saving = true;
    try { await ctx.call('apple.setIds', { issuerId: id }); ui.replaceIssuer = false; } catch (e) { ui.issuerErr = e.message; } finally { ui.saving = false; }
    await ctx.refresh(); ctx.rerender();
  };
  return h('div', { class: 'sk-sub' },
    h('h4', { class: 'sk-subhead' }, 'A key that lets Claude upload your app'),
    h('p', null, 'An ', term('API key'),
      ' lets Claude send your app to Apple for testing. It can\'t change payment details.'),
    n.list([
      h('span', null, 'Open ', externalLink('App Store Connect → Integrations', 'https://appstoreconnect.apple.com/access/integrations/api'), ' and sign in.'),
      team
        ? 'Make sure **Team Keys** is selected. If you see **Request Access**, only the owner (the Account Holder) can click it, the first time. Send them the message below (if you haven\'t already) and wait until they have.'
        : 'Make sure **Team Keys** is selected. If you see **Request Access**, click it and accept (one time only).',
      'Click **Generate API Key** (or **+**). Name: **Claude Code**. Access: **App Manager**. Click **Generate**.',
      'Click **Download** next to the new key. **Apple lets you download it only once.** A file like AuthKey_ABC123XYZ9.p8 lands in your Downloads folder.',
      'Above the list of keys, find **Issuer ID** and click **Copy**. Paste it below and click **Save**.',
    ]),
    team ? mini('iphone-owner-message', 'The message for the owner, to copy and text them', textBox('Text this to the owner', ownerText(view))) : '',
    issuerSaved && !ui.replaceIssuer
      ? h('p', null, 'Issuer ID: ', h('span', { class: 'sk-saved' }, 'Saved ✓'), ' ', button('Replace', () => { ui.replaceIssuer = true; ctx.rerender(); }, { kind: 'link' }))
      : withSave(textField({
        label: 'Issuer ID', value: '', placeholder: 'Looks like: 57246542-96fe-…',
        hint: 'Copy it from the Team Keys page, not from Individual Keys.',
        onchange: saveIssuer,
      }), saveIssuer),
    ui.issuerErr ? callout('warning', ui.issuerErr) : '',
    h('p', null, h('b', null, 'The key file: '), keySaved ? `saved ✓ (key ${ap.keyId}). ` : 'click the button, open Downloads, and pick the AuthKey_….p8 file. ShipKit moves it into a private folder on this Mac. (If your Mac asks whether ShipKit can open Downloads, click Allow.)'),
    asyncButton(keySaved ? 'Choose a different key file' : 'Choose the key file…', async () => {
      const r = await pickP8(ctx.call);
      ui.keyMsg = r && r.cancelled ? null : r && r.keyId ? `Saved key ${r.keyId}.` : null;
      await ctx.refresh(); ctx.rerender();
    }, { kind: keySaved ? 'secondary' : 'primary', busyLabel: 'Waiting for you to pick the file…' }),
    ui.keyMsg ? callout('success', ui.keyMsg) : '',
    issuerSaved && keySaved ? checkNow(ctx, 'apple', 'Check the key works') : '');
}

function part2(ctx, view, ap) {
  const title = 'Part 2 — Connect your Apple account';
  // The real check says they aren't on the team / approved yet: ask the question again
  // (never leave "✓ You're on the team" above it).
  const why = appleWait();
  if (why && hasAccess(ap) && !ui.flipping) {
    ui.flipping = true;
    ctx.patch({ apple: { approved: null, invited: null } }).catch(() => {}).finally(() => { ui.flipping = false; ctx.rerender(); });
  }
  if (!hasAccess(ap) || why) {
    return part(title, false, why ? notYetBox(ap, why) : '', accessQuestion(ctx, ap),
      (ap.approved === false || ap.invited === false) ? waitingNote(ctx, view, ap) : '');
  }
  const works = isVerified(view, 'apple');
  const change = async () => { await ctx.patch({ apple: { approved: null, invited: null } }); ctx.rerender(); };
  const kids = [works ? doneLine(accessLine(ap, true), change, 'Change')
    : h('p', null, accessLine(ap, false), ' ', button('Change', change, { kind: 'link' }))];
  if (!part1Done(view) && !ui.keyNow && !works) {
    kids.push(para('Finish Part 1 first — or, if Xcode is still downloading, start this now.'),
      button('Do the Apple part now', () => { ui.keyNow = true; ctx.rerender(); }, { kind: 'secondary' }));
    return part(title, false, ...kids);
  }
  const teamSaved = !!ap.teamId && !!ap.teamType;
  kids.push(teamBlock(ctx, ap));
  if (teamSaved && !ui.editTeam) kids.push(keyBlock(ctx, view, ap));
  return part(title, works, ...kids);
}

export default {
  id: 'iphone',
  title: 'iPhone apps',
  applies(view) { return ((st(view).plans || {}).ios) === 'now'; },
  service(view) { return isExpo(view) ? ['apple', 'expo', 'xcode'] : ['apple', 'xcode']; },
  waitingFor(view) {
    const ap = apple(view);
    if (hasAccess(ap)) return null;
    const g = group(ap);
    if (g === 'other') return 'the owner to add you to their Apple team';
    if (g === 'company') return 'Apple to approve your company (or someone there to add you to its Apple team)';
    return 'Apple to approve your developer account';
  },
  minutes(view) {
    let m = 0;
    // While only waiting for access there is nothing for them to do on the key yet.
    if (!isVerified(view, 'apple') && hasAccess(apple(view))) m += 15;
    if (isExpo(view) && !isVerified(view, 'expo')) m += 5;
    if (!isVerified(view, 'xcode')) m += 5;
    return m;
  },
  // Ready only when every part has really been done: access to Apple, and each part's own
  // real check has passed (Xcode, the Apple key) or the Expo login finished. The shell then
  // runs all the checks again before the ✓.
  ready(view) {
    const ap = apple(view);
    return hasAccess(ap) && isVerified(view, 'apple') && part1Done(view);
  },
  canContinue(view) {
    const ap = apple(view);
    if (hasAccess(ap)) return true;
    if (group(ap) === 'other') return 'The owner hasn\'t added you to their Apple team yet. Come back when you\'ve accepted their invitation.';
    if (group(ap) === 'company') return 'Your company\'s Apple account isn\'t ready yet. Come back when Apple approves it, or when you\'ve been added to its team.';
    return 'Apple hasn\'t approved you yet. Come back when Apple\'s welcome email arrives.';
  },
  render(ctx) {
    const { view } = ctx;
    const ap = apple(view);
    const expo = isExpo(view);
    return h('div', { class: 'sk-step' },
      h('p', null, term('App Store Connect'),
        ' is where your apps go. This step connects it, and the tools that build the app, so Claude can do the rest.'),
      part1(ctx, view, expo),
      part2(ctx, view, ap));
  },
};
