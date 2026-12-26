import { chromium } from 'playwright-core';
import fs from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:5173/';
const outDir = process.argv[3] || 'shots/growth';
const width = Number(process.argv[4] || 640);
const height = Number(process.argv[5] || 640);
const values = (process.argv[6] || '0.035,0.08,0.15,0.25,0.4,0.58,0.78,0.9,1').split(',').map(Number);

fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const errors = [];
for (const p of values) {
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(`p=${p}: ${err.message}`));
  await page.goto(`${base}?p=${p}`, { waitUntil: 'load' });
  await page.waitForFunction(() => (window.__frameCount || 0) > 8, null, { timeout: 30000 });
  await page.evaluate(() => {
    const bar = document.querySelector('#debug');
    if (bar) bar.style.display = 'none';
  });
  await page.waitForTimeout(500);
  const file = `${outDir}/p-${String(Math.round(p * 1000)).padStart(4, '0')}.png`;
  await page.screenshot({ path: file });
  const state = await page.evaluate(() => ({ p: window.__preview.p, needles: window.__preview.tree.sprigs.length }));
  console.log(file, JSON.stringify(state));
  await page.close();
}
if (errors.length) console.log('ERRORS', errors.join('\n'));
await browser.close();
