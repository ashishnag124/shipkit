// Honest status (REVIEWS #1, #2, R3-1, R3-2, R3-4) and resume (REVIEWS #17, R3-5).
import { test, expect } from './fixtures.js';
import {
  open, welcome, answerPlans, next, connect, expectStep, expectPassed, continueBtn, laterLink, radio, navItem, heading, seed,
} from './helpers.js';

const NEXT_PHRASE = 'Setup’s done — put a test page online for me.';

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
    await expect(box).toContainText('This can happen when');
    await expect(box).toContainText('Nothing on your Mac, your website or your email was changed.');
    await expect(box).not.toContainText('Still not working?'); // only from the second failure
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
    await expect(box).toContainText('Still not working? Click Copy diagnostics just below', { timeout: 10_000 });
    await expect(body.locator('.sk-callout-attention')).toHaveCount(1);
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
    await answerPlans(page, ['No — just web pages for now', 'No', 'No, and I don’t need one now', 'Not now']);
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
      await expect(page.locator('#banner .later-saved')).toContainText('Saved for later — it’s marked with an amber dot, and ShipKit will bring you back to it.');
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
    // No test page while services fail; the main button is "Fix this", and Close is the quiet
    // second one with a "safe to close" line (R5-4).
    await expect(page.getByText(NEXT_PHRASE)).toHaveCount(0);
    await expect(page.locator('#step-body')).toContainText('Finish GitHub first');
    await expect(page.locator('#step-body .finish-close')).toContainText('It’s safe to close ShipKit now');
    await expect(page.getByRole('button', { name: 'Close ShipKit' })).toHaveClass(/sk-btn-secondary/);
    await expect(notYet.locator('li', { hasText: 'GitHub' }).getByRole('button', { name: 'Fix this' })).toHaveClass(/sk-btn-primary/);
    await expect(page.locator('#step-body .sk-btn-primary')).toHaveCount(1);
    // Something isn't working: no ✓ for Save & finish, and a quiet way to ask for help.
    await expect(dot(page, 'Save & finish')).not.toHaveText('✓');
    await expect(page.locator('#step-body .finish-help')).toContainText('Need a hand? Copy diagnostics');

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

    // Reopening after a save runs the checkup on Save & finish (test/e2e/health.spec.js): both
    // are still not working, nothing changed, and they stay "finish later", not ✓.
    await page.reload();
    await expect(page.locator('body.ready')).toHaveCount(1);
    await expectStep(page, 'Save & finish');
    await expect(page.locator('#finish-results')).toContainText('Nothing has changed since last time.', { timeout: 15_000 });
    await expect(page.locator('#finish-results ul.stopped')).toHaveCount(0);
    const after = await server.call('view.get');
    expect(after.state.status.github).toBe('pending');
    expect(after.state.status.cloudflare).toBe('pending');

    // "Fix this" jumps to the right step.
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
  await expect(dot(page, 'Save & finish')).not.toHaveText('✓');
  const status = (await server.call('view.get')).state.status;
  // A later failing check is not the person's choice: 'recheck', never 'pending'.
  expect(status.cloudflare).toBe('recheck');
  expect(status.github).toBe('recheck');
  await expect(navItem(page, 'Cloudflare')).toContainText('(needs checking again)');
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
    // Nothing is installed yet, so "Finishing touches" can't be ready either.
    const finishing = page.locator('.mac-row[data-row="shellenv"]');
    await expect(finishing).not.toHaveClass(/is-ok/);
    await expect(finishing).not.toContainText('— ready');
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
    await answerPlans(page, ['No — just web pages for now', 'Yes, set it up now', 'The simple way (Expo)', 'Just me', 'No, and I don’t need one now', 'Not now']);
    await next(page, 'Start the long waits');
    // R5-8: the real action is the filled button; "I've started it" for Xcode is the quiet one until then.
    const openXcode = page.getByRole('button', { name: 'Open Xcode in the App Store' });
    const xcodeStarted = page.locator('.wait-item', { has: openXcode }).getByRole('button', { name: 'I’ve started it' });
    await expect(openXcode).toHaveClass(/sk-btn-primary/);
    await expect(xcodeStarted).toHaveClass(/sk-btn-secondary/);
    await openXcode.click();
    await expect(openXcode).toHaveClass(/sk-btn-secondary/);
    await expect(xcodeStarted).toHaveClass(/sk-btn-primary/);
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

