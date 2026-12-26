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
const read = () => page.evaluate(() => ({
  mode: window.__preview.mode,
  p: +window.__preview.p.toFixed(4),
  slider: document.querySelector('#growth').value,
  out: document.querySelector('#growthOut').textContent,
  btn: document.querySelector('#autoBtn').textContent,
  camDist: +window.__preview.camera.position.distanceTo(window.__preview.controls.target).toFixed(2),
  targetY: +window.__preview.controls.target.y.toFixed(2),
  fill: document.querySelector('#growth').style.getPropertyValue('--fill'),
}));
console.log('auto start        ', await read());
await page.locator('#growth').fill('55');
await page.waitForTimeout(600);
console.log('slider -> 55%     ', await read());
await page.screenshot({ path: 'shots/slider-55.png' });
await page.locator('#autoBtn').click();
await page.waitForTimeout(1400);
console.log('auto resumed      ', await read());
await page.locator('#autoBtn').click();
const paused = await read();
await page.waitForTimeout(700);
console.log('paused            ', paused, '=>', await read());
await page.locator('#growth').fill('0');
console.log('slider -> 0%      ', await read());
await page.locator('#growth').fill('100');
await page.waitForTimeout(600);
console.log('slider -> 100%    ', await read());
await page.screenshot({ path: 'shots/slider-100.png' });
console.log('errors', errors);
await browser.close();
