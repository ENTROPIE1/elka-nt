// Проверка приёмки блока 1 в настоящем Chrome, на временной копии данных.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.mjs';

const out = process.argv[2] || os.tmpdir();
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'elka-'));
await copyFile('data/show.json', path.join(dataDir, 'show.json'));
const app = await createApp({ dataDir });
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--force_high_performance_gpu', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); });
  const pult = await ctx.newPage();
  await pult.goto(`${base}/pult.html`);
  const [scene] = await Promise.all([ctx.waitForEvent('page'), pult.click('#open')]);
  const at = (n) => scene.waitForFunction((k) => window.__scene?.index === k, n);
  await at(0);
  const total = await pult.locator('#steps button').count();

  await pult.dblclick('#next');
  await at(1);
  await pult.waitForTimeout(900);
  assert.equal(await scene.evaluate(() => window.__scene.index), 1, 'двойной клик = один шаг');

  await pult.fill('#note', 'Моя реплика');
  await pult.waitForFunction(() => document.querySelector('#saved').textContent === 'Сохранено');

  await pult.locator('#steps button').nth(8).dblclick();
  await pult.waitForTimeout(300);
  assert.equal(await scene.evaluate(() => window.__scene.index), 1, 'случайный прыжок не срабатывает');
  await pult.waitForTimeout(800);
  await pult.locator('#steps button').nth(8).click();
  await at(8);

  await Promise.all([scene.reload(), pult.reload()]);
  await at(8);
  assert.equal(await pult.locator('#steps button.now').count(), 1);

  for (let i = 9; i < total; i++) {
    await pult.waitForTimeout(720);
    await pult.click('#next');
    await at(i);
  }
  assert.ok(await pult.isDisabled('#next'));
  await pult.waitForTimeout(3500);
  console.log('Статус:', await pult.textContent('#status'));
  await scene.screenshot({ path: path.join(out, 'scene.png') });
  await pult.locator('#steps button').nth(1).click();
  await pult.waitForTimeout(800);
  await pult.locator('#steps button').nth(1).click();
  await at(1);
  assert.equal(await pult.inputValue('#note'), 'Моя реплика');
  await pult.waitForTimeout(1300);
  await pult.screenshot({ path: path.join(out, 'pult.png') });
  assert.deepEqual(errors, []);
  console.log(`OK: пройдено ${total} шагов, ошибок нет`);
} finally {
  await browser.close();
  app.closeAllConnections();
  app.close();
}