// ---------- added for the round-4 changes ----------

// Runs a background job straight through the API and waits for it to finish.
async function runJob(server, startName, args, key) {
  await server.call(startName, args);
  await expect.poll(async () => ((await server.call('job.get', { key })) || {}).state, { timeout: 30_000 }).toBe('done');
}
const loginViaApi = (server, service) => runJob(server, 'login.start', { service }, `login-${service}`);

// Raj's domain, bought at GoDaddy with nothing on it yet.
const RAJ_DOMAIN = { situation: 'elsewhere-empty', name: 'rajeats.com', registrar: 'GoDaddy' };
const GODADDY_NS = { nameservers: ['ns07.domaincontrol.com', 'ns08.domaincontrol.com'], onCloudflare: false, registrarStill: true, registrar: 'GoDaddy' };
const SWITCHING_NS = { nameservers: ['ns1.example-dns.net', 'ns2.example-dns.net'], onCloudflare: false, registrarStill: false, registrar: null };

test.describe('fail-logins (round 4)', () => {
  test.use({ scenario: 'fail-logins' });

  test('Cloudflare: the code method appears only after a failure; the second failure says "Still not working?" in the one failure box', async ({ page, server }) => {
    await seed(page, server, { done: ['mac', 'github'] });
    await expectStep(page, 'Cloudflare');
    const body = page.locator('#step-body');
    await radio(page, 'Yes, I have one').click();
    await expect(page.getByRole('button', { name: 'Connect Cloudflare', exact: true })).toBeVisible();
    // Nothing tried yet: no code method on screen.
    await expect(body.getByText(/code method|with a code/i)).toHaveCount(0);

    await page.getByRole('button', { name: 'Connect Cloudflare', exact: true }).click();
    const boxes = body.locator('.sk-callout-attention');
    const box = boxes.filter({ hasText: 'Cloudflare didn\'t connect' });
    await expect(box).toBeVisible({ timeout: 10_000 });
    await expect(box).toContainText('This can happen when');
    await expect(box).toContainText('Nothing on your Mac, your website or your email was changed.');
    await expect(box).not.toContainText('Still not working?');
    await expect(page.getByRole('button', { name: 'Try the code method instead' })).toBeVisible();

    await page.getByRole('button', { name: 'Connect Cloudflare', exact: true }).click();
    await expect(box).toContainText('Still not working? Click Copy diagnostics just below', { timeout: 10_000 });
    await expect(boxes).toHaveCount(1); // never two stacked boxes (REVIEWS R4-3)
    await expect(page.getByRole('button', { name: 'Try the code method instead' })).toHaveCount(1);
    await expect(continueBtn(page)).toHaveCount(0);
    await expect(dot(page, 'Cloudflare')).not.toHaveText('✓');
  });

  test('Raj: GoDaddy’s own nameservers still there → "still has its own nameservers", no waiting, and "Not working yet" at Save & finish', async ({ page, server }) => {
    // A "waiting" remembered from an earlier visit must not survive the registrar's nameservers.
    await seed(page, server, { name: 'Raj', level: 'comfortable', domain: { ...RAJ_DOMAIN, nsCheckedAt: '2026-12-01T10:00:00.000Z' }, done: ['mac'] });
    await navItem(page, 'Your domain').click();
    await expectStep(page, 'Your domain');
    const body = page.locator('#step-body');
    await page.getByRole('button', { name: 'Check if it\'s switched' }).click();
    await expect(body.getByText('Not switched yet — GoDaddy still has its own nameservers.')).toBeVisible();
    await expect(body.getByText(/Waiting for Cloudflare/)).toHaveCount(0);
    await expect(page.locator('#time-left-side')).not.toContainText('Cloudflare');
    const d = (await server.call('view.get')).state.domain;
    expect(d.nsRegistrarStill).toBe(true);
    expect(d.nsCheckedAt).toBeFalsy();

    await navItem(page, 'Save & finish').click();
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    const results = page.locator('#finish-results');
    const notYet = results.locator('ul.notyet');
    await expect(notYet).toBeVisible({ timeout: 15_000 });
    await expect(notYet.locator('li', { hasText: 'Your domain' })).toBeVisible();
    await expect(results.locator('ul.waiting')).toHaveCount(0);
    await expect(results.getByRole('heading', { name: 'Waiting on someone else' })).toHaveCount(0);
    await expect(results).not.toContainText('Waiting for Cloudflare');
  });
});

