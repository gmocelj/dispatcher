// Shared: state, server calls, small helpers.
import { MAC, keys } from './keys.js';
export const $ = s => document.querySelector(s);
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
// the key arrives in the # part of the link (never sent in the URL) and is removed from the address at once
let token = location.hash.slice(1);
if (token) { store.set('key', token); history.replaceState(null, '', '/'); } else token = store.get('key', '');
export const TOKEN = token;
if (token) document.querySelector('link[rel=manifest]').href = '/manifest.webmanifest?k=' + token;
addEventListener('hashchange', () => { if (/^#[0-9a-f]{64}$/.test(location.hash)) location.reload(); }); // link with the key opened in a tab that is already here
export function askKey() {
  form('Connect this window', [{ name: 'k', label: 'Key', required: true, help: MAC ? 'In a terminal, in the Dispatcher folder, run: npm run key. The key is copied by itself, so paste it here.' : 'Paste the link that npm start printed in the terminal.' }], 'Connect', async v => { const k = /[0-9a-f]{64}/.exec(v.k)?.[0]; if (!k) throw new Error(MAC ? 'This is not a key. Run npm run key and paste what it copied.' : 'There is no key in this. Paste the whole link that npm start printed.'); store.set('key', k); location.reload(); });
}

export const S = { rev: '', sessions: [], tools: ['claude'], projects: [], reviews: [], limits: [], templates: [], schedules: [], settings: {}, home: '', restorable: 0, view: null, tab: store.get('tab', 's'), terms: new Map(), ui: { theme: 'auto', termTheme: 'dark', font: 13, ...store.get('ui', {}) } };
export const bus = { render() {}, refresh() {}, go() {} }; // filled in by main.js

export async function api(name, body = {}) {
  let r; try { r = await fetch('/api/' + name, { method: 'POST', headers: { 'x-token': TOKEN, 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('Dispatcher is not responding. Check that it is running.'); }
  const o = await r.json(); if (!r.ok) throw new Error(o.error || 'Error.'); return o;
}
export const act = (name, body, done) => api(name, body).then(async r => { await bus.refresh(); if (done) toast(done); return r; }, e => { toast(e.message); });
export function el(tag, cls, ...kids) {
  const e = document.createElement(tag); if (cls) e.className = cls;
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k); return e;
}
export function btn(text, on, cls = '', title = '') { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; if (title) { b.title = title = keys(title); if (text.length < 2) b.setAttribute('aria-label', title); } return b; }
export const base = p => (p || '').split('/').filter(Boolean).pop() || 'unknown folder';
export const short = p => p === S.home ? '~' : p?.startsWith(S.home + '/') ? '~' + p.slice(S.home.length) : p || '';
export function ago(t) { const s = (Date.now() - t) / 1000; return !t ? '' : s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : s < 2592000 ? Math.floor(s / 86400) + ' d' : new Date(t).toLocaleDateString('en-GB'); }
export const dur = ms => { const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60); return m < 1 ? s + ' s' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + m % 60 + ' min'; };
export const num = n => Math.round(n).toLocaleString('en-GB');
export const compact = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' bn' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : num(n);
export const AGENTS = { claude: 'Claude', codex: 'Codex', copilot: 'Copilot', copilotchat: 'Copilot Chat', agy: 'Antigravity CLI', antigravity: 'Antigravity' };
export const agentTag = s => s.tool === 'claude' ? '' : (AGENTS[s.tool] || s.tool) + (s.place ? ', ' + s.place : '');
export const until = t => { if (!t) return ''; const d = new Date(t), p = n => String(n).padStart(2, '0'), day = d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' '; return 'until ' + day + p(d.getHours()) + ':' + p(d.getMinutes()); };
export const limitText = l => 'Limit used up' + (l.until ? ' ' + until(l.until) : '');
export const WHY = { review: 'Review the change', 'permission prompt': 'Asks for permission', 'input needed': 'Waits for an answer', 'sandbox request': 'Asks for sandbox permission', 'worker request': 'Request from an agent', 'dialog open': 'A dialog is open', 'folder trust': 'Asks whether to trust the folder' };
export const web = u => window.open(u, '_blank', 'noopener,noreferrer');
export const vscode = (p, line) => { location.href = 'vscode://file' + p.split('/').map(encodeURIComponent).join('/') + (line ? ':' + line : ''); };
let toastT;
export function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, Math.max(3500, msg.length * 70)); }

export function menu(x, y, items) { // [name, action] or only a heading
  const m = $('#menu'); m.replaceChildren(...items.filter(Boolean).map(i => { if (typeof i === 'string') return el('div', 'mut', i); const b = btn(i[0], () => { m.hidden = true; i[1](); }); b.setAttribute('role', 'menuitem'); return b; }));
  m.hidden = false; m.style.left = Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px'; m.querySelector('button')?.focus();
}
export const menuAt = (b, items) => { const r = b.getBoundingClientRect(); menu(r.left, r.bottom + 4, items); };
addEventListener('click', e => { if (!e.target.closest?.('#menu') && !e.defaultPrevented) $('#menu').hidden = true; });
addEventListener('keydown', e => {
  const m = $('#menu'); if (m.hidden) return;
  if (e.key === 'Escape') { m.hidden = true; e.stopPropagation(); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const b = [...m.querySelectorAll('button')], i = b.indexOf(document.activeElement); b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); }
}, true);

// one dialog for all forms: fields are described, values arrive in submit
export function form(title, fields, submitText, submit) {
  const d = $('#dlg'), f = el('form'), err = el('p', 'err'), get = {}; err.setAttribute('role', 'alert'); f.append(el('h2', '', title));
  const make = (o, i) => {
    const id = 'f-' + o.name, w = el('div', 'fld');
    if (o.type === 'node') return o.node;
    if (o.type === 'row') { const r = el('div', 'three', o.fields.map(make)); return r; }
    if (o.type === 'days') { const set = new Set(o.value), r = el('div', 'days wrap', ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((n, d) => [d, n]).sort((a, b) => (a[0] + 6) % 7 - (b[0] + 6) % 7).map(([d, n]) => { const c = el('input'); c.type = 'checkbox'; c.checked = set.has(d); c.onchange = () => c.checked ? set.add(d) : set.delete(d); return el('label', '', c, n); })); get[o.name] = () => [...set]; w.append(el('label', '', o.label), r); return w; }
    const c = el(o.type === 'area' ? 'textarea' : o.type === 'select' ? 'select' : 'input'); c.id = id;
    if (o.type === 'check') { c.type = 'checkbox'; c.checked = !!o.value; get[o.name] = () => c.checked; const l = el('label', 'check', c, o.label); w.append(l); }
    else {
      if (o.type === 'select') for (const [v, t] of o.options) { const x = el('option', '', t); x.value = v; c.append(x); }
      if (o.type === 'area') { c.rows = o.rows || 4; c.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) f.requestSubmit(); }; }
      if (o.type === 'time') c.type = 'time'; if (o.placeholder) c.placeholder = o.placeholder; if (o.required) c.required = true; c.spellcheck = o.type === 'area' && !o.code;
      if (o.list) { const dl = el('datalist', '', o.list.map(v => { const x = el('option'); x.value = v; return x; })); dl.id = id + '-l'; c.setAttribute('list', dl.id); w.append(dl); }
      if (o.change) c.onchange = () => o.change(c.value);
      c.value = o.value ?? ''; get[o.name] = () => c.value; const l = el('label', '', o.label); l.htmlFor = id; w.prepend(l); w.append(c);
    }
    if (o.help) w.append(el('p', 'small mut', typeof o.help === 'string' ? keys(o.help) : o.help)); return w;
  };
  const go = el('button', 'solid', submitText); f.append(...fields.filter(Boolean).map(make), err, el('div', 'acts', btn('Cancel', () => d.close()), go));
  f.onsubmit = async e => { e.preventDefault(); go.disabled = true; err.textContent = ''; try { await submit(Object.fromEntries(Object.entries(get).map(([k, g]) => [k, g()]))); d.close(); } catch (x) { err.textContent = x.message; } go.disabled = false; };
  d.replaceChildren(f); d.showModal(); (f.querySelector('[data-first]') || f.querySelector('input,textarea,select'))?.focus();
}

