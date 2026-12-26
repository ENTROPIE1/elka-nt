import http from 'node:http';
import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.glb': 'model/gltf-binary' };

async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 100_000) throw new Error('Слишком большой запрос');
    parts.push(c);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

// Раздаются только собранные файлы: папка data (и ключи) наружу не видна.
export async function createApp({ dataDir = path.join(ROOT, 'data'), webDir = path.join(ROOT, 'build-show') } = {}) {
  const notesFile = path.join(dataDir, 'notes.json');
  let notes = {};
  try {
    notes = JSON.parse(await readFile(notesFile, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`Не читается ${notesFile}: ${e.message}`);
  }
  let writing = Promise.resolve();
  const saveNotes = () => {
    writing = writing.catch(() => {}).then(async () => {
      await writeFile(`${notesFile}.tmp`, JSON.stringify(notes, null, 2));
      await rename(`${notesFile}.tmp`, notesFile);
    });
    return writing;
  };

  return http.createServer(async (req, res) => {
    const json = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/show') return json(200, JSON.parse(await readFile(path.join(dataDir, 'show.json'), 'utf8')));
      if (url.pathname === '/api/notes' && req.method === 'GET') return json(200, notes);
      if (url.pathname === '/api/notes' && req.method === 'POST') {
        if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'Нужен JSON' });
        const { id, text } = await readBody(req);
        if (typeof id !== 'string' || typeof text !== 'string') return json(400, { error: 'Нужны id и text' });
        notes = { ...notes, [id]: text };
        await saveNotes();
        return json(200, { ok: true });
      }
      if (url.pathname === '/') {
        res.writeHead(302, { location: '/pult.html' });
        return res.end();
      }
      const file = path.resolve(webDir, `.${decodeURIComponent(url.pathname)}`);
      if (!file.startsWith(webDir + path.sep)) return json(403, { error: 'Нет доступа' });
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      return res.end(body);
    } catch (e) {
      const missing = e.code === 'ENOENT' || e.code === 'EISDIR';
      if (!missing) console.error(e);
      return json(missing ? 404 : 500, { error: missing ? 'Не найдено' : e.message });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 5180;
  const app = await createApp();
  app.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Порт ${port} занят: возможно, ёлка уже запущена.` : e);
    process.exit(1);
  });
  app.listen(port, '127.0.0.1', () => console.log(`Пульт: http://127.0.0.1:${port}/pult.html\nСцена: http://127.0.0.1:${port}/scene.html`));
}
