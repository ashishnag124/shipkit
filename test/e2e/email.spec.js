// Email sending with Resend (mock mode: Resend and Cloudflare are never called).
import { test, expect } from './fixtures.js';
import { open, welcome, answerPlans, next, seed, expectStep, continueBtn, navItem, radio, stepTitles } from './helpers.js';

const KEY = 're_FAKE1234_abcdefghijklmnopqrstuvwx'; // fake; the mock accepts any re_… key
const CF_TOKEN = 'cfFAKEtok3nAAAAbbbbCCCCddddEEEEffff1234';
const dot = (page, title) => navItem(page, title).locator('.nav-dot');
const body = (page) => page.locator('#step-body');

// Connected through the API, with the chosen domain; opens on the Email sending step.
async function toEmail(page, server, domain, { cloudflare = false } = {}) {
  for (const service of ['github', 'cloudflare']) {
    await server.call('login.start', { service });
    await expect.poll(async () => (await server.call('job.get', { key: `login-${service}` })).state, { timeout: 15_000 }).toMatch(/done|failed/);
  }
  const done = ['mac', 'github', 'cloudflare'];
  if (cloudflare) {
    await server.call('state.patch', { patch: { domain } });
    await server.call('secret.set', { name: 'CLOUDFLARE_DNS_API_TOKEN', value: CF_TOKEN });
    await server.call('domain.zone');
    expect((await server.call('check.run', { service: 'domain' })).ok).toBe(true);
  }
  if (domain.situation !== 'none') done.push('domain');
  await seed(page, server, { plans: { data: 'none', ios: 'no', email: 'yes' }, domain, done });
  await expectStep(page, 'Email sending');
}

async function pasteKey(page) {
  await page.getByLabel('Resend API key').fill(KEY);
  await page.getByRole('button', { name: 'Save securely' }).click();
}

async function finish(page) {
  await continueBtn(page).click();
  await expectStep(page, 'Save & finish');
  await page.getByRole('button', { name: 'Check everything and save' }).click();
  await expect(page.locator('#finish-results')).toBeVisible({ timeout: 15_000 });
  return page.locator('#finish-results');
}

test('the question: Yes adds the Email sending step after Your domain, with its cost; Not now adds nothing', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await next(page, 'What you’ll build');
  await answerPlans(page, ['No — just web pages for now', 'No', 'Yes, and it’s already on Cloudflare', { text: 'example.com' }], { complete: false });
  const q = page.locator('.question.is-active');
  await expect(q).toContainText('Will your apps need to send email?');
  await expect(q).toContainText('it doesn’t change your own email or inbox');
  await expect(q).toContainText('Free for up to 3,000 emails a month (100 a day)');
  await radio(page, 'Yes, my apps will send email').click();
  await expect(page.getByText('That’s everything.')).toBeVisible();
  expect(await stepTitles(page)).toEqual(['Welcome', 'What you’ll build', 'Set up your Mac', 'GitHub', 'Cloudflare', 'Your domain', 'Email sending', 'Save & finish']);
  await expect(page.locator('.cost-box tr', { hasText: 'Resend' })).toContainText('Free for up to 3,000 emails a month');
  await page.locator('.answered', { hasText: 'Will your apps need to send email?' }).getByRole('button', { name: 'Change' }).click();
  await radio(page, 'Not now').click();
  await expect(navItem(page, 'Email sending')).toHaveCount(0);
  await expect(page.locator('.cost-box')).not.toContainText('Resend');
  expect((await server.call('view.get')).services).not.toContain('email');
});

