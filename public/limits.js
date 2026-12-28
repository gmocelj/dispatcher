// Subscription limits above the footer of the left column, and a warning before one runs out.
import { $, S, AGENTS, el, btn, ago, store, toast } from './core.js';

const LEVELS = [95, 80], STALE_NOTE = 'It may be higher now.';
const brief = n => n.replace(/ hours?$/, ' h').replace(/ days?$/, ' d').replace(/ minutes?$/, ' min');
const word = u => u >= 100 ? 'used up' : u >= 95 ? 'nearly out' : u >= 80 ? 'high' : '';
const when = t => { const d = new Date(t), h = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + h; };
const age = t => { const a = ago(t); return a === 'now' ? 'just now' : a + ' ago'; };
const long = w => (w.name === 'week' ? 'Week' : w.name) + ': ' + w.used + '% used, renews ' + when(w.resetsAt) + ', measured ' + age(w.at) + (w.stale ? '. ' + STALE_NOTE : '');
const name = a => AGENTS[a.agent] || a.agent;

let sig = '';
export function renderLimits() {
  const box = $('#limits'), l = S.limits || [], n = JSON.stringify([l, Math.floor(Date.now() / 60000)]); if (n === sig) return; sig = n;
  const foc = box.contains(document.activeElement) && document.activeElement.dataset.agent; box.hidden = !l.length;
  box.replaceChildren(...l.map(a => {
    const text = name(a) + '\n' + a.windows.map(long).join('\n'), old = a.windows.filter(w => w.stale).map(w => w.at), b = btn('', () => toast(text), 'lim', text);
    b.dataset.agent = a.agent; b.setAttribute('aria-label', text.replace(/\n/g, '. '));
    b.append(el('span', 'who', name(a)), ...a.windows.map(w => el('span', 'num' + (w.used >= 95 ? ' out' : w.used >= 80 ? ' high' : '') + (w.stale ? ' old' : ''), brief(w.name) + ' ' + w.used + '%' + (word(w.used) ? ' ' + word(w.used) : ''))), old.length ? el('span', 'mut', age(Math.min(...old))) : '');
    return b;
  }));
  if (foc) [...box.children].find(b => b.dataset.agent === foc)?.focus();
}

// What to say now, and what to remember so that it is said once per window. The time of the reset can differ by seconds between records.
export function due(list, told, now = Date.now()) {
  const keep = Object.fromEntries(Object.entries(told || {}).filter(([, t]) => t?.resetsAt > now)), say = [];
  for (const a of list || []) for (const w of a.windows) {
    const level = LEVELS.find(x => w.used >= x), k = a.agent + ' ' + w.name, t = keep[k]; if (!level) continue;
    if (t && Math.abs(t.resetsAt - w.resetsAt) < 30 * 60e3 && t.level >= level) continue;
    keep[k] = { resetsAt: w.resetsAt, level }; say.push({ ...w, agent: a.agent, level });
  }
  return { say, keep };
}
export function warnLimits() {
  if (!$('#toast').hidden) return; // another message is on the screen, this one waits for the next round
  const { say, keep } = due(S.limits, store.get('limitsTold', {})); if (!say.length) return; store.set('limitsTold', keep);
  const text = say.map(w => name(w) + ', ' + (w.name === 'week' ? 'weekly' : w.name.replace(/ (\w+?)s?$/, '-$1')) + ' limit' + ': ' + (w.used >= 100 ? 'used up' : w.used + '% used') + ', renews ' + when(w.resetsAt) + '.' + (w.stale && w.used < 100 ? ' Measured ' + age(w.at) + '. ' + STALE_NOTE : '')).join('\n');
  toast(text);
  if ('Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) new Notification('Dispatcher', { body: text, tag: 'limits' });
}
