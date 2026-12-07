// Step: iPhone apps. Covers three checks: 'apple' (the App Store Connect key really
// works), 'expo' (unless native) and 'xcode'. `service` returns all of them, so the
// shell's Continue runs every one and the step can never be ✓ while any fails
// (app.js accepts a string, an array or a function of the view). Each part also has
// its own Check button (check.run) so people see progress part by part.
import { h, para, term, callout, choice, textField, button, jobPanel, externalLink } from '../ui.js';
import { st, isVerified, counter, part, trouble, terminalLine, asyncButton, checkNow, pickP8 } from './_shared.js';

const ui = { teamErr: '', issuerErr: '', replaceIssuer: false, keyMsg: null, showKeySteps: false, editTeam: false };

const isExpo = (view) => ((st(view).plans || {}).iosPath) !== 'native';

function approvalPart(ctx, ap) {
  const approved = ap.approved === true;
  return part('Has Apple approved you?', approved,
    choice({
      name: 'apple-approved', value: ap.approved === true ? 'yes' : ap.approved === false ? 'no' : null,
      options: [
        { value: 'yes', label: 'Yes', hint: 'I got the "Welcome to the Apple Developer Program" email (or I was already a member).' },
        { value: 'no', label: 'Not yet', hint: 'I\'m still waiting for Apple.' },
      ],
      onchange: async (v) => { await ctx.patch({ apple: { approved: v === 'yes' } }); ctx.rerender(); },
    }),
    ap.approved === false ? callout('pending',
      h('b', null, 'Waiting for Apple (usually up to 2 days).'),
      h('p', null, 'Do the Expo and Xcode parts below meanwhile. Then press ', h('b', null, 'Finish this later'),
        '. When you open ShipKit again, it brings you back here.'),
      h('p', null, 'Haven\'t started Apple\'s sign-up yet? ', button('Start it now', () => ctx.goto('waits'), { kind: 'link' }))) : '');
}

function teamPart(ctx, ap, n) {
  const done = !!ap.teamId && !!ap.teamType;
  const ownerHint = ap.owner === 'company' ? 'You said the app belongs to a company, so this is most likely Organization.'
    : ap.owner ? 'You enrolled as yourself, so this is most likely Individual.' : '';
  if (done && !ui.editTeam) {
    return part('Your Team ID', true,
      h('p', null, `Team ID ${ap.teamId}, enrolled as ${ap.teamType === 'COMPANY_OR_ORGANIZATION' ? 'an organization' : 'an individual'}. `,
        button('Change', () => { ui.editTeam = true; ctx.rerender(); }, { kind: 'link' })));
  }
  return part('Your Team ID', done,
    h('p', null, 'Your ', term('Team ID', 'A 10-character code Apple gives your developer account. It is not a secret.'), ' tells Claude which Apple account to use.'),
    n.list([
      h('span', null, 'Open ', externalLink('developer.apple.com/account', 'https://developer.apple.com/account'), ' and sign in.'),
      'Scroll to **Membership details** and copy the **Team ID** (10 characters). Paste it below.',
    ]),
    textField({
      label: 'Team ID', value: ap.teamId || '', placeholder: 'A1B2C3D4E5',
      onchange: async (v) => {
        const id = String(v || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{10}$/.test(id)) { ui.teamErr = 'A Team ID is exactly 10 letters and numbers, like A1B2C3D4E5.'; ctx.rerender(); return; }
        ui.teamErr = '';
        try { await ctx.call('apple.setIds', { teamId: id, teamType: ap.teamType || (ap.owner === 'company' ? 'COMPANY_OR_ORGANIZATION' : 'INDIVIDUAL') }); } catch (e) { ui.teamErr = e.message; }
        await ctx.refresh(); ctx.rerender();
      },
    }),
    ui.teamErr ? callout('warning', ui.teamErr) : '',
    h('p', { class: 'sk-q' }, 'How did you enroll?'),
    ownerHint ? h('p', { class: 'sk-muted' }, ownerHint) : '',
    choice({
      name: 'apple-team-type', value: ap.teamType || null,
      options: [
        { value: 'INDIVIDUAL', label: 'Individual', hint: 'As myself (including a sole proprietor)' },
        { value: 'COMPANY_OR_ORGANIZATION', label: 'Organization', hint: 'As a company, with a D-U-N-S number' },
      ],
      onchange: async (v) => {
        try { await ctx.call('apple.setIds', { teamType: v }); } catch (e) { ui.teamErr = e.message; }
        await ctx.refresh(); ctx.rerender();
      },
    }));
}

