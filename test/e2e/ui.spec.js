// Layout and wording rules: no scroll jumps (REVIEWS #7), narrow window (#19),
// comfort level changes the UI and one time estimate (#15).
/* global window, document */
import { test, expect } from './fixtures.js';
import { open, welcome, answerPlans, next, expectStep, heading, radio, navItem, seed, laterLink, connect } from './helpers.js';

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
  await answerPlans(page, ['No, and I don’t need one now', 'Not now']);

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
  // "Finishing touches" reads the same at both levels; the ~/.zprofile detail is only for a
  // helper, inside a collapsed block.
  const expectFinishingTouches = async () => {
    await expect(finishing).toContainText('Finishing touches');
    await expect(finishing).toContainText('Makes the new tools easy for Claude to find.');
    const block = finishing.locator('details', { hasText: 'For a helper: do this from Terminal' });
    await expect(block).toHaveCount(1);
    await expect(block).not.toHaveAttribute('open', '');
    await expect(block.getByText('~/.zprofile', { exact: false })).toBeHidden();
  };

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
  await expectFinishingTouches();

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
  await expectFinishingTouches();
});

test('one time estimate: Welcome, the header and the sidebar agree, before and after choices; waiting is a separate line', async ({ page, server }) => {
  const pick = (t) => (t.match(/about (.+?) of your time/i) || [])[1];
  const welcomeBox = page.locator('#step-body .sk-callout', { hasText: 'How long this takes' });
  const compare = async () => {
    const onWelcome = pick(await welcomeBox.textContent());
    const header = pick(await page.locator('#time-left .time-main').textContent());
    const side = pick(await page.locator('#time-left-side .time-main').textContent());
    expect(onWelcome).toBeTruthy();
    expect(header).toBe(onWelcome);
    expect(side).toBe(onWelcome);
    await expect(page.locator('#time-left .time-main')).toHaveText(/^About .+ of your time left$/);
    return onWelcome;
  };
  await open(page, server);
  const first = await compare();
  await expect(page.locator('#time-left-side .time-wait')).toHaveCount(0); // nothing to wait on yet

  await welcome(page, { name: 'Raj', level: 'Keep it short' });
  await next(page, 'What you’ll build');
  // The time is on Welcome and in the sidebar / top bar only, not in other steps' bodies.
  await expect(page.locator('#step-body')).not.toContainText(/of your time/i);
  await answerPlans(page, ['Yes, a real server', 'Yes, set it up now', 'The simple way (Expo)', 'Just me', 'No, and I don’t need one now', 'Not now']);
  await page.getByRole('button', { name: '← Back' }).click();
  await expectStep(page, 'Welcome');
  const second = await compare();
  expect(second).not.toBe(first); // the choices changed it, everywhere at once
  // Waiting on Apple is its own line, never folded into the minutes.
  for (const id of ['#time-left', '#time-left-side']) {
    await expect(page.locator(`${id} .time-wait`)).toHaveText(/^Plus waiting on Apple\b/);
    await expect(page.locator(`${id} .time-main`)).not.toContainText('waiting');
  }
  await expect(welcomeBox).toContainText('Plus waiting on Apple');
});

test('"One more thing" goes away as soon as the missing answer is given on What you’ll build', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await next(page, 'What you’ll build');
  await answerPlans(page, ['Yes, simple things', 'No'], { complete: false });
  await page.locator('#continue-btn').click();
  const box = page.locator('#step-result .result-fail', { hasText: 'One more thing' });
  await expect(box).toBeVisible();
  await expect(box).toContainText('Please answer: “Do you have your own web address (a domain, like yourname.com)?”');
  await expectStep(page, 'What you’ll build');

  await answerPlans(page, ['No, and I don’t need one now', 'Not now']);
  await expect(page.locator('#step-result')).not.toContainText('One more thing');
  await expect(page.locator('#step-result .result-fail')).toHaveCount(0);
  await next(page, 'Set up your Mac');
});

test('an opened details block stays open when the step re-renders', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await next(page, 'What you’ll build');
  const more = page.locator('#step-body details', { hasText: 'More options (most people can skip these)' });
  await expect(more).not.toHaveAttribute('open', '');
  await more.locator('summary').click();
  await expect(more).toHaveAttribute('open', '');
  // Each answer re-renders the step body.
  await answerPlans(page, ['Yes, simple things', 'No'], { complete: false });
  await expect(more).toHaveAttribute('open', '');
  await expect(more.getByText('When Claude finishes a change to your code…')).toBeVisible();
});

test('GitHub without an account: make it and connect in one go, sign-up details collapsed', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await navItem(page, 'GitHub').click();
  await expectStep(page, 'GitHub');
  await radio(page, 'No, not yet').click();
  const body = page.locator('#step-body');
  await expect(body.getByRole('heading', { name: 'Make your account and connect, in one go' })).toBeVisible();
  const signup = body.locator('details', { hasText: 'What GitHub will ask when you sign up' });
  await expect(signup).toHaveCount(1);
  await expect(signup).not.toHaveAttribute('open', '');
  await expect(signup.getByText('recovery codes', { exact: false })).toBeHidden();
  // One trip: the same Connect button, no separate sign-up step first.
  await expect(page.getByRole('button', { name: 'Connect GitHub', exact: true })).toHaveCount(1);
});

// Minutes in a time line: "About 1 hour 5 minutes of your time left" → 65.
const minutesIn = (t) => {
  const m = String(t).match(/about (?:(\d+) hours?)?\s*(?:(\d+) minutes)?/i);
  return m ? Number(m[1] || 0) * 60 + Number(m[2] || 0) : NaN;
};
const sideTime = (page) => page.locator('#time-left-side .time-main');