test('a done step that later fails is "recheck", not "pending", and the welcome-back banner says it stopped working', async ({ page, server }) => {
  await seed(page, server, { done: ['mac'] });
  await expectStep(page, 'GitHub');
  await connect(page, 'GitHub');
  await next(page, 'Cloudflare');
  expect((await server.call('view.get')).state.status.github).toBe('done');

  await server.post('/api/mock', { scenario: 'fail-logins' }); // the GitHub login is gone
  await navItem(page, 'GitHub').click();
  await continueBtn(page).click();
  await expect(page.locator('#step-result .result-fail')).toContainText('GitHub: not connected yet', { timeout: 10_000 });
  expect((await server.call('view.get')).state.status.github).toBe('recheck');
  await expect(navItem(page, 'GitHub')).toContainText('(needs checking again)');
  await expect(navItem(page, 'GitHub')).not.toContainText('(not finished yet)');
  await expect(dot(page, 'GitHub')).not.toHaveText('✓');

  await page.reload();
  await expect(page.locator('body.ready')).toHaveCount(1);
  await expectStep(page, 'GitHub'); // the first step that isn't done
  const banner = page.locator('#banner .welcome-back');
  await expect(banner).toContainText('Welcome back, Linda — GitHub stopped working since last time. Let’s check it again.');
  await expect(banner).not.toContainText('chose to finish');
  await expect(banner).not.toContainText('later');
});

