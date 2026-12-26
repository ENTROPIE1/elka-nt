import '@fontsource/nunito/400.css';
import '@fontsource/nunito/700.css';
import { ACTS, buildSteps } from '../show/steps.js';
import { channel, send, loadShow, loadStep, saveStep } from '../show/link.js';

const $ = (id) => document.getElementById(id);
const GUARD_MS = 700; // защита от двойного клика

let steps;
let index = 0;
let notes = {};
let lastGo = 0;
let lastSeen = 0;
const buttons = [];

function render() {
  const step = steps[index];
  $('current').textContent = step.label;
  $('counter').textContent = `Шаг ${index + 1} из ${steps.length}`;
  $('note').value = notes[step.id] || '';
  const next = steps[index + 1];
  $('next').disabled = !next;
  $('next').textContent = next ? `Дальше: ${next.label}` : 'Это последний шаг';
  buttons.forEach((b, i) => {
    b.className = i === index ? 'now' : i < index ? 'done' : '';
    b.textContent = steps[i].title;
  });
  buttons[index].scrollIntoView({ block: 'nearest' });
}

function go(i) {
  const t = performance.now();
  if (i < 0 || i >= steps.length || i === index || t - lastGo < GUARD_MS) return;
  lastGo = t;
  flushNote();
  index = i;
  saveStep(steps[i].id);
  send('go', { step: steps[i].id });
  render();
}

// Соседний следующий шаг включается сразу, прыжок через шаги — вторым кликом.
let armed = -1;
let armTimer;
function disarm() {
  clearTimeout(armTimer);
  if (armed >= 0) { armed = -1; render(); }
}
function pick(i) {
  if (i === index) return disarm();
  if (i === armed && performance.now() - lastGo < GUARD_MS) return;
  if (i === index + 1 || i === armed) {
    clearTimeout(armTimer);
    armed = -1;
    return go(i);
  }
  disarm();
  armed = i;
  lastGo = performance.now(); // двойной клик не считается подтверждением
  buttons[i].className = 'confirm';
  buttons[i].textContent = `Перейти сюда? ${steps[i].title}`;
  armTimer = setTimeout(disarm, 4000);
}

let noteTimer;
let dirty = null;
async function flushNote() {
  clearTimeout(noteTimer);
  if (!dirty) return;
  const body = dirty;
  dirty = null;
  try {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
    if (!r.ok) throw new Error();
    $('saved').textContent = 'Сохранено';
  } catch {
    if (!dirty) dirty = body;
    $('saved').textContent = 'Не сохранено, пробую ещё раз…';
    noteTimer = setTimeout(flushNote, 2000);
  }
}

function status() {
  const el = $('status');
  if (Date.now() - lastSeen > 3500) {
    el.className = '';
    el.textContent = 'Сцена не отвечает. Нажмите «Открыть сцену»';
  }
}

try {
  steps = buildSteps(await loadShow());
  notes = await (await fetch('/api/notes', { cache: 'no-store' })).json();
  index = loadStep(steps);
  steps.forEach((s, i) => {
    if (!i || steps[i - 1].act !== s.act) {
      const h = document.createElement('h2');
      h.textContent = `Акт ${s.act}. ${ACTS[s.act]}`;
      $('steps').append(h);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.onclick = () => pick(i);
    buttons.push(b);
    $('steps').append(b);
  });
  render();
  send('go', { step: steps[index].id });

  $('next').onclick = () => go(index + 1);
  $('open').onclick = () => window.open('/scene.html', 'elka-scene', 'popup,width=1280,height=720');
  $('note').oninput = () => {
    const id = steps[index].id;
    notes[id] = $('note').value;
    dirty = { id, text: notes[id] };
    $('saved').textContent = '';
    clearTimeout(noteTimer);
    noteTimer = setTimeout(flushNote, 400);
  };
  addEventListener('pagehide', flushNote);
  addEventListener('keydown', (e) => {
    if (e.target === $('note') || e.repeat) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(index + 1); }
  });
  $('pad').onpointermove = (e) => {
    const r = $('pad').getBoundingClientRect();
    send('look', { y: Math.max(-1, Math.min(1, 1 - (2 * (e.clientY - r.top)) / r.height)) });
  };
  channel.onmessage = ({ data }) => {
    if (data.type !== 'scene') return;
    lastSeen = Date.now();
    const el = $('status');
    const weak = /Intel/i.test(data.gpu);
    const synced = data.step === steps[index].id;
    el.className = data.hidden || weak || !synced ? 'warn' : 'ok';
    el.textContent = data.hidden ? 'Сцена свёрнута, разверните её окно'
      : !synced ? 'Сцена догоняет пульт…'
      : `Сцена на связи, ${data.fps} к/с${weak ? '. Работает на слабой видеокарте' : ''}`;
    if (!synced && performance.now() - lastGo > 1500) send('go', { step: steps[index].id });
  };
  setInterval(status, 1000);
} catch (e) {
  $('current').textContent = `Пульт не запустился: ${e.message}`;
  throw e;
}
