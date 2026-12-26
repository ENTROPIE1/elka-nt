// Снимки сцены на нужных шагах: node scripts/scene-shot.mjs <папка> <шаг> [<шаг> ...]
import { chromium } from 'playwright-core';
import { createApp } from '../server/index.mjs';

const [out, ...ids] = process.argv.slice(2);
const app = await createApp();
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--force_high_performance_gpu', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (e) => console.log('ОШИБКА', e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 600)));
  await page.goto(`${base}/pult.html`);
  for (const id of ids) {
    await page.evaluate((s) => localStorage.setItem('elka.step', s), id);
    await page.goto(`${base}/scene.html`);
    await page.waitForFunction(() => window.__scene?.step);
    const info = await page.evaluate(async () => {
      await window.__scene.ready;
      document.querySelector('#stub').style.display = 'none';
      await new Promise((r) => setTimeout(r, 2000));
      const n = await new Promise((done) => { let k = 0; const t0 = performance.now(); const f = (t) => { k += 1; t - t0 > 2000 ? done(k / 2) : requestAnimationFrame(f); }; requestAnimationFrame(f); });
      const gl = window.__scene.renderer.getContext();
      const x = gl.getExtension('WEBGL_debug_renderer_info');
      return `${Math.round(n)} к/с, ${gl.getParameter(x.UNMASKED_RENDERER_WEBGL)}`;
    });
    await page.screenshot({ path: `${out}/${id}.png` });
    console.log(id, info);
  }
} finally {
  await browser.close();
  app.closeAllConnections();
  app.close();
}
