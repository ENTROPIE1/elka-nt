import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => (window.__frameCount || 0) > 5);
const snap = () => page.evaluate(() => ({
  mode: window.__preview.mode,
  timeline: +window.__preview.timeline.toFixed(2),
  p: +window.__preview.p.toFixed(4),
  camDist: +window.__preview.camera.position.distanceTo(window.__preview.controls.target).toFixed(2),
  ornaments: window.__preview.tree.ornaments.length,
  gifts: window.__preview.tree.gifts.length,
}));
console.log('start', await snap());
await page.evaluate(() => window.__preview.setTimeline(21.3));
await page.waitForTimeout(2600);
console.log('after setTimeline(21.3)', await snap());
await page.screenshot({ path: 'shots/auto-full.png' });
await page.evaluate(() => window.__preview.setTimeline(24.9));
await page.waitForTimeout(1300);
console.log('after wrap', await snap());
console.log('errors', errors);
await browser.close();
