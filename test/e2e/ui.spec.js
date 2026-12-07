// Layout and wording rules: no scroll jumps (REVIEWS #7), narrow window (#19),
// comfort level changes the UI and one time estimate (#15).
/* global window, document */
import { test, expect } from './fixtures.js';
import { open, welcome, answerPlans, next, expectStep, heading, radio, navItem } from './helpers.js';

const scrollY = (page) => page.evaluate(() => window.scrollY);

test('plans: answering a question keeps the scroll position; changing step scrolls to the heading', async ({ page, server }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await next(page, 'What you’ll build');

  for (const answer of ['Yes, simple things', 'No']) {
    const r = radio(page, answer);
    await r.scrollIntoViewIfNeeded();
    // Scroll a little further so the page is clearly away from the top but the choice is still in view.
    await page.evaluate(() => window.scrollBy(0, 60));
    await expect(r).toBeInViewport();
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(0);
    // Track the lowest scroll position seen while the answer re-renders the step.
    await page.evaluate(() => {
      window.__minY = window.scrollY;
      window.addEventListener('scroll', () => { window.__minY = Math.min(window.__minY, window.scrollY); });
    });
    const n = await page.locator('.answered').count();
    await r.click();
    await expect(page.locator('.answered')).toHaveCount(n + 1);
    await page.waitForTimeout(400); // let the smooth "reveal" scroll settle
    expect(await page.evaluate(() => window.__minY)).toBeGreaterThan(0);
    expect(await scrollY(page)).toBeGreaterThan(0);
  }
  await answerPlans(page, ['No, and I don’t need one now']);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await scrollY(page)).toBeGreaterThan(0);
  await next(page, 'Set up your Mac');
  await expect(heading(page)).toBeInViewport();
  const box = await heading(page).boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeLessThan(200);
});

test('narrow window: the step list collapses to "Step N of M · Title" and still moves between steps', async ({ page, server }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  await open(page, server);
  const toggle = page.locator('#nav-toggle');
  const list = page.locator('#step-nav');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveText(/^Step 1 of \d+ · Welcome/);
  const total = Number((await toggle.textContent()).match(/of (\d+)/)[1]);
  await expect(list).toBeHidden();
  expect((await toggle.boundingBox()).height).toBeLessThan(80); // one line

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(list).toBeVisible();
  await navItem(page, 'What you’ll build').click();
  await expectStep(page, 'What you’ll build');
  await expect(list).toBeHidden();
  await expect(toggle).toHaveText(`Step 2 of ${total} · What you’ll build▾`);

  await toggle.click();
  await navItem(page, 'Welcome').click();
  await expectStep(page, 'Welcome');
  await expect(toggle).toHaveText(/^Step 1 of \d+ · Welcome/);
  await expect(list).toBeHidden();
});

test('comfort level changes the UI: inline definitions and plain wording vs tooltips and short technical lines; extra help collapsed at both', async ({ page, server }) => {
  await open(page, server);
  const glossary = page.locator('#step-body details', { hasText: 'Words you’ll see' });
  const glossaryItem = glossary.locator('.glossary li').first();
  const termDef = page.locator('#step-body .sk-term-def');
  const termTip = page.locator('#step-body .sk-term-tip');
  const helper = page.locator('#step-body details', { hasText: 'For a helper: do this from Terminal' });
  const finishing = page.locator('.mac-row[data-row="shellenv"]');

  // A missing name is reported right under the field (REVIEWS R3-14).
  await page.locator('#continue-btn').click();
  const nameField = page.locator('.sk-field', { has: page.getByLabel('Your first name') });
  await expect(nameField.locator('#name-err')).toHaveText('Please type your first name here.');
  await expect(page.getByLabel('Your first name')).toHaveAttribute('aria-invalid', 'true');
  await expectStep(page, 'Welcome');

  // Walk me through everything: definitions inline, plain wording.
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await expect(page.locator('body')).toHaveClass(/level-new/);
  // The glossary is a collapsed block at both levels (REVIEWS R3-14).
  await expect(glossary.locator('summary')).toBeVisible();
  await expect(glossary).not.toHaveAttribute('open', '');
  await expect(glossaryItem).toBeHidden();
  await navItem(page, 'GitHub').click();
  await expect(termDef.first()).toBeVisible();
  await expect(termTip).toHaveCount(0);
  await radio(page, 'Yes, I have one').click();
  // Terminal help is for a helper: collapsed at both levels (REVIEWS R3-3).
  await expect(helper).toHaveCount(1);
  await expect(helper).not.toHaveAttribute('open', '');
  await expect(helper.getByText('gh auth login', { exact: false })).toBeHidden();
  await navItem(page, 'Set up your Mac').click();
  await expect(finishing).toContainText('Finishing touches');
  await expect(finishing).toContainText('Tells your Mac — and Claude — where the new tools are.');
  await expect(finishing).not.toContainText('~/.zprofile');

  // Keep it short: definitions as tooltips, the technical one-liner.
  await navItem(page, 'Welcome').click();
  await radio(page, 'Keep it short').click();
  await expect(page.locator('body')).toHaveClass(/level-comfortable/);
  await expect(glossary.locator('summary')).toBeVisible();
  await expect(glossary).not.toHaveAttribute('open', '');
  await expect(glossaryItem).toBeHidden();
  await navItem(page, 'GitHub').click();
  await expect(termDef).toHaveCount(0);
  await expect(termTip.first()).toBeVisible();
  await expect(helper).toHaveCount(1);
  await expect(helper).not.toHaveAttribute('open', '');
  await expect(helper.getByText('gh auth login', { exact: false })).toBeHidden();
  await navItem(page, 'Set up your Mac').click();
  await expect(finishing).toContainText('Finishing touches');
  await expect(finishing).toContainText('~/.zprofile');
  await expect(finishing).not.toContainText('Tells your Mac — and Claude — where the new tools are.');
});

test('one time estimate: Welcome, the header and the sidebar agree, before and after choices', async ({ page, server }) => {
  const pick = (t) => (t.match(/about (.+?) of clicking/i) || [])[1];
  const compare = async () => {
    const onWelcome = pick(await page.locator('#step-body .sk-callout', { hasText: 'How long this takes' }).textContent());
    const header = pick(await page.locator('#time-left').textContent());
    const side = pick(await page.locator('#time-left-side').textContent());
    expect(onWelcome).toBeTruthy();
    expect(header).toBe(onWelcome);
    expect(side).toBe(onWelcome);
    return onWelcome;
  };
  await open(page, server);
  const first = await compare();

  await welcome(page, { name: 'Raj', level: 'Keep it short' });
  await next(page, 'What you’ll build');
  await answerPlans(page, ['Yes, a real server', 'Yes, set it up now', 'The simple way (Expo)', 'Just me', 'No, and I don’t need one now']);
  await page.getByRole('button', { name: '← Back' }).click();
  await expectStep(page, 'Welcome');
  const second = await compare();
  expect(second).not.toBe(first); // the choices changed it, everywhere at once
});
