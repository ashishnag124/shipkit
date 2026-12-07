// Lost connection (REVIEWS #8), secrets never reach the page, and a security smoke test.
/* global document */
import { test, expect } from './fixtures.js';
import { open, welcome, expectStep, continueBtn, navItem } from './helpers.js';

test('connection lost: stopping the dev server shows a persistent banner and blocks Continue', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await server.stop();

  await continueBtn(page).click();
  const banner = page.locator('#conn-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Connection lost.');
  await expect(continueBtn(page)).toBeDisabled();
  await expect(navItem(page, 'What you’ll build')).toBeDisabled();
  await expectStep(page, 'Welcome'); // did not move on without saving

  // Still there after the retry loop has had a go (it is persistent, not a toast).
  await page.waitForTimeout(3000);
  await expect(banner).toBeVisible();
  await expect(continueBtn(page)).toBeDisabled();
});

test('secrets: a saved token never appears in the DOM, any /api/call response, or web storage', async ({ page, server }) => {
  const FAKE = 'FAKE-e2e-token-not-real-7f3a9c1d2b4e';
  await server.call('state.patch', { patch: {
    name: 'Test', level: 'new', plans: { data: 'none', ios: 'no' }, domain: { situation: 'cloudflare', name: 'example.com' },
  } });
  const bodies = [];
  await page.route('**/api/call', async (route) => {
    const response = await route.fetch();
    bodies.push(await response.text());
    await route.fulfill({ response });
  });

  await open(page, server);
  await navItem(page, 'Your domain').click();
  await expectStep(page, 'Your domain');
  const field = page.getByLabel('Cloudflare DNS token');
  await field.fill(FAKE);
  await page.getByRole('button', { name: 'Save securely' }).click();
  await expect(page.getByText('Saved ✓')).toBeVisible();

  // Exercise the calls that summarise state, through the page's own transport.
  await page.evaluate(async () => {
    const token = document.querySelector('meta[name="shipkit-token"]').content;
    for (const name of ['view.get', 'profile.get', 'diagnostics.get', 'check.run']) {
      await fetch('/api/call', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ShipKit-Token': token },
        body: JSON.stringify({ name, args: name === 'check.run' ? { service: 'domain' } : {} }),
      });
    }
  });
  await expect.poll(() => bodies.length).toBeGreaterThan(5);

  const leaks = async () => page.evaluate((secret) => ({
    html: document.documentElement.outerHTML.includes(secret),
    inputs: [...document.querySelectorAll('input, textarea')].some((el) => el.value.includes(secret)),
    storage: JSON.stringify({ ...localStorage }).includes(secret) || JSON.stringify({ ...sessionStorage }).includes(secret),
  }), FAKE);
  expect(await leaks()).toEqual({ html: false, inputs: false, storage: false });
  for (const b of bodies) expect(b).not.toContain(FAKE);
  expect((await server.call('view.get')).secrets).toEqual({ CLOUDFLARE_DNS_API_TOKEN: true });

  await page.reload();
  await expect(page.locator('body.ready')).toHaveCount(1);
  expect(await leaks()).toEqual({ html: false, inputs: false, storage: false });
  for (const b of bodies) expect(b).not.toContain(FAKE);
});

test('security smoke: strict CSP without inline scripts; unknown methods and missing tokens are refused', async ({ page, server }) => {
  const res = await page.goto(server.url);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toBeTruthy();
  const scriptSrc = (csp.match(/script-src([^;]*)/) || [])[1];
  expect(scriptSrc).toBeTruthy();
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  expect(scriptSrc).not.toContain("'unsafe-eval'");
  expect(csp).toMatch(/default-src 'none'/);
  expect(res.headers()['content-security-policy']).not.toContain("'unsafe-inline'");
  await expect(page.locator('script:not([src])')).toHaveCount(0);

  const unknown = await page.evaluate(async () => {
    const token = document.querySelector('meta[name="shipkit-token"]').content;
    const r = await fetch('/api/call', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ShipKit-Token': token },
      body: JSON.stringify({ name: 'shell.exec', args: { cmd: 'id' } }),
    });
    return { status: r.status, body: await r.json() };
  });
  expect(unknown.status).toBe(400);
  expect(unknown.body.error).toBeTruthy();
  expect(unknown.body.result).toBeUndefined();

  const noToken = await fetch(`${server.origin}/api/call`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'view.get', args: {} }),
  });
  expect(noToken.status).toBe(403);
});