test('Cloudflare-run domain: key → confirmation lists the records → verified → test email accepted → finish lists both', async ({ page, server }) => {
  await toEmail(page, server, { situation: 'cloudflare', name: 'example.com' }, { cloudflare: true });
  await expect(body(page)).toContainText('It doesn’t touch your own email or inbox.');
  await expect(body(page).getByRole('button', { name: /resend\.com/ })).toBeVisible();
  await expect(continueBtn(page)).toHaveCount(0); // nothing checked yet
  await pasteKey(page);
  await expect(page.locator('#step-result .result-ok .result-title')).toHaveText('✓ Email sending is connected', { timeout: 15_000 });
  await expect(dot(page, 'Email sending')).toHaveText('✓');
  expect(JSON.stringify(await server.call('view.get'))).not.toContain(KEY);

  // One click shows exactly what will change; nothing changes before "Yes".
  await page.getByRole('button', { name: 'Set up example.com for sending email' }).click();
  const confirm = body(page).locator('.sk-sub', { hasText: 'Before anything changes' });
  await expect(confirm.locator('tbody tr')).toHaveText([
    /resend\._domainkey\.example\.com\s*TXT\s*A signature/,
    /send\.example\.com\s*MX\s*Where delivery reports come back to, for send\.example\.com only/,
    /send\.example\.com\s*TXT\s*Says Resend may send email for send\.example\.com/,
  ]);
  await expect(confirm).toContainText('ShipKit doesn’t change or delete anything');
  await expect(continueBtn(page)).toHaveCount(0); // its buttons are the only main ones
  await expect(body(page).locator('.sk-btn-primary')).toHaveCount(1);
  expect((await server.call('job.get', { key: 'email-domain' })).state).toBe('none');
  await confirm.getByRole('button', { name: 'Yes, add these records' }).click();
  await expect(body(page)).toContainText('Your apps can send email from addresses like hello@example.com.', { timeout: 15_000 });
  await expect(continueBtn(page)).toBeVisible();

  // The test email: one real email, only on the click, worded as accepted (not delivered).
  const send = body(page).getByRole('button', { name: 'Send one real test email' });
  await expect(body(page)).toContainText('This sends one real email from test@example.com');
  await page.getByLabel('Send it to').fill('friend@example.org');
  await send.click();
  const ok = body(page).locator('.sk-callout-success', { hasText: 'Resend accepted the test email — check your inbox' });
  await expect(ok).toBeVisible();
  await expect(ok).toContainText('ShipKit can’t see your inbox, so it can’t tell you it arrived.');

  const results = await finish(page);
  const connected = results.locator('ul.connected');
  await expect(connected).toContainText('Email sending');
  await expect(connected).toContainText('Sending email from your domain');
  await expect(results).not.toContainText('Not working yet');
  const md = server.readFile('.claude/CLAUDE.md');
  expect(md).toContain('Sending domain `example.com` is verified');
  expect(md).toContain('RESEND_API_KEY');
  expect(md).not.toContain(KEY);
});

test('"Don’t touch it" domain: nothing is changed, no setup button, the helper section is collapsed', async ({ page, server }) => {
  await toEmail(page, server, { situation: 'elsewhere-live', dnsPlan: 'keep', name: 'lindaspottery.com', registrar: 'Squarespace' });
  await pasteKey(page);
  await expect(page.locator('#step-result .result-ok .result-title')).toHaveText('✓ Email sending is connected', { timeout: 15_000 });
  await expect(body(page)).toContainText('ShipKit doesn’t change anything on lindaspottery.com.');
  await expect(body(page)).toContainText('where lindaspottery.com is managed (at Squarespace)');
  await expect(body(page)).toContainText('you can finish this later — ask whoever manages your domain');
  await expect(body(page).getByRole('button', { name: /Set up .* for sending email/ })).toHaveCount(0);
  await expect(body(page)).not.toContainText('Before anything changes');
  const helper = body(page).locator('details', { hasText: 'For a helper: the records Resend needs' });
  await expect(helper).not.toHaveAttribute('open', '');
  await helper.locator('summary').click();
  await helper.getByRole('button', { name: 'Look it up at Resend' }).click();
  await expect(helper).toContainText('Resend doesn’t have lindaspottery.com yet');
  expect((await server.call('job.get', { key: 'email-domain' })).state).toBe('none');
  expect((await server.call('view.get')).state.email || null).toBeNull();

  const results = await finish(page);
  await expect(results.locator('ul.connected')).toContainText('Email sending');
  await expect(results).not.toContainText('Sending email from your domain');
  await expect(results.locator('ul.untouched')).toHaveText('lindaspottery.com — left exactly as it is ✓');
  expect(server.readFile('.claude/CLAUDE.md')).toContain('Resend only sends test emails, from `onboarding@resend.dev`');
});

