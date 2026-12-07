// "Put a test page online" on the finish step (mock mode: wrangler never runs).
import { test, expect } from './fixtures.js';
import { seed, expectStep } from './helpers.js';

const URL_TEXT = 'shipkit-test-page.example-name.workers.dev';
const NEXT_PHRASE = 'Setup’s done — put a test page online for me.';

// Logged in through the API, then "Check everything and save" on the finish step.
async function toFinish(page, server) {
  for (const service of ['github', 'cloudflare']) {
    await server.call('login.start', { service });
    await expect.poll(async () => (await server.call('job.get', { key: `login-${service}` })).state, { timeout: 15_000 }).toBe('done');
  }
  await seed(page, server, { done: ['mac', 'github', 'cloudflare'] });
  await expectStep(page, 'Save & finish');
  await page.getByRole('button', { name: 'Check everything and save' }).click();
  await expect(page.locator('#finish-results ul.connected')).toBeVisible({ timeout: 15_000 });
}

test('happy: the button puts the page online, shows the link, and it survives a reload', async ({ page, server }) => {
  await toFinish(page, server);
  const body = page.locator('#step-body');
  await expect(body).toContainText('It’s free, and anyone with the link can see it');
  await expect(body.getByText('✓ Your test page is online')).toHaveCount(0);
  // One main button at a time: the test page offer, with Close ShipKit quiet beside it.
  await expect(body.locator('.sk-btn-primary')).toHaveCount(1);
  await expect(body.getByRole('button', { name: 'Put a test page online' })).toHaveClass(/sk-btn-primary/);
  await expect(body.getByRole('button', { name: 'Close ShipKit' })).toHaveClass(/sk-btn-secondary/);
  await page.getByRole('button', { name: 'Put a test page online' }).click();

  await expect(body.getByText('✓ Your test page is online')).toBeVisible({ timeout: 15_000 });
  await expect(body.getByRole('button', { name: new RegExp(URL_TEXT) })).toBeVisible();
  await expect(body.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await expect(body).toContainText('Open the link on your phone too');
  await expect(body).toContainText('You can ask Claude to remove it any time.');
  await expect(body).toContainText('Describe what you want to build');
  await expect(page.getByText(NEXT_PHRASE)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Put a test page online' })).toHaveCount(0);
  for (const word of [/\bdeploy/i, /\bWorker\b/, /\bCLI\b/, /\brepo\b/i]) await expect(body).not.toContainText(word);
  // Once it's online, Close ShipKit is the one main button.
  await expect(body.locator('.sk-btn-primary')).toHaveCount(1);
  await expect(body.getByRole('button', { name: 'Close ShipKit' })).toHaveClass(/sk-btn-primary/);

  // The link opens through the allowlist (the exact saved page only).
  await body.getByRole('button', { name: new RegExp(URL_TEXT) }).click();
  expect(await server.call('external.open', { url: `https://${URL_TEXT}` })).toEqual({ opened: true });

  await page.reload();
  await expect(page.locator('body.ready')).toHaveCount(1);
  await expectStep(page, 'Save & finish');
  await expect(page.getByText('✓ Your test page is online')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Put a test page online' })).toHaveCount(0);
  expect((await server.call('view.get')).state.cloudflare.testPage.url).toBe(`https://${URL_TEXT}`);
});

test('failure: amber "Not working yet" with Try again, no ✓, nothing saved', async ({ page, server }) => {
  await toFinish(page, server);
  // fail-logins: the mock account has no workers.dev subdomain yet.
  expect((await server.post('/api/mock', { scenario: 'fail-logins' })).status).toBe(200);
  await page.getByRole('button', { name: 'Put a test page online' }).click();

  const box = page.locator('#step-body .sk-callout-attention', { hasText: 'Not working yet' });
  await expect(box).toBeVisible({ timeout: 15_000 });
  await expect(box).toContainText('a free web address for your account');
  await expect(box).not.toContainText(/\bat |Error|✘/); // no stack traces or raw output
  // Short numbered steps, with Open Cloudflare as the main button inside the box and Try again quiet.
  await expect(box.locator('ol li')).toHaveCount(4);
  await expect(box.locator('ol li').first()).toContainText('Open Cloudflare');
  await expect(box.locator('ol li').last()).toContainText('Try again');
  await expect(box.getByRole('button', { name: 'Open Cloudflare' })).toHaveClass(/sk-btn-primary/);
  await expect(box.getByRole('button', { name: 'Try again' })).toHaveClass(/sk-btn-secondary/);
  await expect(page.locator('#step-body .sk-btn-primary')).toHaveCount(1);
  await expect(page.getByText('✓ Your test page is online')).toHaveCount(0);
  // The paste-a-phrase route stays as the fallback.
  await expect(page.getByText(NEXT_PHRASE)).toBeVisible();
  expect((await server.call('view.get')).state.cloudflare?.testPage).toBeUndefined();
});
