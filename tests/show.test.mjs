import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSteps } from '../src/show/steps.js';
import { createApp } from '../server/index.mjs';

const data = JSON.parse(await readFile(new URL('../data/show.json', import.meta.url), 'utf8'));

test('рост начинается с ростка, не убывает и доходит ровно до 100%', () => {
  const g = buildSteps(data).map((s) => s.state.growth);
  g.reduce((a, b) => (assert.ok(b >= a), b));
  assert.ok(Math.abs(g.at(-1) - 1) < 1e-9);
});

test('в конце висят все мероприятия и инструменты', () => {
  assert.equal(buildSteps(data).at(-1).state.hung.length, data.events.length + data.tools.length);
});

test('сервер сохраняет реплики после перезапуска и не отдаёт ключи', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'elka-'));
  const web = path.join(dir, 'web');
  await mkdir(web);
  await writeFile(path.join(dir, 'keys.env'), 'SECRET');
  const run = async (fn) => {
    const app = await createApp({ dataDir: dir, webDir: web });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    try { return await fn(`http://127.0.0.1:${app.address().port}`); } finally { app.closeAllConnections(); app.close(); }
  };
  await run(async (u) => {
    const r = await fetch(`${u}/api/notes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'a', text: 'Привет' }) });
    assert.equal(r.status, 200);
    assert.notEqual((await fetch(`${u}/..%2fkeys.env`)).status, 200);
  });
  assert.deepEqual(await run(async (u) => (await fetch(`${u}/api/notes`)).json()), { a: 'Привет' });
});
