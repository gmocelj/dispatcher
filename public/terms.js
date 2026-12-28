// Terminali u browseru: xterm, unos, linkovi, kopiranje, ponovno povezivanje.
import { S, bus, api, el, btn, toast, limitText, TOKEN, askKey, web, base } from './core.js';
import { openFile, openTab } from './panel.js';
import { carryTo, carryName, carry } from './side.js';

const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const DARK = { background: '#151e1d', foreground: '#e6ede9', cursor: '#e6ede9', selectionBackground: '#3d5a63' };
const LIGHT = { background: '#fbfcfb', foreground: '#1a2725', cursor: '#1a2725', selectionBackground: '#bcd6e4', black: '#1a2725', white: '#54655f', brightWhite: '#1a2725', yellow: '#8f5a00', brightYellow: '#7a4d00', green: '#2c6e45', brightGreen: '#2c6e45', cyan: '#1c6896', brightCyan: '#1c6896' };
export const lightPage = () => S.ui.theme === 'light' || (S.ui.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
const theme = () => S.ui.termTheme === 'page' && lightPage() ? LIGHT : DARK;
export function restyle() { document.documentElement.style.setProperty('--tbg', theme().background); for (const t of S.terms.values()) { t.x.options.theme = theme(); refit(t); } }
export const sessionOf = id => S.sessions.find(s => s.term === id);
// mreza: sve sesije i komande koje jos rade
export const gridTerms = () => [...S.terms.values()].filter(t => t.info.kind === 'agent' || t.info.exit === null);
export const isGrid = () => S.view?.type === 'grid';

// ---------- find in terminal ----------
export function findBar(t) {
  if (t.find) { t.find.querySelector('input').select(); return; }
  const q = el('input'), n = el('span', 'mut small num'), x = t.x; q.placeholder = 'Nađi u terminalu'; q.setAttribute('aria-label', 'Nađi u terminalu'); let hits = [], at = -1;
  const scan = () => { hits = []; at = -1; const v = q.value.toLowerCase(), b = x.buffer.active; if (v) for (let y = 0; y < b.length; y++) {
    if (b.getLine(y).isWrapped && y) continue; let str = '', z = y; const pos = []; // joins wrapped rows and maps characters to cells
    do { const l = b.getLine(z); for (let c = 0; c < x.cols; c++) { const cell = l.getCell(c); if (!cell?.getWidth()) continue; const ch = (cell.getChars() || ' ').toLowerCase(); for (let k = 0; k < ch.length; k++) pos.push([c, z]); str += ch; } z++; } while (b.getLine(z)?.isWrapped);
    for (let i = str.indexOf(v); i >= 0; i = str.indexOf(v, i + v.length)) { const [c, r] = pos[i], [c2, r2] = pos[i + v.length - 1]; hits.push([c, r, (r2 - r) * x.cols + c2 - c + 1]); } } };
  const go = d => { if (!hits.length) { x.clearSelection(); n.textContent = q.value ? 'nema' : ''; return; } at = at < 0 ? hits.length - 1 : (at + d + hits.length) % hits.length; const [c, r, len] = hits[at]; x.select(c, r, len); x.scrollToLine(Math.max(0, r - Math.floor(x.rows / 2))); n.textContent = (at + 1) + ' od ' + hits.length; };
  const close = () => { t.find.remove(); t.find = null; x.clearSelection(); x.scrollToBottom(); x.focus(); };
  q.oninput = () => { scan(); go(0); }; q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const k = at; scan(); at = Math.min(k, hits.length - 1); go(e.shiftKey ? 1 : -1); } else if (e.key === 'Escape') { e.preventDefault(); close(); } };
  t.find = el('div', 'find', q, n, btn('↑', () => go(-1), '', 'Prethodno'), btn('↓', () => go(1), '', 'Sledeće'), btn('×', close, '', 'Zatvori')); t.host.before(t.find); q.focus();
}
addEventListener('keydown', e => { // elsewhere the browser's own search is better, so it stays
  if (!(e.metaKey || (e.ctrlKey && !/Mac/.test(navigator.platform))) || e.shiftKey || e.key.toLowerCase() !== 'f') return;
  const p = document.activeElement?.closest('.pane'), t = p && [...S.terms.values()].find(t => t.pane === p); if (t) { e.preventDefault(); findBar(t); }
}, true);