test.describe('waiting-apple (round 4)', () => {
  test.use({ scenario: 'waiting-apple' });
  const IPHONE = { data: 'none', ios: 'now', iosPath: 'expo' };

  test('Save & finish gets its ✓ only when nothing is "Not working yet"; things only waiting don’t block it', async ({ page, server }) => {
    await loginViaApi(server, 'github');
    await loginViaApi(server, 'cloudflare');
    await seed(page, server, { name: 'Raj', level: 'comfortable', plans: IPHONE, done: ['waits', 'mac', 'github', 'cloudflare'] });
    await navItem(page, 'Save & finish').click();
    await expectStep(page, 'Save & finish');
    const results = page.locator('#finish-results');
    const finishDot = dot(page, 'Save & finish');

    // Expo isn't connected: something is not working, so no ✓.
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    await expect(results.locator('ul.notyet li', { hasText: 'Expo' })).toBeVisible({ timeout: 15_000 });
    await expect(results.locator('ul.waiting li', { hasText: 'App Store Connect key' })).toBeVisible();
    await expect(finishDot).not.toHaveText('✓');
    expect((await server.call('view.get')).state.status.finish).not.toBe('done');

    // Now the only thing left is waiting on Apple: the ✓ comes.
    await loginViaApi(server, 'expo');
    await page.getByRole('button', { name: 'Check everything again and save' }).click();
    await expect(results.locator('ul.notyet')).toHaveCount(0, { timeout: 15_000 });
    await expect(results.locator('ul.waiting li', { hasText: 'App Store Connect key' })).toBeVisible();
    await expect(finishDot).toHaveText('✓');
    expect((await server.call('view.get')).state.status.finish).toBe('done');
  });

  test('iPhone: Apple says he isn’t on the team yet → amber box and the access question again, never "✓ You’re on the team"', async ({ page, server }) => {
    await server.call('state.patch', { patch: { apple: { owner: 'other' } } });
    await seed(page, server, { name: 'Raj', level: 'comfortable', plans: IPHONE, done: ['waits', 'mac', 'github', 'cloudflare'] });
    await expectStep(page, 'iPhone apps');
    await page.getByRole('button', { name: 'Connect Expo', exact: true }).click();
    await expect(page.getByText('Expo and Xcode are ready.')).toBeVisible({ timeout: 10_000 });
    await radio(page, 'Yes, I accepted their invitation').click();
    const saveFor = (field) => page.locator('.sk-field', { has: field }).getByRole('button', { name: 'Save', exact: true });
    const team = page.getByRole('textbox', { name: 'Team ID' });
    await team.fill('A1B2C3D4E5');
    await saveFor(team).click();
    await expect(page.locator('.sk-done-line', { hasText: 'Team ID A1B2C3D4E5' })).toContainText('Saved ✓ — enrolled as an organization');
    const issuer = page.getByRole('textbox', { name: 'Issuer ID' });
    await issuer.fill('57246542-96fe-1a63-e053-0824d011072a');
    await saveFor(issuer).click();
    await expect(page.getByText(/^Issuer ID: Saved ✓/)).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose the key file…' }).click();
    await (await chooser).setFiles({ name: 'AuthKey_MOCK123456.p8', mimeType: 'application/octet-stream', buffer: Buffer.from('-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n') });

    // The key check runs by itself and Apple answers "not on the team yet".
    const box = page.locator('#step-body .sk-callout-attention', { hasText: 'Apple says you\'re not on the team yet' });
    await expect(box).toBeVisible({ timeout: 10_000 });
    await expect(box).toContainText('The owner hasn\'t added you to their Apple team yet');
    const question = page.getByRole('group', { name: 'Has the owner added you to their Apple team as Admin?' });
    await expect(question).toBeVisible();
    await expect(radio(page, 'Yes, I accepted their invitation')).not.toBeChecked();
    // The box comes first, then the question.
    expect((await box.boundingBox()).y).toBeLessThan((await question.boundingBox()).y);
    await expect(page.getByText('You\'re on the owner\'s Apple team.')).toHaveCount(0);
    await expect(page.locator('#step-result .result-ok')).toHaveCount(0);
    await expect(dot(page, 'iPhone apps')).not.toHaveText('✓');
  });
});

test.describe('fresh-mac (round 4)', () => {
  test.use({ scenario: 'fresh-mac' });

  test('finish: when the Claude app is missing it says "Get the Claude app first"', async ({ page, server }) => {
    await seed(page, server, { done: [] });
    await runJob(server, 'mac.start', { action: 'all' }, 'mac-all');
    await loginViaApi(server, 'github');
    await loginViaApi(server, 'cloudflare');
    await navItem(page, 'Save & finish').click();
    await expectStep(page, 'Save & finish');
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    const connected = page.locator('#finish-results ul.connected');
    await expect(connected).toBeVisible({ timeout: 15_000 });
    for (const name of ['Tools on your Mac', 'GitHub', 'Cloudflare']) await expect(connected).toContainText(name);
    const getApp = page.locator('#step-body .sk-callout', { hasText: 'Get the Claude app first' });
    await expect(getApp).toBeVisible();
    await expect(getApp).toContainText('Claude Code needs a paid Claude plan');
    // R5-2: why "Claude Code ✓" and "no Claude app" aren't a contradiction, and how to install it.
    await expect(getApp).toContainText('The Claude app is the window where you talk to it — a separate download');
    await expect(getApp.locator('ol li')).toHaveCount(3);
    await expect(getApp).toContainText('drag Claude into your Applications folder');
    await expect(page.locator('#step-body')).not.toContainText('test deploy');
    await expect(page.locator('#step-body')).toContainText('Then open the Claude app and click Code.');
    // The numbers carry on after the box's three steps instead of starting again at 1.
    await expect(page.locator('#step-body ol', { hasText: 'Then open the Claude app' })).toHaveAttribute('start', '4');
  });
});

