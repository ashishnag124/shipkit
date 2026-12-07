// UI helpers shared by the specs. Selectors use roles and visible text; the few ids used
// (#step-heading, #continue-btn, #nav-toggle, #conn-banner, #time-left) are the shell's own.
import { expect } from '@playwright/test';

export async function open(page, server) {
  await page.goto(server.url);
  await expect(page.locator('body.ready')).toHaveCount(1);
}

export const heading = (page) => page.locator('#step-heading');
export const continueBtn = (page) => page.locator('#continue-btn');
export const stepItems = (page) => page.locator('#step-list .nav-title');
export const navItem = (page, title) => page.locator('#step-list .nav-item').filter({ hasText: title });
export const radio = (page, label) => page.getByRole('radio', { name: new RegExp(`^${escape(label)}`) });

function escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Titles in the step list, without the "1. " numbering.
export async function stepTitles(page) {
  return (await stepItems(page).allTextContents()).map((t) => t.replace(/^\d+\.\s*/, ''));
}

export async function expectStep(page, title) {
  await expect(heading(page)).toHaveText(title);
}

// Presses Continue and waits until the given step is on screen.
export async function next(page, nextTitle) {
  await continueBtn(page).click();
  await expectStep(page, nextTitle);
}

export async function welcome(page, { name, level }) {
  await expectStep(page, 'Welcome');
  const field = page.getByLabel('Your first name');
  await field.fill(name);
  await field.press('Enter');
  await radio(page, level).click();
  await expect(radio(page, level)).toBeChecked();
}

// Answers the plans questions in order. Each entry: a radio label, or { text } for the
// domain name field.
export async function answerPlans(page, answers, { complete = true } = {}) {
  await expectStep(page, 'What you’ll build');
  const answered = page.locator('.answered');
  for (const a of answers) {
    // Answered questions collapse to a line; wait for that before the next one.
    const n = await answered.count();
    if (typeof a === 'object') {
      const f = page.getByLabel('What is your domain?');
      await f.fill(a.text);
      await f.press('Enter');
    } else {
      await radio(page, a).click();
    }
    await expect(answered).toHaveCount(n + 1);
  }
  if (complete) await expect(page.getByText('That’s everything.')).toBeVisible();
}

// GitHub / Cloudflare: "Yes, I have one" then the Connect button bound to the login job.
export async function connect(page, site, { expectOk = true } = {}) {
  await radio(page, 'Yes, I have one').click();
  await page.getByRole('button', { name: `Connect ${site}`, exact: true }).click();
  if (expectOk) await expect(page.getByText(`${site} is connected`)).toBeVisible({ timeout: 10_000 });
  else await expect(page.getByText(`${site} didn't connect`)).toBeVisible({ timeout: 10_000 });
}
