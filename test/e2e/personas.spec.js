// The two review personas (docs/REVIEWS.md) walked end to end in the `happy` mock scenario.
import { test, expect } from './fixtures.js';
import { open, welcome, answerPlans, next, connect, stepTitles, continueBtn, radio, expectPassed, expectStep, navItem } from './helpers.js';

test('Linda: walk me through everything, simple form, no iPhone, live domain left alone → finish', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await next(page, 'What you’ll build');
  await answerPlans(page, [
    'Yes, simple things',
    'No',
    'Yes, and it has a website or email I use',
    { text: 'lindaspottery.com' },
    'Squarespace',
    'Don’t touch it',
    'Not now',
  ]);
  expect(await stepTitles(page)).toEqual(['Welcome', 'What you’ll build', 'Set up your Mac', 'GitHub', 'Cloudflare', 'Your domain', 'Save & finish']);
  // Claude Code isn't free: the cost table says a paid Claude plan is needed (REVIEWS R4-4).
  await expect(page.locator('.cost-box tr', { hasText: 'Claude' }).first()).toHaveText(/Needs a paid Claude plan \(you may already have one\)/);

  await next(page, 'Set up your Mac');
  await expect(page.getByText('5 of 5 ready')).toBeVisible();
  await expectPassed(page, 'Set up your Mac');
  await next(page, 'GitHub');
  await connect(page, 'GitHub');
  await next(page, 'Cloudflare');
  await connect(page, 'Cloudflare');
  await next(page, 'Your domain');

  // "Don't touch it": a short confirmation, nothing to do, no nameserver or token parts.
  await expect(page.getByText('Nothing to change. Your website and email on lindaspottery.com stay exactly as they are.')).toBeVisible();
  const body = page.locator('#step-body');
  await expect(body).not.toContainText(/nameserver/i);
  await expect(body).not.toContainText('Part 1');
  await expect(body).not.toContainText('Part 2');
  await expect(body.getByRole('textbox')).toHaveCount(1); // only the optional "never touch" note
  await expect(body.locator('input[type=password]')).toHaveCount(0);
  // Nothing of hers is poked: a plain Continue (REVIEWS R4-5), then a real pass.
  await expect(page.getByRole('button', { name: /Check it/ })).toHaveCount(0);
  await continueBtn(page).click();
  await expectStep(page, 'Save & finish');
  await expect(navItem(page, 'Your domain').locator('.nav-dot')).toHaveText('✓');

  // The finish step has its own buttons: no shell Continue / Finish.
  await expect(continueBtn(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Check everything and save' }).click();
  const results = page.locator('#finish-results');
  const connected = results.locator('ul.connected');
  await expect(connected).toBeVisible({ timeout: 15_000 });
  for (const name of ['Tools on your Mac', 'GitHub', 'Cloudflare']) await expect(connected).toContainText(name);
  // Her domain was left alone: listed on its own, never as "Connected" (REVIEWS R3-9).
  await expect(connected).not.toContainText('Your domain');
  await expect(connected).not.toContainText('lindaspottery.com');
  await expect(results.getByRole('heading', { name: 'Your domain' })).toBeVisible();
  await expect(results.locator('ul.untouched')).toHaveText('lindaspottery.com — left exactly as it is ✓');
  await expect(page.getByText('Everything you chose is connected and saved in Claude’s memory.')).toBeVisible();
  await expect(results).not.toContainText('Not working yet');
  await expect(page.getByRole('button', { name: 'Put a test page online' })).toBeVisible();

  await expect(page.getByRole('button', { name: 'Fix this' })).toHaveCount(0);
  await expect(page.getByText('Get the Claude app first')).toHaveCount(0); // the happy Mac has it
  await expect(page.getByText('Need a hand?')).toHaveCount(0); // nothing is broken
  // The optional allow-rules sit in a collapsed "More options", not after Close ShipKit.
  const more = page.locator('#step-body details', { hasText: 'More options' });
  await expect(more).not.toHaveAttribute('open', '');
  await expect(more.getByRole('button', { name: 'Let Claude run the checks without asking' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Close ShipKit' })).toBeVisible();
  await expect(continueBtn(page)).toHaveCount(0);
  for (const t of await stepTitles(page)) await expect(page.locator('#step-list .nav-item', { hasText: t }).locator('.nav-dot')).toHaveText('✓');
});

test('Raj: keep it short, iPhone with Expo for someone else’s business, empty GoDaddy domain moved to Cloudflare', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Raj', level: 'Keep it short' });
  await next(page, 'What you’ll build');
  await answerPlans(page, [
    'Yes, simple things',
    'Yes, set it up now',
    'The simple way (Expo)',
    'Someone else’s business',
    'Yes, bought somewhere else, with nothing on it yet',
    { text: 'rajeats.com' },
  ], { complete: false });
  // Registrar: "Not sure — find out for me" (whois; the mock answers GoDaddy).
  await radio(page, 'Not sure — find out for me').click();
  await expect(page.getByText('Found for you: GoDaddy')).toBeVisible();
  await expect(page.getByText('Your domain’s name is held at GoDaddy.')).toBeVisible();
  await expect(page.locator('.answered', { hasText: 'Found for you: GoDaddy' }).locator('.answered-q')).toHaveText('Who looks after your domain’s name');
  await radio(page, 'Not now').click();
  await expect(page.getByText('That’s everything.')).toBeVisible();
  expect(await stepTitles(page)).toEqual(['Welcome', 'What you’ll build', 'Start the long waits', 'Set up your Mac', 'GitHub', 'Cloudflare', 'Your domain', 'iPhone apps', 'Save & finish']);

  await next(page, 'Start the long waits');
  await expect(page.getByText('The owner should sign up, not you')).toBeVisible();
  await page.getByRole('button', { name: 'I’ve sent it to the owner' }).click();
  await expect(page.getByText('✓ Started')).toHaveCount(1);
  await page.getByRole('button', { name: 'I’ve started it' }).click();
  await expect(page.getByText('✓ Started')).toHaveCount(2);
  await next(page, 'Set up your Mac');
  await expectPassed(page, 'Set up your Mac');
  await next(page, 'GitHub');
  await connect(page, 'GitHub');
  await next(page, 'Cloudflare');
  await connect(page, 'Cloudflare');

  // The happy mock reports Cloudflare's nameservers at once, and the domain step looks them
  // up quietly as soon as it opens. To see the "before" states, lookups answer with `held`
  // (shaped like main's answer) until it is cleared: first GoDaddy's own nameservers (nothing
  // switched yet), then nameservers that are neither GoDaddy's nor active Cloudflare ones.
  const GODADDY = { nameservers: ['ns07.domaincontrol.com', 'ns08.domaincontrol.com'], onCloudflare: false, registrarStill: true, registrar: 'GoDaddy' };
  const SWITCHING = { nameservers: ['ns1.example-dns.net', 'ns2.example-dns.net'], onCloudflare: false, registrarStill: false, registrar: null };
  let held = GODADDY;
  await page.route('**/api/call', async (route) => {
    const body = route.request().postDataJSON();
    if (held && body && body.name === 'domain.nameservers') return route.fulfill({ json: { result: held } });
    return route.fallback();
  });
  await next(page, 'Your domain');
  const body = page.locator('#step-body');
  const waiting = body.getByText(/Waiting for Cloudflare/);
  const notSwitched = body.getByText('Not switched yet — GoDaddy still has its own nameservers.');
  await expect(body.getByText('Part 1 — move the address book to Cloudflare (do this now)')).toBeVisible();
  await expect(body).toContainText('Domain Portfolio'); // GoDaddy's own click path
  // One action per line: GoDaddy's steps are separate numbered lines, not one paragraph.
  const lines = body.locator('ol.sk-steps > li');
  await expect(lines.filter({ hasText: 'Domain Portfolio' })).toHaveCount(1);
  await expect(lines.filter({ hasText: 'Change Nameservers' })).toHaveCount(1);
  await expect(lines.filter({ hasText: 'I\'ll use my own nameservers' })).toHaveCount(1);
  await expect(lines.filter({ hasText: /^Click Save\.$/ })).toHaveCount(1);
  await expect(body.getByText('Part 2 appears here once Cloudflare is running your domain.')).toBeVisible();
  await expect(body.getByText(/^Part 2 — /)).toHaveCount(0);
  await expect(page.getByLabel('Cloudflare DNS token')).toHaveCount(0);
  const check = page.getByRole('button', { name: 'Check if it\'s switched' });
  await expect(check).toBeVisible();
  // He hasn't done anything yet: neither message until he presses the check.
  await expect(waiting).toHaveCount(0);
  await expect(notSwitched).toHaveCount(0);

  // GoDaddy's own nameservers are still there: say so; it is not a wait on Cloudflare.
  await check.click();
  await expect(notSwitched).toBeVisible();
  await expect(waiting).toHaveCount(0);
  await expect(body.getByText(/^Part 2 — /)).toHaveCount(0);

  // GoDaddy's are gone but Cloudflare isn't active yet: now it is a wait.
  held = SWITCHING;
  await check.click();
  await expect(waiting).toBeVisible();
  await expect(notSwitched).toHaveCount(0);
  await expect(body.getByText(/^Part 2 — /)).toHaveCount(0);

  held = null;
  await check.click();
  await expect(body.getByText('Part 2 — let Claude add web addresses for you')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Zone ID' })).toHaveCount(0);
  await page.getByLabel('Cloudflare DNS token').fill('fake-e2e-dns-token-0000000000');
  await page.getByRole('button', { name: 'Save securely' }).click();
  await expect(page.getByText('Saved ✓')).toBeVisible();
  // The Zone ID is found with the token: no field to fill in.
  await expect(page.getByText('Found your domain on Cloudflare ✓')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Zone ID' })).toHaveCount(0);
  await expectPassed(page, 'Your domain');
  await next(page, 'iPhone apps');

  await expect(page.getByText('Part 1 — Expo and Xcode')).toBeVisible();
  await expect(page.getByText('Part 2 — Connect your Apple account')).toBeVisible();
  // Someone else's business: asked whether the owner added him, not whether Apple approved him.
  await expect(page.getByText('Has the owner added you to their Apple team as Admin?')).toBeVisible();
  await expect(page.getByText('Has Apple approved your developer account?')).toHaveCount(0);
  await expect(continueBtn(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Connect Expo', exact: true }).click();
  await expect(page.getByText('Expo and Xcode are ready.')).toBeVisible({ timeout: 10_000 });
  await radio(page, 'Yes, I accepted their invitation').click();
  // Team ID and Issuer ID each have a visible Save button.
  const saveFor = (field) => page.locator('.sk-field', { has: field }).getByRole('button', { name: 'Save', exact: true });
  const team = page.getByRole('textbox', { name: 'Team ID' });
  await team.fill('A1B2C3D4E5');
  await saveFor(team).click();
  await expect(page.locator('.sk-done-line', { hasText: 'Team ID A1B2C3D4E5' })).toHaveText(/^Team ID A1B2C3D4E5 Saved ✓ — enrolled as an organization\./);
  const issuer = page.getByRole('textbox', { name: 'Issuer ID' });
  await issuer.fill('57246542-96fe-1a63-e053-0824d011072a');
  await saveFor(issuer).click();
  await expect(page.getByText(/^Issuer ID: Saved ✓/)).toBeVisible();
  await expect(continueBtn(page)).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose the key file…' }).click();
  await (await chooser).setFiles({ name: 'AuthKey_MOCK123456.p8', mimeType: 'application/octet-stream', buffer: Buffer.from('-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n') });
  // The key check runs by itself once issuer and key are saved, then the step's own check.
  await expect(page.getByText('The Apple key works.')).toBeVisible({ timeout: 10_000 });
  await expectPassed(page, 'iPhone apps');
  await next(page, 'Save & finish');

  await page.getByRole('button', { name: 'Check everything and save' }).click();
  const connected = page.locator('#finish-results ul.connected');
  await expect(connected).toBeVisible({ timeout: 15_000 });
  for (const name of ['Tools on your Mac', 'GitHub', 'Cloudflare', 'Your domain', 'App Store Connect key', 'Expo', 'Xcode']) await expect(connected).toContainText(name);
  await expect(page.locator('#finish-results')).not.toContainText('Not working yet');
  await expect(page.locator('#finish-results ul.untouched')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Put a test page online' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close ShipKit' })).toBeVisible();
  await expect(continueBtn(page)).toHaveCount(0);
});
