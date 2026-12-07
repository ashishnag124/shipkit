import { test, expect } from '@playwright/test';

test('page loads from the dev server and view.get answers through /api/call', async ({ page }) => {
  const url = process.env.SHIPKIT_E2E_URL;
  expect(url).toBeTruthy();
  const res = await page.goto(url);
  expect(res.status()).toBe(200);
  await expect(page).toHaveTitle(/ShipKit/);
  const view = await page.evaluate(async () => {
    const token = globalThis.document.querySelector('meta[name="shipkit-token"]').content;
    const r = await fetch('/api/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ShipKit-Token': token },
      body: JSON.stringify({ name: 'view.get', args: {} }),
    });
    return r.json();
  });
  expect(view.result.state.version).toBe(1);
  expect(view.result.services).toEqual(['prereqs', 'github', 'cloudflare']);
  expect(view.result.secrets).toEqual({});
});