// small Markdown view; everything goes through textContent, so HTML in the text never becomes part of the page
export function md(src) {
  const out = el('div', 'md'), L = src.replace(/\r/g, '').split('\n'); let i = 0;
  const inline = (s, into) => {
    const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>"')]+)/g; let at = 0, m;
    while ((m = re.exec(s))) {
      into.append(s.slice(at, m.index)); at = re.lastIndex;
      if (m[1]) into.append(el('code', '', m[1])); else if (m[2]) into.append(el('strong', '', m[2]));
      else { const a = el('a', '', m[3] || m[5]); a.href = m[4] || m[5]; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.color = 'inherit'; into.append(a); }
    }
    into.append(s.slice(at)); return into;
  };
  while (i < L.length) {
    let l = L[i], m;
    if ((m = /^\s*(```+|~~~+)/.exec(l))) { const b = []; i++; while (i < L.length && !L[i].trim().startsWith(m[1])) b.push(L[i++]); i++; out.append(el('pre', '', el('code', '', b.join('\n')))); continue; }
    if (!l.trim()) { i++; continue; }
    if ((m = /^(#{1,6})\s+(.*)/.exec(l))) { out.append(inline(m[2], el('h4', 'l' + m[1].length))); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.append(el('hr')); i++; continue; }
    if (/^\s*>/.test(l)) { const b = []; while (i < L.length && /^\s*>/.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/, '')); out.append(inline(b.join('\n'), el('blockquote'))); continue; }
    if (l.includes('|') && /^\s*\|?\s*:?-+/.test(L[i + 1] || '') && L[i + 1].includes('|')) { const t = el('table'), cells = s => s.trim().replace(/^\||\|$/g, '').split('|'); t.append(el('tr', '', cells(l).map(c => inline(c.trim(), el('th'))))); i += 2; while (i < L.length && L[i].includes('|')) t.append(el('tr', '', cells(L[i++]).map(c => inline(c.trim(), el('td'))))); out.append(t); continue; }
    if ((m = /^\s*([-*+]|\d+[.)])\s+/.exec(l))) { const list = el(/\d/.test(m[1]) ? 'ol' : 'ul'); if (list.tagName === 'OL') list.start = parseInt(m[1]); while (i < L.length && (m = /^(\s*)([-*+]|\d+[.)])\s+(.*)/.exec(L[i]))) { let s = m[3]; i++; while (i < L.length && /^\s{2,}\S/.test(L[i]) && !/^\s*([-*+]|\d+[.)])\s/.test(L[i])) s += '\n' + L[i++].trim(); const li = inline(s.replace(/^\[ \]/, '☐').replace(/^\[x\]/i, '☑'), el('li')); li.style.marginLeft = Math.min(4, Math.floor(m[1].length / 2)) * 18 + 'px'; list.append(li); } out.append(list); continue; }
    const p = [l]; i++; while (i < L.length && L[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>|[-*+]\s|\d+[.)]\s)/.test(L[i])) p.push(L[i++]);
    const e = inline(p.join('\n'), el('p')); e.style.whiteSpace = 'pre-wrap'; out.append(e);
  }
  return out;
}
