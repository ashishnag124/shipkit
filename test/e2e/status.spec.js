// Honest status (REVIEWS #1, #2) and resume (REVIEWS #17).
import { test, expect } from './fixtures.js';
import { open, welcome, answerPlans, next, connect, expectStep, continueBtn, radio, navItem, heading } from './helpers.js';

// The "## Connected" section of the rendered profile, up to the next heading.
const section = (md, title) => {
  const i = md.search(new RegExp(`^## ${title}.*$`, 'm'));
  return i < 0 ? '' : md.slice(i).split('\n').slice(1).join('\n').split(/^## /m)[0];
};
const connectedSection = (md) => section(md, 'Connected');

test.describe('fail-logins', () => {
  test.use({ scenario: 'fail-logins' });

  test('failed checks never get ✓, defer to pending, show under "Not working yet" and stay out of memory', async ({ page, server }) => {
    await open(page, server);
    await welcome(page, { name: 'Linda', level: 'Explain everything' });
    await next(page, 'What you’ll build');
    await answerPlans(page, ['No — just web pages for now', 'No', 'No, and I don’t need one now']);
    await next(page, 'Set up your Mac');
    await next(page, 'GitHub');

    for (const [site, title, failing] of [['GitHub', 'GitHub', 'GitHub: not connected yet'], ['Cloudflare', 'Cloudflare', 'Cloudflare: not connected yet']]) {
      await expectStep(page, title);
      await connect(page, site, { expectOk: false });
      await continueBtn(page).click();
      const panel = page.locator('#step-result .result-fail');
      await expect(panel.getByRole('heading', { name: 'Not working yet' })).toBeVisible();
      await expect(panel.getByText(failing)).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Finish this later' })).toBeVisible();
      await expectStep(page, title);
      await expect(navItem(page, title).locator('.nav-dot')).not.toHaveText('✓');

      await panel.getByRole('button', { name: 'Try again' }).click();
      await expect(page.locator('#step-result .result-fail').getByText(failing)).toBeVisible();
      await expectStep(page, title);
      await expect(navItem(page, title).locator('.nav-dot')).not.toHaveText('✓');

      await page.locator('#step-result').getByRole('button', { name: 'Finish this later' }).click();
      await expect(heading(page)).not.toHaveText(title);
      const dot = navItem(page, title).locator('.nav-dot');
      await expect(dot).toHaveClass(/pending/);
      await expect(dot).not.toHaveText('✓');
      await expect(navItem(page, title)).toContainText('(not finished yet)');
    }

    await expectStep(page, 'Save & finish');
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    const notYet = page.locator('#finish-results ul.notyet');
    await expect(notYet).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#finish-results h3', { hasText: 'Not working yet' })).toBeVisible();
    for (const name of ['GitHub', 'Cloudflare']) {
      await expect(notYet.locator('li', { hasText: name })).toBeVisible();
      await expect(page.locator('#finish-results ul.connected')).not.toContainText(name);
    }
    await expect(page.locator('#finish-results ul.connected')).toContainText('Tools on your Mac');

    // Saved profile: GitHub and Cloudflare must not be described as connected.
    const md = server.readFile('.config/ai-builder/build-stack.md');
    // ("Tools on this Mac" legitimately names the GitHub CLI and Cloudflare wrangler.)
    for (const text of [md, (await server.call('profile.get')).text]) {
      const conn = connectedSection(text);
      expect(conn).toMatch(/Tools on this Mac/);
      expect(conn).not.toMatch(/^- \*\*[^*]*(GitHub|Cloudflare)/m);
      const notSetUp = section(text, 'Not set up yet');
      expect(notSetUp).toMatch(/^- GitHub\b/m);
      expect(notSetUp).toMatch(/^- Cloudflare\b/m);
    }
    const v = await server.call('view.get');
    expect(v.verified.github && v.verified.github.ok).toBeFalsy();
    expect(v.verified.cloudflare && v.verified.cloudflare.ok).toBeFalsy();
    expect(v.state.status.github).toBe('pending');
    expect(v.state.status.cloudflare).toBe('pending');

    // "Fix this" jumps to the right step.
    await notYet.locator('li', { hasText: 'Cloudflare' }).getByRole('button', { name: 'Fix this' }).click();
    await expectStep(page, 'Cloudflare');
    await navItem(page, 'Save & finish').click();
    await expectStep(page, 'Save & finish');
    await page.locator('#finish-results ul.notyet li', { hasText: 'GitHub' }).getByRole('button', { name: 'Fix this' }).click();
    await expectStep(page, 'GitHub');
  });
});

test.describe('waiting-apple', () => {
  test.use({ scenario: 'waiting-apple' });

  test('reload resumes on the first step that isn’t ✓ (the deferred iPhone step), with a welcome-back banner', async ({ page, server }) => {
    await open(page, server);
    await welcome(page, { name: 'Raj', level: 'I’m comfortable' });
    await next(page, 'What you’ll build');
    await answerPlans(page, ['No — just web pages for now', 'Yes, set it up now', 'The simple way (Expo)', 'Just me', 'No, and I don’t need one now']);
    await next(page, 'Start the long waits');
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'I’ve started it' }).first().click();
      await expect(page.getByText('✓ Started')).toHaveCount(i + 1);
    }
    await next(page, 'Set up your Mac');
    await next(page, 'GitHub');
    await connect(page, 'GitHub');
    await next(page, 'Cloudflare');
    await connect(page, 'Cloudflare');
    await next(page, 'iPhone apps');

    await radio(page, 'Not yet').click();
    await expect(page.getByText('Waiting for Apple (usually up to 2 days).')).toBeVisible();
    await continueBtn(page).click();
    await page.locator('#step-result').getByRole('button', { name: 'Finish this later' }).click();
    await expectStep(page, 'Save & finish');
    await expect(navItem(page, 'iPhone apps').locator('.nav-dot')).toHaveClass(/pending/);

    await page.reload();
    await expect(page.locator('body.ready')).toHaveCount(1);
    await expectStep(page, 'iPhone apps');
    await expect(page.locator('#banner .welcome-back')).toContainText('Welcome back, Raj');
    await expect(page.locator('#banner .welcome-back')).toContainText('waiting for Apple to approve your developer account');
    for (const done of ['Welcome', 'What you’ll build', 'Start the long waits', 'Set up your Mac', 'GitHub', 'Cloudflare']) {
      await expect(navItem(page, done).locator('.nav-dot')).toHaveText('✓');
    }
  });
});