function keyPart(ctx, view, ap, n) {
  const sec = view.secrets || {};
  const works = isVerified(view, 'apple');
  const issuerSaved = !!sec.ASC_ISSUER_ID;
  const keySaved = !!ap.keyId && !!sec.ASC_KEY_PATH;
  const showSteps = !works || ui.showKeySteps;
  const kids = [
    h('p', null, 'An ', term('API key', 'A special password that lets a tool act for you. This one lets Claude upload your app builds to Apple — it can\'t change your payment details.'),
      ' lets Claude send your app to Apple for testing (', term('TestFlight', 'Apple\'s way of putting a test version of your app on your own iPhone, before the App Store.'), ').'),
  ];
  if (!showSteps) {
    kids.push(para('The key works.'), button('Show the steps again', () => { ui.showKeySteps = true; ctx.rerender(); }, { kind: 'link' }));
    return part('A key that lets Claude upload your app', true, ...kids);
  }
  kids.push(
    n.list([
      h('span', null, 'Open ', externalLink('App Store Connect → Users and Access → Integrations', 'https://appstoreconnect.apple.com/access/integrations/api'), ' and sign in.'),
      'Make sure **Team Keys** is selected. If you see **Request Access**, click it and accept (one time only).',
      'Click **Generate API Key** (or **+**). Name: **Claude Code**. Access: **App Manager**. Click **Generate**.',
      'Click **Download** next to the new key. **Apple lets you download it only once.** A file like AuthKey_ABC123XYZ9.p8 lands in your Downloads folder.',
      'Above the list of keys, find **Issuer ID** and click **Copy**. Paste it below.',
    ]),
    issuerSaved && !ui.replaceIssuer
      ? h('p', null, 'Issuer ID: saved ✓ ', button('Replace', () => { ui.replaceIssuer = true; ctx.rerender(); }, { kind: 'link' }))
      : textField({
        label: 'Issuer ID', value: '', placeholder: '57246542-96fe-1a63-e053-0824d011072a',
        hint: 'Copy it from the Team Keys page, not from Individual Keys.',
        onchange: async (v) => {
          const id = String(v || '').trim().toLowerCase();
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) { ui.issuerErr = 'That doesn\'t look like an Issuer ID. It looks like 57246542-96fe-1a63-e053-0824d011072a — use the Copy button next to it.'; ctx.rerender(); return; }
          ui.issuerErr = '';
          try { await ctx.call('apple.setIds', { issuerId: id }); ui.replaceIssuer = false; } catch (e) { ui.issuerErr = e.message; }
          await ctx.refresh(); ctx.rerender();
        },
      }),
    ui.issuerErr ? callout('warning', ui.issuerErr) : '',
    h('p', null, h('b', null, 'The key file: '), keySaved ? `saved ✓ (key ${ap.keyId}). ` : 'click the button, open Downloads, and pick the AuthKey_….p8 file. ShipKit moves it into a private folder on this Mac.'),
    asyncButton(keySaved ? 'Choose a different key file' : 'Choose the key file…', async () => {
      const r = await pickP8(ctx.call);
      ui.keyMsg = r && r.cancelled ? null : r && r.keyId ? `Saved key ${r.keyId}.` : null;
      await ctx.refresh(); ctx.rerender();
    }, { kind: keySaved ? 'secondary' : 'primary', busyLabel: 'Waiting for you to pick the file…' }),
    ui.keyMsg ? callout('success', ui.keyMsg) : '',
    para('macOS may ask whether ShipKit can open your Downloads folder — click Allow.'),
    issuerSaved && keySaved ? checkNow(ctx, 'apple', 'Check the key works') : '');
  return part('A key that lets Claude upload your app', works, ...kids);
}

