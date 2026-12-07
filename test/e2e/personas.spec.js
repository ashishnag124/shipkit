// The two review personas (docs/REVIEWS.md) walked end to end in the `happy` mock scenario.
import { test, expect } from './fixtures.js';
import { open, welcome, answerPlans, next, connect, stepTitles, continueBtn, radio, expectPassed } from './helpers.js';

const NEXT_PHRASE = 'Setup’s done — do the test deploy.';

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
  ]);
  expect(await stepTitles(page)).toEqual(['Welcome', 'What you’ll build', 'Set up your Mac', 'GitHub', 'Cloudflare', 'Your domain', 'Save & finish']);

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

  await next(page, 'Save & finish');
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
  await expect(page.getByText(NEXT_PHRASE)).toBeVisible();

  await expect(page.getByRole('button', { name: 'Fix this' })).toHaveCount(0);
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
  // up quietly as soon as it opens. To see the "before" state, lookups answer with the
  // registrar's nameservers until `held` is cleared.
  let held = true;
  await page.route('**/api/call', async (route) => {
    const body = route.request().postDataJSON();
    if (held && body && body.name === 'domain.nameservers') {
      return route.fulfill({ json: { result: { nameservers: ['ns07.domaincontrol.com', 'ns08.domaincontrol.com'], onCloudflare: false } } });
    }
    return route.fallback();
  });
  await next(page, 'Your domain');
  const body = page.locator('#step-body');
  const waiting = body.getByText(/Waiting for Cloudflare/);
  await expect(body.getByText('Part 1 — move the address book to Cloudflare (do this now)')).toBeVisible();
  await expect(body).toContainText('Domain Portfolio'); // GoDaddy's own click path
  await expect(body.getByText('Part 2 appears here once Cloudflare is running your domain.')).toBeVisible();
  await expect(body.getByText(/^Part 2 — /)).toHaveCount(0);
  await expect(page.getByLabel('Cloudflare DNS token')).toHaveCount(0);
  const check = page.getByRole('button', { name: 'Check if it\'s switched' });
  await expect(check).toBeVisible();
  // He hasn't done anything yet: no "Waiting for Cloudflare" until a check has failed once.
  await expect(waiting).toHaveCount(0);

  await check.click();
  await expect(waiting).toBeVisible();
  await expect(body.getByText(/^Part 2 — /)).toHaveCount(0);

  held = false;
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
  const team = page.getByRole('textbox', { name: 'Team ID' });
  await team.fill('A1B2C3D4E5');
  await team.press('Enter');
  await expect(page.getByText(/Team ID A1B2C3D4E5, enrolled as an organization/)).toBeVisible();
  const issuer = page.getByRole('textbox', { name: 'Issuer ID' });
  await issuer.fill('57246542-96fe-1a63-e053-0824d011072a');
  await issuer.press('Enter');
  await expect(page.getByText('Issuer ID: saved ✓')).toBeVisible();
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
  await expect(page.getByText(NEXT_PHRASE)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close ShipKit' })).toBeVisible();
  await expect(continueBtn(page)).toHaveCount(0);
});