export function isShortcut(e) {
  if (e.metaKey && !e.ctrlKey && ['k', 'j', 'b', 'e', 'i', '\\'].includes(e.key.toLowerCase())) return true;
  return e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code);
}
function makeTerm(info) {
  const x = new Terminal({ fontFamily: '"SF Mono", Menlo, Monaco, "DejaVu Sans Mono", monospace', fontSize: S.ui.font, scrollback: 10000, macOptionIsMeta: true, theme: theme(), linkHandler: { activate: (_, u) => { if (/^https?:\/\//i.test(u)) web(u); } } });
  const fit = new FitAddon.FitAddon(); x.loadAddon(fit);
  const name = el('span', 'cut grow'), host = el('div', 'term'), ended = el('div', 'ended'); ended.hidden = true;
  const t = { info, x, fit, name, host, ended, opened: false, buf: '', sending: false, replay: true };
  const cap = el('div', 'cap', name, btn('⤢', () => bus.go({ type: 'term', id: info.id }), '', 'Uvećaj'), btn('×', () => closeTerm(t), '', 'Zatvori')); cap.ondblclick = () => bus.go({ type: 'term', id: info.id });
  t.review = el('div', 'review'); t.review.hidden = true;
  t.pane = el('div', 'pane', cap, t.review, host, ended);
  // Shift+Enter = novi red, isto kao posle /terminal-setup u VS Code-u
  x.attachCustomKeyEventHandler(e => {
    if (e.key === 'Enter' && e.shiftKey && !e.isComposing) { if (e.type === 'keydown') { e.preventDefault(); type(t, '\x1b\r'); } return false; }
    return !isShortcut(e);
  });
  // odgovori emulatora na stare upite iz istorije ne smeju ponovo da odu u sesiju
  x.onData(d => { if (!t.replay) type(t, d); }); x.onBinary(d => { if (!t.replay) type(t, d); });
  // Agents copy text through OSC 52; a plain shell or a project command may not replace the clipboard.
  // Claude kopira tekst preko OSC 52; upis je dozvoljen, citanje klipborda nije
  x.parser.registerOscHandler(52, d => { const v = d.slice(d.indexOf(';') + 1); if (!t.replay && t.info.kind === 'agent' && v !== '?' && t.pane.contains(document.activeElement)) try { navigator.clipboard.writeText(new TextDecoder().decode(bytes(v))).catch(() => {}); } catch {} return true; });
  x.registerLinkProvider({ provideLinks: (y, cb) => cb(findLinks(t, y)) });
  x.onResize(({ rows, cols }) => { if (t.info.exit === null) api('resize', { id: info.id, rows, cols }).catch(() => {}); });
  host.addEventListener('focusin', () => { if (S.focus !== info.id) { S.focus = info.id; if (isGrid()) bus.render(); } });
  new ResizeObserver(() => refit(t)).observe(host);
  S.terms.set(info.id, t); return t;
}
// web linkovi i putanje fajlova, i kad su prelomljeni u vise redova
export function findLinks(t, y) {
  const x = t.x, b = x.buffer.active; let top = y - 1, end = y;
  while (top > 0 && b.getLine(top)?.isWrapped && y - top < 20) top--;
  while (b.getLine(end)?.isWrapped && end - y < 20) end++;
  let str = ''; const pos = [];
  for (let r = top; r < end; r++) { const l = b.getLine(r); for (let c = 0; l && c < x.cols; c++) { const cell = l.getCell(c); if (!cell || !cell.getWidth()) continue; const ch = cell.getChars() || ' '; for (let k = 0; k < ch.length; k++) pos.push([c + 1, r + 1]); str += ch; } }
  const out = [], put = (i, s, open) => { const a = pos[i], z = pos[i + s.length - 1]; if (a[1] <= y && z[1] >= y) out.push({ text: s, range: { start: { x: a[0], y: a[1] }, end: { x: z[0], y: z[1] } }, activate: e => { if (e.metaKey || e.ctrlKey) open(); } }); };
  const urls = [];
  for (const m of str.matchAll(/https?:\/\/[^\s"'<>`│┃|]+/g)) {
    let u = m[0].replace(/[.,;:!?]+$/, ''); while (/[)\]]$/.test(u) && u.split(u.at(-1)).length > u.split(u.at(-1) === ')' ? '(' : '[').length) u = u.slice(0, -1);
    urls.push([m.index, m.index + m[0].length]); put(m.index, u, () => web(u));
  }
  for (const m of str.matchAll(/(?:~\/|\.{0,2}\/)?(?:[\p{L}\p{N}_@.+-]+\/)*[\p{L}\p{N}_@+-][\p{L}\p{N}_@.+-]*\.[A-Za-z]\w{0,9}(?::(\d+))?/gu)) {
    if (urls.some(([a, z]) => m.index >= a && m.index < z) || (!m[0].includes('/') && !m[1])) continue;
    const p = m[0].replace(/:\d+$/, '');
    put(m.index, m[0], async () => { try { const r = await api('fileFind', { root: t.info.cwd, path: p }); r.path ? openFile(t.info.cwd, r.path, +m[1] || 0) : toast('Fajl nije pronađen u folderu sesije: ' + p); } catch (e) { toast(e.message); } });
  }
  return out.length ? out : undefined;
}
async function type(t, d) { // jedan po jedan zahtev, da slova ne stignu izmesanim redom
  t.buf += d; if (t.sending) return; t.sending = true;
  while (t.buf) { const d = t.buf; t.buf = ''; try { await api('input', { id: t.info.id, d }); } catch (e) { toast(e.message); } }
  t.sending = false;
}
export function reviewBar(t) { // Claude waits for a decision about a file edit
  const r = S.reviews.filter(r => r.term === t.info.id), s = !r.length && t.info.exit === null && sessionOf(t.info.id), lim = s && s.group !== 'busy' && s.limit, sig = lim ? 'limit' + lim.until + carryTo(s) : r.map(x => x.id).join(); if ((t.reviewSig || '') === sig) return; t.reviewSig = sig;
  t.review.hidden = !r.length && !lim; if (lim) return t.review.replaceChildren(el('span', 'grow cut', limitText(lim)), ...carryTo(s).map(x => btn(carryName(x), () => carry(sessionOf(t.info.id), x)))); if (!r.length) return;
  t.review.replaceChildren(el('span', 'grow cut', 'Claude čeka odobrenje za ' + base(r[0].file) + (r.length > 1 ? ' i još ' + (r.length - 1) : '')), el('span', 'num', '+' + r[0].add + ' −' + r[0].del), btn('Pogledaj izmenu', () => { if (S.view?.id !== t.info.id) bus.go({ type: 'term', id: t.info.id }); openTab('review'); }, 'solid'));
}
export function refit(t) {
  if (!t.host.isConnected || !t.host.clientWidth) return;
  if (!t.opened) { t.x.open(t.host); t.opened = true; }
  const f = isGrid() ? Math.max(9, S.ui.font - 2) : S.ui.font; if (t.x.options.fontSize !== f) t.x.options.fontSize = f; t.fit.fit();
}
export async function closeTerm(t) {
  const s = sessionOf(t.info.id);
  if (t.info.exit === null && !t.info.agentId && (s?.group === 'busy' || t.info.kind === 'cmd') && !confirm(s ? 'Sesija još radi. Zatvaranjem je prekidaš. Zatvoriti?' : 'Komanda još radi. Zatvaranjem je prekidaš. Zatvoriti?')) return;
  try { await api('close', { id: t.info.id }); } catch (e) { toast(e.message); }
}
export const size = () => { const m = document.querySelector('#stage').getBoundingClientRect(); return { rows: Math.max(10, Math.floor(m.height / 17)), cols: Math.max(40, Math.floor(m.width / 8)) }; };
export function adopt(info) { if (!S.terms.has(info.id)) makeTerm(info).replay = false; }
export async function start(body) { const o = await api('open', { ...size(), ...body }); adopt(o); bus.go({ type: 'term', id: o.id }); bus.refresh(); return o; }
export const run = body => start(body).catch(e => toast(e.message));

// posle ponovnog ucitavanja: kratka promena velicine natera Claude da iscrta ekran
function nudge(t) { if (t.info.exit !== null || !t.opened) return; const { rows, cols } = t.x, id = t.info.id; api('resize', { id, rows: rows - 1, cols }).then(() => new Promise(r => setTimeout(r, 80))).then(() => api('resize', { id, rows: t.x.rows, cols: t.x.cols })).catch(() => {}); }
function drop(id) { const t = S.terms.get(id); if (!t) return; S.terms.delete(id); t.x.dispose(); t.pane.remove(); if (S.view?.id === id) S.view = null; if (S.focus === id) S.focus = null; bus.render(); bus.refresh(); }

export async function stream(status) {
  for (;;) {
    try {
      const r = await fetch('/api/stream', { method: 'POST', headers: { 'x-token': TOKEN } });
      if (r.status === 401) { status('Ključ ovog prozora više ne važi.'); askKey(); return; }
      const rd = r.body.getReader(), dec = new TextDecoder(), got = new Set(); let buf = '', ready = false;
      for (const t of S.terms.values()) { t.x.reset(); t.replay = true; }
      status('');
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); const lines = buf.split('\n'); buf = lines.pop();
        for (const l of lines) {
          const m = JSON.parse(l), t = S.terms.get(m.id || m.term?.id);
          if (m.type === 'data') t?.x.write(bytes(m.d));
          else if (m.type === 'term') {
            const n = t || makeTerm(m.term); n.info = m.term; got.add(m.term.id); if (ready) n.replay = false;
            n.ended.hidden = m.term.exit === null; n.ended.textContent = m.term.kind === 'agent' ? 'Sesija je završena. Možeš da je nastaviš iz liste.' : m.term.exit === 0 ? 'Komanda je završena.' : 'Komanda je završena sa greškom (kod ' + m.term.exit + ').';
            bus.render(); bus.refresh();
          } else if (m.type === 'review') bus.refresh();
          else if (m.type === 'closed') drop(m.id);
          else if (m.type === 'ready') { ready = true; if (S.version && S.version !== m.version) { S.stale = 'Dispečer je ažuriran na verziju ' + m.version + '.'; status(S.stale); } S.version ||= m.version; for (const [id, t] of [...S.terms]) got.has(id) ? t.x.write('', () => { t.replay = false; nudge(t); }) : drop(id); }
        }
      }
    } catch (e) { if (!(e instanceof TypeError)) console.error(e); }
    status('Veza sa Dispečerom je prekinuta. Otvorene sesije rade i dalje. Čim se Dispečer podigne, stranica se sama povezuje.');
    await new Promise(r => setTimeout(r, 1500));
  }
}
export const termTitle = t => t.info.kind === 'agent' ? sessionOf(t.info.id)?.title || t.info.title : t.info.title + ' (' + base(t.info.cwd) + ')';
