// Связь двух окон. Пульт хранит текущий шаг, сцена при загрузке читает его сама.
const KEY = 'elka.step';
export const channel = new BroadcastChannel('elka-show');
export const send = (type, payload = {}) => channel.postMessage({ type, ...payload });
export const loadStep = (steps) => Math.max(0, steps.findIndex((s) => s.id === localStorage.getItem(KEY)));
export const saveStep = (id) => localStorage.setItem(KEY, id);
export async function loadShow() {
  const r = await fetch('/api/show', { cache: 'no-store' });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error);
  return body;
}
