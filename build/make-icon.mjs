// Regenerates the app icon from build/icon.svg:
//   build/icon.png  (1024 x 1024, transparent background)
//   build/icon.icns (all macOS sizes, 16 to 1024)
// Usage: node build/make-icon.mjs [source.svg] [output-folder]
// Needs macOS (sips, iconutil) and Playwright's Chromium (`npx playwright install chromium`).
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const here = import.meta.dirname;
const svgPath = resolve(process.argv[2] || join(here, 'icon.svg'));
const outDir = resolve(process.argv[3] || here);
const png = join(outDir, 'icon.png');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
const svg = readFileSync(svgPath, 'utf8');
await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
await page.locator('svg').screenshot({ path: png, omitBackground: true });
await browser.close();

const work = mkdtempSync(join(tmpdir(), 'shipkit-icon-'));
try {
  const set = join(work, 'icon.iconset');
  execFileSync('mkdir', [set]);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const [scale, suffix] of [[1, ''], [2, '@2x']]) {
      const px = String(size * scale);
      execFileSync('sips', ['-z', px, px, png, '--out', join(set, `icon_${size}x${size}${suffix}.png`)], { stdio: 'ignore' });
    }
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', join(outDir, 'icon.icns')]);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`Wrote ${png} and ${join(outDir, 'icon.icns')}`);
