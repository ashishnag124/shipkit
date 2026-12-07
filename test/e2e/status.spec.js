// Honest status (REVIEWS #1, #2, R3-1, R3-2, R3-4) and resume (REVIEWS #17, R3-5).
import { test, expect } from './fixtures.js';
import {
  open, welcome, answerPlans, next, connect, expectStep, expectPassed, continueBtn, laterLink, radio, navItem, heading, seed,
} from './helpers.js';

const NEXT_PHRASE = 'Setup’s done — do the test deploy.';

// The "## Connected" section of the rendered profile, up to the next heading.
const section = (md, title) => {
  const i = md.search(new RegExp(`^## ${title}.*$`, 'm'));
  return i < 0 ? '' : md.slice(i).split('\n').slice(1).join('\n').split(/^## /m)[0];
};
const connectedSection = (md) => section(md, 'Connected');
const dot = (page, title) => navItem(page, title).locator('.nav-dot');

test.describe('fail-logins', () => {
  test.use({ scenario: 'fail-logins' });

  test('GitHub login fails: no Continue, a plain reason with one retry button, never ✓', async ({ page, server }) => {
    await seed(page, server, { done: ['mac'] });
    await expectStep(page, 'GitHub');
    // Not connected yet: no Continue; the step's own Connect button is the main action.
    await expect(continueBtn(page)).toHaveCount(0);
    await expect(laterLink(page)).toHaveText('Finish this later');
    await connect(page, 'GitHub', { expectOk: false });

    const body = page.locator('#step-body');
    const box = body.locator('.sk-callout', { hasText: 'GitHub didn\'t connect' });
    await expect(box).toBeVisible();
    await expect(box).toContainText('Click Connect GitHub again'); // plain words, says what to do
    await expect(box).not.toContainText('error:');
    await expect(box).not.toContainText('fail-logins');
    // The raw output is only in a collapsed "Details for a helper".
    const helper = body.locator('details', { hasText: 'Details for a helper' });
    await expect(helper).toHaveCount(1);
    await expect(helper).not.toHaveAttribute('open', '');
    await expect(body.getByText('error: the login was not completed', { exact: false })).toBeHidden();
    // One retry button, the same Connect button; no second "Try again".
    await expect(page.getByRole('button', { name: 'Connect GitHub', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(0);
    await expect(continueBtn(page)).toHaveCount(0);
    await expect(page.locator('#step-result .result-ok')).toHaveCount(0);
    await expect(dot(page, 'GitHub')).not.toHaveText('✓');

    await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click();
    await expect(box).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Connect GitHub', exact: true })).toHaveCount(1);
    await expect(continueBtn(page)).toHaveCount(0);
    await expect(dot(page, 'GitHub')).not.toHaveText('✓');
    const v = await server.call('view.get');
    expect(v.state.status.github).not.toBe('done');
    expect(v.verified.github && v.verified.github.ok).toBeFalsy();
  });

  test('failed logins defer to pending, finish lists them with reasons and no test deploy, stay out of memory, resume on the first', async ({ page, server }) => {
    await open(page, server);
    await welcome(page, { name: 'Linda', level: 'Walk me through everything' });
    await next(page, 'What you’ll build');
    await answerPlans(page, ['No — just web pages for now', 'No', 'No, and I don’t need one now']);
    await next(page, 'Set up your Mac');
    await expectPassed(page, 'Set up your Mac');
    await next(page, 'GitHub');

    for (const site of ['GitHub', 'Cloudflare']) {
      await expectStep(page, site);
      await connect(page, site, { expectOk: false });
      await expect(continueBtn(page)).toHaveCount(0);
      await expect(dot(page, site)).not.toHaveText('✓');

      await laterLink(page).click();
      await expect(heading(page)).not.toHaveText(site);
      await expect(dot(page, site)).toHaveClass(/pending/);
      await expect(dot(page, site)).not.toHaveText('✓');
      await expect(navItem(page, site)).toContainText('(not finished yet)');
    }

    await expectStep(page, 'Save & finish');
    await expect(continueBtn(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    const results = page.locator('#finish-results');
    const notYet = results.locator('ul.notyet');
    await expect(notYet).toBeVisible({ timeout: 15_000 });
    await expect(results.locator('h3', { hasText: 'Not working yet' })).toBeVisible();
    for (const name of ['GitHub', 'Cloudflare']) {
      const row = notYet.locator('li', { hasText: name });
      await expect(row).toBeVisible();
      // Each row says why (REVIEWS R3-4).
      await expect(row.locator('.result-reason')).toContainText(`${name}: not connected yet`);
      await expect(results.locator('ul.connected')).not.toContainText(name);
    }
    await expect(results.locator('ul.connected')).toContainText('Tools on your Mac');
    // No "do the test deploy" while services fail; the main button is "Fix this", not Close.
    await expect(page.getByText(NEXT_PHRASE)).toHaveCount(0);
    await expect(page.locator('#step-body')).toContainText('Finish GitHub first');
    await expect(page.getByRole('button', { name: 'Close ShipKit' })).toHaveCount(0);
    await expect(notYet.locator('li', { hasText: 'GitHub' }).getByRole('button', { name: 'Fix this' })).toHaveClass(/sk-btn-primary/);
    await expect(page.locator('#step-body .sk-btn-primary')).toHaveCount(1);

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

    // Reopening lands on the first unfinished step; deferring is not "waiting for GitHub".
    await page.reload();
    await expect(page.locator('body.ready')).toHaveCount(1);
    await expectStep(page, 'GitHub');
    const banner = page.locator('#banner .welcome-back');
    await expect(banner).toContainText('Welcome back, Linda');
    await expect(banner).toContainText('last time you chose to finish “GitHub” later');
    await expect(banner).not.toContainText('waiting for');

    // "Fix this" jumps to the right step.
    await navItem(page, 'Save & finish').click();
    await expectStep(page, 'Save & finish');
    await page.locator('#finish-results ul.notyet li', { hasText: 'Cloudflare' }).getByRole('button', { name: 'Fix this' }).click();
    await expectStep(page, 'Cloudflare');
    await navItem(page, 'Save & finish').click();
    await page.locator('#finish-results ul.notyet li', { hasText: 'GitHub' }).getByRole('button', { name: 'Fix this' }).click();
    await expectStep(page, 'GitHub');
  });
});

test('a later failing check takes the ✓ away: on the step (Check again) and at Save & finish', async ({ page, server }) => {
  await seed(page, server, { done: ['mac'] });
  await expectStep(page, 'GitHub');
  await connect(page, 'GitHub');
  await next(page, 'Cloudflare');
  await connect(page, 'Cloudflare');

  // Both logins are gone now (the fail-logins world starts logged out).
  const r = await server.post('/api/mock', { scenario: 'fail-logins' });
  expect(r.status).toBe(200);

  await navItem(page, 'GitHub').click();
  await expectStep(page, 'GitHub');
  await continueBtn(page).click(); // still looks connected, so the shell offers to check
  const panel = page.locator('#step-result .result-fail');
  await expect(panel.getByRole('heading', { name: 'Not working yet' })).toBeVisible({ timeout: 10_000 });
  await expect(panel).toContainText('GitHub: not connected yet');
  await expect(page.locator('#check-again-btn')).toHaveText('Check again');
  await expect(continueBtn(page)).toHaveCount(0);
  await expectStep(page, 'GitHub');
  await expect(dot(page, 'GitHub')).not.toHaveText('✓');
  await page.locator('#check-again-btn').click();
  await expect(panel).toContainText('GitHub: not connected yet');
  await expect(dot(page, 'GitHub')).not.toHaveText('✓');

  // Cloudflare still shows ✓ from before; the final check fails it and the ✓ goes.
  await expect(dot(page, 'Cloudflare')).toHaveText('✓');
  await navItem(page, 'Save & finish').click();
  await page.getByRole('button', { name: 'Check everything and save' }).click();
  const notYet = page.locator('#finish-results ul.notyet');
  await expect(notYet).toBeVisible({ timeout: 15_000 });
  await expect(notYet.locator('li', { hasText: 'Cloudflare' }).locator('.result-reason')).toContainText('Cloudflare: not connected yet');
  await expect(dot(page, 'Cloudflare')).not.toHaveText('✓');
  await expect(dot(page, 'GitHub')).not.toHaveText('✓');
  await expect(dot(page, 'Set up your Mac')).toHaveText('✓'); // its check still passes
  await expect(page.getByText(NEXT_PHRASE)).toHaveCount(0);
  expect((await server.call('view.get')).state.status.cloudflare).not.toBe('done');
});

test.describe('fresh-mac', () => {
  // Slower mock steps, so each "Waiting for you" window outlasts the UI's 1.5 s poll.
  test.use({ scenario: 'fresh-mac', mockDelay: 500 });

  test('Mac setup: one "Install everything" runs to the end, asks for the person, and ✓ comes only from the check', async ({ page, server }) => {
    const calls = []; // { name, args, result } in the order responses came back
    await page.route('**/api/call', async (route) => {
      const req = route.request().postDataJSON();
      const response = await route.fetch();
      const text = await response.text();
      let result = null;
      try { result = JSON.parse(text).result; } catch { /* not JSON */ }
      calls.push({ name: req && req.name, args: (req && req.args) || {}, result });
      await route.fulfill({ response, body: text });
    });
    await seed(page, server);
    await expectStep(page, 'Set up your Mac');
    await expect(page.locator('.mac-row')).toHaveCount(5);
    await expect(page.locator('.mac-row button')).toHaveCount(0); // rows are status only
    await expect(page.getByText('Finishing touches')).toBeVisible();
    await expect(page.getByText('Terminal settings')).toHaveCount(0);
    const install = page.getByRole('button', { name: 'Install everything', exact: true });
    await expect(install).toHaveCount(1);
    await expect(continueBtn(page)).toHaveCount(0);
    await expect(laterLink(page)).toHaveCount(0); // the next steps need these tools

    await install.click();
    await expect(page.getByText('Waiting for you:')).toBeVisible({ timeout: 20_000 });
    await expect(continueBtn(page)).toHaveCount(0);
    await expect(dot(page, 'Set up your Mac')).not.toHaveText('✓');

    await expectPassed(page, 'Set up your Mac', { timeout: 45_000 });
    await expect(page.getByText('5 of 5 ready')).toBeVisible();
    await expect(page.locator('.mac-row.is-ok')).toHaveCount(5);

    const passIdx = calls.findIndex((c) => c.name === 'check.run' && c.args.service === 'prereqs' && c.result && c.result.ok === true);
    const doneIdx = calls.findIndex((c) => c.name === 'state.patch' && c.args.patch && c.args.patch.status && c.args.patch.status.mac === 'done');
    expect(passIdx).toBeGreaterThanOrEqual(0);
    expect(doneIdx).toBeGreaterThan(passIdx);
    const jobDone = calls.findIndex((c) => c.name === 'job.get' && c.args.key === 'mac-all' && c.result && c.result.state === 'done');
    expect(passIdx).toBeGreaterThan(jobDone === -1 ? calls.findIndex((c) => c.name === 'mac.start') : jobDone);
  });
});

test.describe('waiting-apple', () => {
  test.use({ scenario: 'waiting-apple' });

  test('reload resumes on the first step that isn’t ✓ (the deferred iPhone step), with a welcome-back banner', async ({ page, server }) => {
    await open(page, server);
    await welcome(page, { name: 'Raj', level: 'Keep it short' });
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
    await expect(continueBtn(page)).toHaveCount(0);
    await laterLink(page).click();
    await expectStep(page, 'Save & finish');
    await expect(dot(page, 'iPhone apps')).toHaveClass(/pending/);
    await expect(dot(page, 'iPhone apps')).not.toHaveText('✓');

    await page.reload();
    await expect(page.locator('body.ready')).toHaveCount(1);
    await expectStep(page, 'iPhone apps');
    await expect(page.locator('#banner .welcome-back')).toContainText('Welcome back, Raj');
    await expect(page.locator('#banner .welcome-back')).toContainText('waiting for Apple to approve your developer account');
    for (const done of ['Welcome', 'What you’ll build', 'Start the long waits', 'Set up your Mac', 'GitHub', 'Cloudflare']) {
      await expect(dot(page, done)).toHaveText('✓');
    }
  });
});
