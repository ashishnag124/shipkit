// The checkup when ShipKit is reopened after "Check everything and save" finished before:
// it opens on Save & finish, checks everything by itself once, and says what changed.
import { test, expect } from './fixtures.js';
import { open, expectStep, navItem, seed } from './helpers.js';

const CHECKING = 'Welcome back, Linda — checking that everything still works…';
const OFFLINE = 'You’re not connected to the internet, so ShipKit can’t check right now';
const dot = (page, title) => navItem(page, title).locator('.nav-dot');
const results = (page) => page.locator('#finish-results');

test.describe('returning', () => {
  test.use({ scenario: 'returning' });

  test('reopening runs the checkup by itself: "GitHub stopped working since last time" with Fix this', async ({ page, server }) => {
    await open(page, server);
    await expectStep(page, 'Save & finish');
    await expect(page.locator('#step-body .sk-job')).toContainText(CHECKING);
    const stopped = results(page).locator('ul.stopped li', { hasText: 'GitHub stopped working since last time' });
    await expect(stopped).toBeVisible({ timeout: 15_000 });
    await expect(stopped.locator('.result-reason')).toContainText('GitHub: not connected yet');
    await expect(page.getByText(CHECKING)).toHaveCount(0);
    await expect(results(page)).toContainText('Last checked: 2 weeks ago.');
    await expect(results(page)).toContainText('Your Railway trial has 16 days left.');
    await expect(results(page)).not.toContainText('Everything still works');
    // Only GitHub stopped; the rest is still connected, and GitHub isn't also listed twice.
    await expect(results(page).locator('ul.connected')).toContainText('Cloudflare');
    await expect(results(page).locator('ul.notyet li', { hasText: 'GitHub' })).toHaveCount(1);
    await expect(dot(page, 'GitHub')).not.toHaveText('✓');
    expect((await server.call('view.get')).state.status.github).toBe('recheck');

    const fix = stopped.getByRole('button', { name: 'Fix this' });
    await expect(fix).toHaveClass(/sk-btn-primary/);
    await expect(page.locator('#step-body .sk-btn-primary')).toHaveCount(1);
    await fix.click();
    await expectStep(page, 'GitHub');
  });

  test('nothing changed: "Everything still works", and it runs once per opening, not on every visit', async ({ page, server }) => {
    await server.call('login.start', { service: 'github' }); // GitHub works again
    await expect.poll(async () => (await server.call('job.get', { key: 'login-github' })).state, { timeout: 10_000 }).toBe('done');
    await open(page, server);
    await expectStep(page, 'Save & finish');
    await expect(results(page).locator('.sk-callout', { hasText: 'Everything still works.' })).toBeVisible({ timeout: 15_000 });
    await expect(results(page)).toContainText('Last checked: 2 weeks ago.');
    await expect(results(page).locator('ul.notyet')).toHaveCount(0);
    const checkedAt = (await server.call('view.get')).state.lastCheckedAt;
    expect(Date.now() - Date.parse(checkedAt)).toBeLessThan(60_000);

    await navItem(page, 'GitHub').click();
    await expectStep(page, 'GitHub');
    await navItem(page, 'Save & finish').click();
    await expectStep(page, 'Save & finish');
    await page.waitForTimeout(1500);
    await expect(page.getByText(CHECKING)).toHaveCount(0);
    expect((await server.call('view.get')).state.lastCheckedAt).toBe(checkedAt);
  });
});

test.describe('returning-offline', () => {
  test.use({ scenario: 'returning-offline' });

  test('no internet: says so with Try again, and changes no status and not Claude’s memory', async ({ page, server }) => {
    const before = (await server.call('view.get')).state;
    const memory = server.readFile('.claude/CLAUDE.md');
    await open(page, server);
    await expectStep(page, 'Save & finish');
    const box = page.locator('#step-body .sk-callout', { hasText: OFFLINE });
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText('Nothing was changed.');
    await expect(results(page)).toHaveCount(0);
    await box.getByRole('button', { name: 'Try again' }).click();
    await expect(box).toBeVisible({ timeout: 15_000 });

    const after = (await server.call('view.get')).state;
    expect(after.status).toEqual(before.status);
    expect(after.verified).toEqual(before.verified);
    expect(after.lastCheckedAt).toBe(before.lastCheckedAt);
    expect(server.readFile('.claude/CLAUDE.md')).toBe(memory);
    await expect(dot(page, 'GitHub')).toHaveText('✓');

    // Back online: Try again runs the checkup.
    await server.post('/api/mock', { scenario: 'returning' });
    await page.locator('#step-body').getByRole('button', { name: 'Try again' }).click();
    await expect(results(page).locator('ul.stopped li', { hasText: 'GitHub stopped working since last time' })).toBeVisible({ timeout: 15_000 });
    await expect(box).toHaveCount(0);
  });
});

test('first-time setup: no checkup by itself, even on Save & finish', async ({ page, server }) => {
  await seed(page, server, { done: ['mac', 'github', 'cloudflare'] });
  await expectStep(page, 'Save & finish');
  await page.waitForTimeout(1500);
  await expect(page.getByRole('button', { name: 'Check everything and save' })).toBeVisible();
  await expect(page.getByText(/checking that everything still works/)).toHaveCount(0);
  await expect(results(page)).toHaveCount(0);
  expect((await server.call('job.get', { key: 'finish' })).state).toBe('none');
  expect((await server.call('view.get')).state.lastCheckedAt).toBeUndefined();
});