test('domain: the sidebar names Cloudflare as a wait only while the domain really waits on it, and then says under an hour', async ({ page, server }) => {
  // The happy mock reports Cloudflare's nameservers at once; `held` stands in for the lookup.
  let held = GODADDY_NS;
  await page.route('**/api/call', async (route) => {
    const body = route.request().postDataJSON();
    if (held && body && body.name === 'domain.nameservers') return route.fulfill({ json: { result: held } });
    return route.fallback();
  });
  await seed(page, server, { name: 'Raj', level: 'comfortable', domain: RAJ_DOMAIN, done: ['mac', 'github', 'cloudflare'] });
  await expectStep(page, 'Your domain');
  const wait = page.locator('#time-left-side .time-wait');
  const check = page.getByRole('button', { name: 'Check if it\'s switched' });

  // He hasn't changed anything yet: nothing to wait for.
  await expect(page.locator('#time-left-side .time-main')).toHaveText(/of your time left/);
  await expect(wait).toHaveCount(0);
  // GoDaddy's own nameservers are still there: still nothing to wait for.
  await check.click();
  await expect(page.getByText('Not switched yet — GoDaddy still has its own nameservers.')).toBeVisible();
  await expect(wait).toHaveCount(0);

  // GoDaddy's are gone, Cloudflare isn't active yet: a real wait, and a short one.
  held = SWITCHING_NS;
  await check.click();
  await expect(page.locator('#step-body').getByText(/Waiting for Cloudflare/)).toBeVisible();
  await expect(wait).toHaveText('Plus waiting on Cloudflare, which is usually under an hour — you can finish everything else meanwhile.');
  await expect(page.locator('#time-left .time-wait')).toHaveText(/usually under an hour/);

  // Cloudflare is active and the domain's check passed: no longer a wait, even though the
  // step isn't marked done and the earlier "waiting" is still remembered.
  held = null;
  await server.call('secret.set', { name: 'CLOUDFLARE_DNS_API_TOKEN', value: 'fake-e2e-dns-token-0000000000' });
  await server.call('domain.zone');
  expect((await server.call('check.run', { service: 'domain' })).ok).toBe(true);
  const v = await server.call('view.get');
  expect(v.state.domain.nsCheckedAt).toBeTruthy();
  expect(v.state.status.domain).not.toBe('done');
  await page.reload();
  await expect(page.locator('body.ready')).toHaveCount(1);
  await expect(page.locator('#time-left-side')).not.toContainText('Cloudflare');
  await expect(wait).toHaveCount(0);
});

// ---------- added for the round-5 changes ----------