function expoPart(ctx, view, n) {
  const works = isVerified(view, 'expo');
  const ex = st(view).expo || {};
  return part('Expo — builds your iPhone app online', works,
    h('p', null, term('Expo', 'A free service that turns your app\'s code into an iPhone app, on its computers instead of yours.'), ' is free.'),
    works ? para(ex.username ? `Connected as ${ex.username}.` : 'Connected.') : n.list([
      h('span', null, 'Make an account at ', externalLink('expo.dev/signup', 'https://expo.dev/signup'), ' — "Sign in with GitHub" is fine. (Already have one? Skip this.)'),
      'Click **Connect Expo** below. Your browser opens Expo — approve, then come back.',
    ]),
    works ? '' : jobPanel({
      key: 'login-expo',
      start: (opts) => ctx.call('login.start', { service: 'expo', ...(opts || {}) }),
      labels: { start: 'Connect Expo', running: 'Waiting for you to approve in your browser…', done: 'Expo is connected', failed: 'Expo didn\'t connect', site: 'Expo', retry: 'Try again' },
      bigCode: false,
      onDone: async () => { await ctx.refresh(); ctx.rerender(); },
    }),
    works ? '' : trouble(ctx, 'Having trouble?',
      para('You can connect from Terminal instead (Terminal is the Mac\'s app for typing commands).'),
      terminalLine('eas login --browser', 'Approve in the browser page that opens, then come back.')),
    checkNow(ctx, 'expo', 'Check Expo'),
    callout('info', h('b', null, 'Good to know: '),
      'the first time Claude builds each new iPhone app, it will ask you to run one line in Terminal yourself (it starts with eas build). Apple asks for your Apple ID and a code on your phone once, to set the app up. After that, Claude does the builds on its own.'));
}

function xcodePart(ctx, view, n, expo) {
  const works = isVerified(view, 'xcode');
  return part('Xcode — Apple\'s app-building program', works,
    h('p', null, term('Xcode', 'Apple\'s free program for making iPhone apps. Claude uses it to test your app on a pretend iPhone on your screen.'),
      ' is free from the Mac App Store. It\'s a big download (about an hour).'),
    works ? para('Xcode is installed and ready.') : h('div', null,
      n.list([
        h('span', null, 'Install Xcode from the App Store: ', button('Open Xcode in the App Store', () => ctx.call('mac.start', { action: 'xcode' }).catch(() => {}), { kind: 'secondary' }),
          ' (skip this if you started it earlier).'),
        'When it\'s installed, open Xcode once. Click **Agree** to the license, and if it asks to install the **iOS** platform, click **Install** (or **Download**).',
        'Then in the menu bar: **Xcode** → **Settings** → **Locations**. Next to **Command Line Tools**, choose **Xcode**. Your Mac may ask for your password.',
        ...(expo ? [] : ['Still in **Settings**, open **Accounts** → **+** → **Apple ID**, and sign in with the Apple ID you used for Apple\'s developer program.']),
      ])),
    checkNow(ctx, 'xcode', 'Check Xcode'));
}

export default {
  id: 'iphone',
  title: 'iPhone apps',
  applies(view) { return ((st(view).plans || {}).ios) === 'now'; },
  service(view) { return isExpo(view) ? ['apple', 'expo', 'xcode'] : ['apple', 'xcode']; },
  waitingFor(view) { return (st(view).apple || {}).approved === true ? null : 'Apple to approve your developer account'; },
  minutes(view) {
    let m = 0;
    if (!isVerified(view, 'apple')) m += 15;
    if (isExpo(view) && !isVerified(view, 'expo')) m += 5;
    if (!isVerified(view, 'xcode')) m += 5;
    return m;
  },
  canContinue(view) {
    if ((st(view).apple || {}).approved !== true) return 'Apple hasn\'t approved you yet. Press Finish this later and come back when Apple\'s welcome email arrives.';
    return true;
  },
  render(ctx) {
    const { view } = ctx;
    const ap = st(view).apple || {};
    const expo = isExpo(view);
    const n = counter();
    const body = [
      h('p', null, term('App Store Connect', 'Apple\'s website for putting apps on iPhones — first to testers, then on the App Store.'),
        ' is where your apps go. This step connects it, and the tools that build the app, so Claude can do the rest.'),
      approvalPart(ctx, ap),
    ];
    if (ap.approved === true) body.push(teamPart(ctx, ap, n), keyPart(ctx, view, ap, n));
    if (expo) body.push(expoPart(ctx, view, n));
    body.push(xcodePart(ctx, view, n, expo));
    return h('div', { class: 'sk-step' }, ...body);
  },
};

