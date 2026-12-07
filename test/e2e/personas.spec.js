// The two review personas (docs/REVIEWS.md) walked end to end in the `happy` mock scenario.
import { test, expect } from './fixtures.js';
import { open, welcome, answerPlans, next, connect, stepTitles, continueBtn, radio } from './helpers.js';

test('Linda: explain everything, simple form, no iPhone, live domain left alone → finish', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Explain everything' });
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
  await page.getByRole('button', { name: 'Check everything and save' }).click();
  const connected = page.locator('#finish-results ul.connected');
  await expect(connected).toBeVisible({ timeout: 15_000 });
  for (const name of ['Tools on your Mac', 'GitHub', 'Cloudflare', 'Your domain']) await expect(connected).toContainText(name);
  await expect(page.getByText('Everything you chose is connected and saved in Claude’s memory.')).toBeVisible();
  await expect(page.locator('#finish-results')).not.toContainText('Not working yet');

  await continueBtn(page).click();
  await expect(page.getByText('✓ You’re all set')).toBeVisible();
  for (const t of await stepTitles(page)) expect(await page.locator('#step-list .nav-item', { hasText: t }).locator('.nav-dot').textContent()).toBe('✓');
});

test('Raj: comfortable, iPhone with Expo for someone else’s business, empty GoDaddy domain moved to Cloudflare', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Raj', level: 'I’m comfortable' });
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
  await expect(page.getByText('Found it: rajeats.com is registered at GoDaddy.')).toBeVisible();
  await expect(page.getByText('That’s everything.')).toBeVisible();
  expect(await stepTitles(page)).toEqual(['Welcome', 'What you’ll build', 'Start the long waits', 'Set up your Mac', 'GitHub', 'Cloudflare', 'Your domain', 'iPhone apps', 'Save & finish']);

  await next(page, 'Start the long waits');
  await expect(page.getByText('The owner should sign up, not you')).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'I’ve started it' }).first().click();
    await expect(page.getByText('✓ Started')).toHaveCount(i + 1);
  }
  await next(page, 'Set up your Mac');
  await next(page, 'GitHub');
  await connect(page, 'GitHub');
  await next(page, 'Cloudflare');
  await connect(page, 'Cloudflare');

  // The happy mock reports Cloudflare's nameservers at once, and the domain step looks them
  // up as soon as it opens. To see the "before" state, the first lookup answers with the
  // registrar's nameservers; the "Check nameservers now" press then gets the real (happy) answer.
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
  await expect(body.getByText('Part 1 — move the address book to Cloudflare (do this now)')).toBeVisible();
  await expect(body).toContainText('Domain Portfolio'); // GoDaddy's own click path
  await expect(body.getByText('Waiting for Cloudflare (usually under an hour, sometimes longer).')).toBeVisible();
  await expect(body.getByText('Part 2 appears here once Cloudflare is running your domain.')).toBeVisible();
  await expect(body.getByText(/^Part 2 — /)).toHaveCount(0);
  await expect(page.getByLabel('Cloudflare DNS token')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Zone ID' })).toHaveCount(0);

  held = false;
  await page.getByRole('button', { name: 'Check nameservers now' }).click();
  await expect(body.getByText('Part 2 — let Claude add web addresses for you')).toBeVisible();
  await page.getByLabel('Cloudflare DNS token').fill('fake-e2e-dns-token-0000000000');
  await page.getByRole('button', { name: 'Save securely' }).click();
  await expect(page.getByText('Saved ✓')).toBeVisible();
  const zone = page.getByRole('textbox', { name: 'Zone ID' });
  await zone.fill('0123456789abcdef0123456789abcdef');
  await zone.press('Enter');
  await next(page, 'iPhone apps');

  await radio(page, 'Yes').click();
  const team = page.getByRole('textbox', { name: 'Team ID' });
  await team.fill('A1B2C3D4E5');
  await team.press('Enter');
  await expect(page.getByText(/Team ID A1B2C3D4E5, enrolled as/)).toBeVisible();
  const issuer = page.getByRole('textbox', { name: 'Issuer ID' });
  await issuer.fill('57246542-96fe-1a63-e053-0824d011072a');
  await issuer.press('Enter');
  await expect(page.getByText('Issuer ID: saved ✓')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose the key file…' }).click();
  await (await chooser).setFiles({ name: 'AuthKey_MOCK123456.p8', mimeType: 'application/octet-stream', buffer: Buffer.from('-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n') });
  await expect(page.getByText(/The key file: saved ✓/)).toBeVisible();
  await page.getByRole('button', { name: 'Connect Expo', exact: true }).click();
  await expect(page.getByText('Expo is connected')).toBeVisible({ timeout: 10_000 });
  await next(page, 'Save & finish');

  await page.getByRole('button', { name: 'Check everything and save' }).click();
  const connected = page.locator('#finish-results ul.connected');
  await expect(connected).toBeVisible({ timeout: 15_000 });
  for (const name of ['Tools on your Mac', 'GitHub', 'Cloudflare', 'Your domain', 'App Store Connect key', 'Expo', 'Xcode']) await expect(connected).toContainText(name);
  await expect(page.locator('#finish-results')).not.toContainText('Not working yet');
  await continueBtn(page).click();
  await expect(page.getByText('✓ You’re all set')).toBeVisible();
});
