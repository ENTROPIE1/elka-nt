// Запускает сервер и отдельный Chrome с настройками для показа.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './index.mjs';

const port = 5180;
const base = `http://127.0.0.1:${port}`;
const chrome = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
  .filter(Boolean).map((d) => path.join(d, 'Google/Chrome/Application/chrome.exe')).find(existsSync);

function openWindows() {
  if (!chrome) return console.log(`Chrome не найден. Откройте вручную: ${base}/pult.html`);
  const flags = [
    `--user-data-dir=${path.join(os.homedir(), '.elka-chrome')}`, '--no-first-run', '--no-default-browser-check',
    '--force_high_performance_gpu', // видеокарта NVIDIA
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', // сцена не замирает под другим окном
    '--autoplay-policy=no-user-gesture-required', // звук без клика по сцене
  ];
  for (const page of ['scene', 'pult']) spawn(chrome, [...flags, '--new-window', `${base}/${page}.html`], { detached: true, stdio: 'ignore' }).unref();
}

const app = await createApp();
app.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log('Сервер уже запущен, открываю окна.');
  openWindows();
});
app.listen(port, '127.0.0.1', () => {
  console.log(`Ёлка работает: ${base}\nНе закрывайте это окно до конца показа.`);
  openWindows();
});
