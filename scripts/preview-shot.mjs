import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:5173/';
const out = process.argv[3] || 'shots/preview.png';
const width = Number(process.argv[4] || 1440);
const height = Number(process.argv[5] || 900);
const waitMs = Number(process.argv[6] || 1200);

fs.mkdirSync(path.dirname(out), { recursive: true });

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const page = await context.newPage();
const logs = [];
page.on('console', (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
page.on('pageerror', (err) => logs.push(`[pageerror] ${err.stack || err.message}`));
const response = await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => (window.__frameCount || 0) > 8, null, { timeout: 30000 });
await page.waitForTimeout(waitMs);
await page.screenshot({ path: out, fullPage: false });
const info = await page.evaluate(() => {
  const c = document.querySelector('#scene');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return {
    frames: window.__frameCount,
    size: [c.width, c.height],
    gl: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a',
    hasPreview: Boolean(window.__preview),
    tree: window.__preview ? {
      needles: window.__preview.tree.sprigs?.length,
      branches: window.__preview.tree.branches?.length,
      ornaments: window.__preview.tree.ornaments?.length,
      p: window.__preview.tree.p,
      hfrac: window.__preview.tree.hfrac,
      box: window.__preview.tree.wood?.geometry?.boundingSphere ? window.__preview.tree.wood.geometry.boundingSphere.radius : null,
    } : null,
  };
});
console.log('STATUS', response?.status(), 'URL', url, 'OUT', out);
console.log('INFO', JSON.stringify(info));
if (logs.length) console.log('LOGS\n' + logs.join('\n'));
await browser.close();
