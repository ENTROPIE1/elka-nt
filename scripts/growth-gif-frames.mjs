import { chromium } from 'playwright-core';
import fs from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:5173/';
const outDir = process.argv[3] || 'shots/growth-gif-frames';
const width = 540;
const height = 540;

const START_P = 0.035;
const HOLD_START = 0.8;
const GROW_END = 21.0;
const easeInOutSine = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);
function growthAt(t) {
  if (t < HOLD_START) return START_P;
  if (t >= GROW_END) return 1;
  const x = (t - HOLD_START) / (GROW_END - HOLD_START);
  return START_P + (1 - START_P) * easeInOutSine(x);
}

fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const total = 31; // 0..24 s, 0.8 s per frame => 24.8 s gif
for (let i = 0; i < total; i += 1) {
  const t = i * 0.8;
  const p = growthAt(t);
  const page = await context.newPage();
  await page.goto(`${base}?p=${p.toFixed(5)}`, { waitUntil: 'load' });
  await page.waitForFunction(() => (window.__frameCount || 0) > 8, null, { timeout: 30000 });
  await page.evaluate(() => {
    const bar = document.querySelector('#debug');
    if (bar) bar.style.display = 'none';
  });
  await page.waitForTimeout(120);
  const file = `${outDir}/f_${String(i).padStart(2, '0')}.png`;
  await page.screenshot({ path: file });
  console.log(i, t.toFixed(1), p.toFixed(4), file);
  await page.close();
}
await browser.close();
