// Единый список шагов шоу: его читают и сцена, и пульт.
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const SPROUT = 0.035;

export const ACTS = ['Заставка', 'Перемотка', 'Зерно и росток', 'Рост из токенов', 'Зима', 'Мероприятия', 'Инструменты', 'Открытки', 'Финал'];

export function monthTotals(tokens) {
  return tokens.months.map((_, i) => tokens.people.reduce((sum, p) => sum + (Number(p.values[i]) || 0), 0));
}

/**
 * У каждого шага есть полное состояние сцены `state`, а не только изменение,
 * поэтому сцену можно восстановить на любом шаге без проигрывания предыдущих.
 */
export function buildSteps(data) {
  const steps = [];
  let state = { place: 'forest', month: 12, growth: 0, rewind: false, seed: false, zoom: false, caption: null, tablet: false, tokenMonth: -1,
    snow: 0, qr: false, box: null, focus: null, hung: [], garland: false, cards: false, lit: false };
  const add = (act, id, title, patch = {}) => {
    state = { ...state, ...patch };
    steps.push({ id, act, title, label: `Акт ${act}. ${title}`, state });
  };

  add(0, 'a0-walk', 'Прогулка по лесу');
  add(0, 'a0-reveal', 'Раскрыть поляну', { place: 'glade' });
  add(0, 'a0-whirl', 'Нейронка запускает вихрь', { place: 'past', month: 5, rewind: true });
  add(2, 'a2-seed', '8 мая — зерно', { seed: true, rewind: false, caption: '8 мая' });
  add(2, 'a2-sprout', '19 мая — росток', { growth: SPROUT, zoom: true, caption: '19 мая' });

  add(3, 'a3-tablet', 'Нейронка приносит планшет', { tablet: true, zoom: false, caption: null });
  const totals = monthTotals(data.tokens);
  const year = totals.reduce((a, b) => a + b, 0);
  let sum = 0;
  data.tokens.months.forEach((key, i) => {
    sum += totals[i];
    const month = Number(key.slice(5));
    const share = year > 0 ? sum / year : (i + 1) / totals.length;
    add(3, `a3-${key}`, MONTHS[month - 1], { month, tokenMonth: i, growth: SPROUT + (1 - SPROUT) * share });
  });
  add(3, 'a3-total', 'Итог');

  add(4, 'a4-winter', 'Зима и QR-код', { tablet: false, month: 12, snow: 1, qr: true });
  add(4, 'a4-card', 'Пример открытки', { focus: { kind: 'sample' } });
  add(4, 'a4-shake', 'Обтряхнуть ёлку', { focus: null, snow: 0.15 });

  add(5, 'a5-box', 'Нейронка приносит коробку', { box: 'events' });
  for (const e of data.events) {
    const item = `event:${e.id}`;
    add(5, `a5-${e.id}-out`, `${e.title}: достать`, { focus: { kind: 'event', id: e.id, info: false } });
    add(5, `a5-${e.id}-info`, `${e.title}: дата и скрины`, { focus: { kind: 'event', id: e.id, info: true } });
    add(5, `a5-${e.id}-hang`, `${e.title}: повесить`, { focus: null, hung: [...state.hung, item] });
  }
  add(5, 'a5-end', 'Нейронка роняет пустую коробку', { box: null });

  for (const t of data.tools) {
    add(6, `a6-${t.id}-out`, `${t.title}: достать, слово автору`, { box: 'tools', focus: { kind: 'tool', id: t.id } });
    add(6, `a6-${t.id}-hang`, `${t.title}: повесить`, { focus: null, hung: [...state.hung, `tool:${t.id}`] });
  }

  add(7, 'a7-garland', 'Гирлянда', { box: null, garland: true });
  add(7, 'a7-cards', 'Открываем открытки', { cards: true });
  add(8, 'a8-plans', 'Планы на будущий год', { cards: false });
  add(8, 'a8-light', 'Зажечь ёлку', { lit: true });

  const ids = new Set(steps.map((s) => s.id));
  if (ids.size !== steps.length) throw new Error('В data/show.json повторяются id');
  return steps;
}