test('time left never goes up unless an answer adds a step, and then it says why', async ({ page, server }) => {
  await open(page, server);
  await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
  await next(page, 'What you’ll build');
  await answerPlans(page, ['No — just web pages for now', 'No', 'No, and I don’t need one now', 'Not now']);
  const before = minutesIn(await sideTime(page).textContent());
  expect(before).toBeGreaterThan(0);
  await expect(page.locator('#time-left-side .time-note')).toHaveCount(0);

  // "No, not yet" on GitHub makes that step longer, but adds no step: the time doesn't rise.
  await navItem(page, 'GitHub').click();
  await radio(page, 'No, not yet').click();
  await expect(page.getByRole('heading', { name: 'Make your account and connect, in one go' })).toBeVisible();
  await page.waitForTimeout(300);
  expect(minutesIn(await sideTime(page).textContent())).toBeLessThanOrEqual(before);

  // An answer that adds a step (Railway) may raise it, and says so — until the next step change.
  await navItem(page, 'What you’ll build').click();
  await page.getByRole('button', { name: 'Change' }).first().click();
  await radio(page, 'Yes, a real server').click();
  await expect(navItem(page, 'Railway')).toHaveCount(1);
  await expect(page.locator('#time-left-side .time-note')).toHaveText('More time because you added Railway.');
  expect(minutesIn(await sideTime(page).textContent())).toBeGreaterThan(before);
  await navItem(page, 'GitHub').click();
  await expect(page.locator('#time-left-side .time-note')).toHaveCount(0);
});

test.describe('waiting-apple', () => {
  test.use({ scenario: 'waiting-apple' });

  test('time left: "Nothing left for you to do right now" when the only unfinished step waits on Apple', async ({ page, server }) => {
    await server.call('state.patch', { patch: {
      name: 'Raj', level: 'comfortable', plans: { data: 'none', ios: 'now', iosPath: 'expo' }, domain: { situation: 'none' }, apple: { owner: 'me' },
      status: Object.fromEntries(['welcome', 'plans', 'waits', 'mac', 'github', 'cloudflare'].map((id) => [id, 'done'])),
    } });
    await server.call('state.patch', { patch: { status: { iphone: 'pending' } } });
    await open(page, server);
    await expectStep(page, 'iPhone apps');
    // Save & finish hasn't been run yet: that's still theirs to do.
    await expect(sideTime(page)).toHaveText(/^About 5 minutes of your time left$/);

    for (const service of ['github', 'cloudflare']) {
      await server.call('login.start', { service });
      await expect.poll(async () => (await server.call('job.get', { key: `login-${service}` })).state, { timeout: 10_000 }).toBe('done');
    }
    await server.call('finish.run');
    await expect.poll(async () => (await server.call('job.get', { key: 'finish' })).state, { timeout: 15_000 }).toBe('done');
    await page.reload();
    await expect(page.locator('body.ready')).toHaveCount(1);
    for (const id of ['#time-left', '#time-left-side']) {
      await expect(page.locator(`${id} .time-main`)).toHaveText('Nothing left for you to do right now');
      await expect(page.locator(`${id} .time-wait`)).toHaveText(/^Waiting on Apple, which can take days\.$/);
    }
  });
});

test.describe('fail-logins', () => {
  test.use({ scenario: 'fail-logins' });

  test('"Saved for later" shows once, on the step you land on, and is gone on the next step', async ({ page, server }) => {
    await seed(page, server, { done: ['mac'] });
    await expectStep(page, 'GitHub');
    await laterLink(page).click();
    await expectStep(page, 'Cloudflare');
    const later = page.locator('#banner .later-saved');
    await expect(later).toHaveCount(1);
    await navItem(page, 'Save & finish').click();
    await expectStep(page, 'Save & finish');
    await expect(later).toHaveCount(0);
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    await expect(page.locator('#finish-results')).toBeVisible({ timeout: 15_000 });
    await expect(later).toHaveCount(0);
    await page.reload();
    await expect(page.locator('body.ready')).toHaveCount(1);
    await expect(later).toHaveCount(0);
  });

  test('second login failure: "Still not working?" with Copy diagnostics in the failure box, kept after a reload', async ({ page, server }) => {
    await seed(page, server, { done: ['mac'] });
    await connect(page, 'GitHub', { expectOk: false });
    const box = page.locator('#step-body .sk-callout', { hasText: 'GitHub didn\'t connect' });
    await expect(box.getByRole('button', { name: 'Copy diagnostics' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click();
    await expect(box).toContainText('Still not working? Click Copy diagnostics just below', { timeout: 10_000 });
    await expect(box.getByRole('button', { name: 'Copy diagnostics' })).toHaveCount(1);
    await page.reload();
    await expect(page.locator('body.ready')).toHaveCount(1);
    await expectStep(page, 'GitHub');
    await expect(box).toContainText('Still not working? Click Copy diagnostics just below', { timeout: 10_000 });
    await expect(box.getByRole('button', { name: 'Copy diagnostics' })).toHaveCount(1);
  });
});

test.describe('slow login', () => {
  test.use({ mockDelay: 2500 });

  test('while ShipKit waits for the browser, "Open the page again" reopens the login page (allowlisted)', async ({ page, server }) => {
    await seed(page, server, { done: ['mac'] });
    await radio(page, 'Yes, I have one').click();
    await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click();
    const again = page.getByRole('button', { name: 'Open the page again' });
    await expect(again).toBeVisible({ timeout: 10_000 });
    const req = page.waitForRequest((r) => r.url().includes('/api/call') && (r.postDataJSON() || {}).name === 'external.open');
    await again.click();
    expect((await req).postDataJSON().args).toEqual({ url: 'https://github.com/login/device' });
    await expect(page.locator('#step-result .result-fail')).toHaveCount(0); // opened without an error
  });
});