test('no domain: says plainly that only test emails to their own address work; the test email follows that rule', async ({ page, server }) => {
  await toEmail(page, server, { situation: 'none' });
  await pasteKey(page);
  await expect(page.locator('#step-result .result-ok .result-title')).toHaveText('✓ Email sending is connected', { timeout: 15_000 });
  await expect(body(page)).toContainText('You don’t have your own domain set up, so for now Resend only sends test emails: from onboarding@resend.dev, and only to the address you signed up to Resend with.');
  const field = page.getByLabel('The email address you signed up to Resend with');
  await field.fill('friend@example.org');
  await body(page).getByRole('button', { name: 'Send one real test email' }).click();
  await expect(body(page).locator('.sk-callout-attention')).toContainText('Resend only sends test emails to the address you signed up to Resend with');
  await field.fill('you@example.com');
  await body(page).getByRole('button', { name: 'Send one real test email' }).click();
  await expect(body(page)).toContainText('Resend accepted the test email — check your inbox');
  const results = await finish(page);
  await expect(results.locator('ul.connected')).toContainText('Email sending');
});

test.describe('fail-logins', () => {
  test.use({ scenario: 'fail-logins' });
  test('a rejected key: amber with a plain reason, no ✓, no Continue; finish lists it under Not working yet', async ({ page, server }) => {
    await toEmail(page, server, { situation: 'none' });
    await pasteKey(page);
    const box = body(page).locator('.sk-callout-pending');
    await expect(box).toContainText('Resend didn’t accept the API key — make a new one and paste it in the Email sending step'.replace('’', '\''), { timeout: 15_000 });
    await expect(continueBtn(page)).toHaveCount(0);
    await expect(dot(page, 'Email sending')).not.toHaveText('✓');
    await expect(body(page)).not.toContainText('Send yourself a test email');
    await navItem(page, 'Save & finish').click();
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    const notYet = page.locator('#finish-results ul.notyet');
    await expect(notYet).toContainText('Email sending', { timeout: 15_000 });
    await expect(notYet).toContainText('Resend didn\'t accept the API key');
  });
});

test.describe('email-pending', () => {
  test.use({ scenario: 'email-pending' });
  test('Resend hasn’t seen the records: a calm wait, the step keeps its ✓, finish lists it under Waiting', async ({ page, server }) => {
    await toEmail(page, server, { situation: 'cloudflare', name: 'example.com' }, { cloudflare: true });
    await pasteKey(page);
    await expect(page.locator('#step-result .result-ok')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Set up example.com for sending email' }).click();
    await page.getByRole('button', { name: 'Yes, add these records' }).click();
    const wait = body(page).locator('.sk-callout-wait', { hasText: 'Waiting for Resend to see the new records — usually minutes, can take longer.' });
    await expect(wait).toBeVisible({ timeout: 15_000 });
    await expect(body(page).locator('.sk-callout-attention, .sk-callout-pending')).toHaveCount(0);
    await expect(dot(page, 'Email sending')).toHaveText('✓');
    const results = await finish(page);
    const waiting = results.locator('ul.waiting');
    await expect(waiting).toContainText('Waiting for Resend — Sending email from your domain');
    await expect(results.locator('ul.connected')).toContainText('Email sending');
    await expect(results).not.toContainText('Not working yet');
  });
});

test.describe('email-conflict', () => {
  test.use({ scenario: 'email-conflict' });
  test('a different record already there: ShipKit stops, says so, changes nothing; finish shows it as not working', async ({ page, server }) => {
    await toEmail(page, server, { situation: 'cloudflare', name: 'example.com' }, { cloudflare: true });
    await pasteKey(page);
    await expect(page.locator('#step-result .result-ok')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Set up example.com for sending email' }).click();
    await page.getByRole('button', { name: 'Yes, add these records' }).click();
    const box = body(page).locator('.sk-callout-attention');
    await expect(box).toContainText('Your domain already has a different TXT send.example.com record, so ShipKit stopped and changed nothing.', { timeout: 15_000 });
    await expect(box).toContainText('ShipKit never replaces or deletes a record on your domain.');
    const results = await finish(page);
    const notYet = results.locator('ul.notyet');
    await expect(notYet).toContainText('Sending email from your domain');
    await expect(notYet.getByRole('button', { name: 'Fix this' })).toBeVisible();
    await expect(results.locator('ul.connected')).toContainText('Email sending');
  });
});