test.describe('round 5: iPhone and finish', () => {
  const IPHONE = { data: 'none', ios: 'now', iosPath: 'expo' };
  const saveFor = (page, field) => page.locator('.sk-field', { has: field }).getByRole('button', { name: 'Save', exact: true });

  test('R5-6: "Yes, I accepted" is only what he said — no ✓ for the team until the real key check passes', async ({ page, server }) => {
    await server.call('state.patch', { patch: { apple: { owner: 'other' } } });
    await seed(page, server, { name: 'Raj', level: 'comfortable', plans: IPHONE, done: ['waits', 'mac', 'github', 'cloudflare'] });
    await expectStep(page, 'iPhone apps');
    await page.getByRole('button', { name: 'Connect Expo', exact: true }).click();
    await expect(page.getByText('Expo and Xcode are ready.')).toBeVisible({ timeout: 10_000 });
    await radio(page, 'Yes, I accepted their invitation').click();
    const body = page.locator('#step-body');
    await expect(body.getByText('You said the owner added you — ShipKit checks this once the key is in.')).toBeVisible();
    await expect(body.getByText('You\'re on the owner\'s Apple team.')).toHaveCount(0);
    await expect(body).toContainText('If Apple asks you to enroll or pay, or you can\'t find Membership details, stop — the owner hasn\'t added you yet. Click Finish this later.');

    const team = page.getByRole('textbox', { name: 'Team ID' });
    await team.fill('A1B2C3D4E5');
    await saveFor(page, team).click();
    const issuer = page.getByRole('textbox', { name: 'Issuer ID' });
    await expect(issuer).toHaveAttribute('placeholder', /^Looks like: /);
    await issuer.fill('57246542-96fe-1a63-e053-0824d011072a');
    await saveFor(page, issuer).click();
    await expect(body.getByText('You\'re on the owner\'s Apple team.')).toHaveCount(0);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose the key file…' }).click();
    await (await chooser).setFiles({ name: 'AuthKey_MOCK123456.p8', mimeType: 'application/octet-stream', buffer: Buffer.from('-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n') });
    // The real check passed: now, and only now, the ✓.
    await expect(page.getByText('The Apple key works.')).toBeVisible({ timeout: 10_000 });
    await expect(body.locator('.sk-done-line', { hasText: 'You\'re on the owner\'s Apple team.' })).toContainText('✓');
    await expect(body.getByText(/^You said the owner added you/)).toHaveCount(0);
  });

  test('R5-5: after "Not yet" the finish screen lists the owner as a wait, with no Fix this and no time left', async ({ page, server }) => {
    for (const svc of ['github', 'cloudflare', 'expo']) await loginViaApi(server, svc);
    await server.call('state.patch', { patch: { apple: { owner: 'other' } } });
    await seed(page, server, { name: 'Raj', level: 'comfortable', plans: IPHONE, done: ['waits', 'mac', 'github', 'cloudflare'] });
    await expectStep(page, 'iPhone apps');
    await radio(page, 'Not yet').click();
    await expect(page.getByText('Waiting for the owner.')).toBeVisible();
    await laterLink(page).click();
    await expectStep(page, 'Save & finish');
    await page.getByRole('button', { name: 'Check everything and save' }).click();
    const results = page.locator('#finish-results');
    const row = results.locator('ul.waiting li', { hasText: 'App Store Connect key' });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row).toContainText('Waiting for the owner to add you to Apple');
    await expect(row.getByRole('button', { name: 'Fix this' })).toHaveCount(0);
    await expect(results.locator('ul.notyet')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fix this' })).toHaveCount(0);
    await expect(dot(page, 'Save & finish')).toHaveText('✓');
    // Nothing left for him to do: no "of your time left".
    await expect(page.locator('#time-left-side .time-main')).not.toContainText('of your time left');
  });
});

test.describe('round 5: Xcode on the iPhone step', () => {
  test.use({ scenario: 'fresh-mac' });
  const IPHONE = { data: 'none', ios: 'now', iosPath: 'native' };

  test('R5-7: Xcode missing → the reason sits inside the box, without "in the iPhone step"; calm line if he started the download', async ({ page, server }) => {
    await seed(page, server, { name: 'Raj', level: 'comfortable', plans: IPHONE, done: ['waits', 'mac', 'github', 'cloudflare'] });
    await expectStep(page, 'iPhone apps');
    const body = page.locator('#step-body');
    const box = body.locator('.sk-check .sk-callout-pending');
    await expect(box).toContainText('Xcode: not installed yet — click Open Xcode in the App Store', { timeout: 10_000 });
    await expect(box).toContainText('Not working yet');
    await expect(body.locator('.sk-check')).not.toContainText('in the iPhone step');

    // He said "I've started it" on the waits step: a calm grey line instead of amber.
    await server.call('state.patch', { patch: { status: { ticks: { xcodeDownload: 'started' } } } });
    await page.getByRole('button', { name: 'Check Xcode' }).click();
    await expect(body.locator('.sk-check .sk-hint')).toHaveText('Still downloading? Come back when it\'s installed and click Check Xcode.');
    await expect(box).toHaveCount(0);
    await expect(dot(page, 'iPhone apps')).not.toHaveText('✓');
  });
});
