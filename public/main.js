import { menuAt, AGENTS, $, S, bus, api, act, el, btn, agentTag, base, short, store, TOKEN, askKey, menu, toast } from './core.js';
import { stream, refit, restyle, closeTerm, isGrid, reviewBar, gridTerms, isShortcut, sessionOf, termTitle, size, lightPage } from './terms.js';
import { canFinish, finish, carryTo, carryName, carry, renderSide, numbered, goSession, resume, elsewhere, canMove, move, canWait, waitMove, sessionMenu } from './side.js';
import { PAGES, pageHead, newSession, research, updateBar } from './pages.js';
import { palette } from './palette.js';
import { MAC, keys } from './keys.js';
import { renderLimits, warnLimits } from './limits.js';
import { togglePanel, syncPanel } from './panel.js';
import { fresh, line } from './overlap.js';

$('#find kbd').textContent = keys('⌘K');
const TITLES = { today: 'Today', guide: 'Guide', work: 'Running', schedule: 'Schedule', stats: 'Statistics', settings: 'Settings' };
let pageSig = '', pageNo = 0, headSig = '', prev = null, trail = null;
function status(msg) { msg ||= S.stale || ''; const e = $('#error'); e.replaceChildren(msg, ...(msg && msg === S.stale ? [' ', btn('Refresh', () => location.reload())] : [])); e.hidden = !msg; }

bus.go = v => { S.view = v; pageSig = ''; if (v?.type === 'term') S.focus = v.id; bus.render(); if (v?.type === 'term') setTimeout(() => { if (!$('dialog[open]')) S.terms.get(v.id)?.x.focus(); }, 30); };
bus.grid = () => { if (isGrid()) bus.go(trail || (S.focus && { type: 'term', id: S.focus }) || null); else if (gridTerms().length) { trail = S.view; bus.go({ type: 'grid' }); } else toast('No open terminals.'); };
bus.theme = () => restyle();
bus.render = force => { if (force) pageSig = ''; stage(); head(); renderSide(); renderLimits(); syncPanel(); };

function stage() {
  const st = $('#stage'); let v = S.view;
  if (v?.type === 'term' && !S.terms.has(v.id)) v = S.view = null;
  if (v?.type === 'session') { const s = S.sessions.find(s => s.key === v.key); if (s?.term && S.terms.has(s.term)) v = S.view = { type: 'term', id: s.term }; }
  if (v?.type === 'grid' && !gridTerms().length) v = S.view = null;
  const panes = v?.type === 'grid' ? gridTerms() : v?.type === 'term' ? [S.terms.get(v.id)] : null;
  if (panes) {
    pageSig = ''; pageNo++; st.className = v.type === 'grid' ? 'grid' : ''; st.style.setProperty('--cols', panes.length === 1 ? 1 : Math.min(3, Math.ceil(Math.sqrt(panes.length))));
    if (panes.length !== st.children.length || panes.some((t, i) => st.children[i] !== t.pane)) st.replaceChildren(...panes.map(t => t.pane));
    for (const t of panes) { t.name.textContent = termTitle(t); t.pane.className = 'pane ' + (t.info.exit !== null ? 'done' : sessionOf(t.info.id)?.group || ''); reviewBar(t); refit(t); } return;
  }
  st.className = ''; page(v || { type: 'welcome' });
}
async function page(v) {
  const s = v.type === 'session' && S.sessions.find(s => s.key === v.key), sig = JSON.stringify([v, v.type === 'session' ? [s?.updated, s?.group, s?.moving, s?.limit] : v.type === 'project' ? [S.rev, Math.floor(Date.now() / 60000)] : v.type === 'work' ? [S.rev, Math.floor(Date.now() / 15000)] : v.type === 'agent' ? Math.floor(Date.now() / 5000) : v.type === 'today' ? [Math.floor(Date.now() / 60000), S.sessions.filter(s => s.group !== 'past').map(s => s.key + s.group)] : v.type === 'schedule' ? S.schedules : v.type === 'settings' ? [S.settings, S.templates, S.update] : v.type === 'welcome' ? [!!S.sessions.length, !!S.projects.length, S.sessions.some(s => s.term), S.sessions.some(s => s.external)] : 0]);
  if (sig === pageSig) return; pageSig = sig; const me = ++pageNo; let box; const st = $('#stage'), old = st.firstElementChild?.classList.contains('page') ? st.firstElementChild : null, k = v.type + (v.id || v.key || '');
  if (v.type === 'stats' && old?.dataset.k !== k) st.replaceChildren(el('p', 'pempty', 'Calculating usage from the conversations. The first time can take a while.'));
  if (v.type === 'today' && old?.dataset.k !== k) st.replaceChildren(el('p', 'pempty', 'Reading the records of that day. The first time can take a while.'));
  try { box = await PAGES[v.type](v); } catch (e) { box = el('div', 'page', el('p', '', e.message)); } if (me !== pageNo) return; if (!box) { S.view = null; return bus.render(); }
  const same = old?.dataset.k === k, y = old?.scrollTop, end = box.dataset.end && (!same || old.scrollHeight - y - old.clientHeight < 60), drafts = same ? [...old.querySelectorAll('[data-keep]')].map(i => [i.dataset.keep, i.value, i === document.activeElement]) : []; box.dataset.k = k;
  st.replaceChildren(box); box.scrollTop = end ? box.scrollHeight : same ? y : 0; for (const [n, val, f] of drafts) { const i = box.querySelector('[data-keep="' + n + '"]'); if (i) { i.value = val; if (f) i.focus(); } }
}
function head() {
  const v = S.view, t = v?.type === 'term' && S.terms.get(v.id), s = t ? sessionOf(t.info.id) : v?.type === 'session' && S.sessions.find(s => s.key === v.key), panel = !$('#panel').hidden;
  const sig = JSON.stringify([v, t?.info, s, panel, gridTerms().length, S.projects]); if (sig === headSig) return; headSig = sig;
  const p = S.projects.find(p => p.id === (v?.type === 'project' ? v.id : s?.project)), title = v?.type === 'grid' ? 'All terminals (' + gridTerms().length + ')' : v?.type === 'project' ? p?.name : t ? termTitle(t) : s?.title || (v?.type === 'agent' ? v.label : v?.type === 'today' && v.id ? 'Earlier day' : TITLES[v?.type]) || '', h = $('#head');
  const sub = t || s ? el('div', 'line small mut', el('span', 'cut', short(s?.cwd || (t ? t.info.cwd : ''))), s?.branch && el('span', 'cut', s.branch), s && agentTag(s) && el('span', '', agentTag(s)), s?.from && btn('continued from ' + (AGENTS[s.from.tool] || s.from.tool), () => { const f = S.sessions.find(x => x.sessionId === s.from.id); f ? goSession(f) : toast('The original conversation no longer exists.'); }, 'link', 'Open the original conversation'), p && btn(p.name, () => bus.go({ type: 'project', id: p.id }), 'link')) : null;
  h.replaceChildren(el('div', 'grow', el('h1', 'cut', title), sub), ...(v ? pageHead(v) : []));
  if (s && !s.term && !s.external) h.append(btn(s.background ? 'Open terminal' : elsewhere(s) || 'Continue here', () => resume(s), 'solid'));
  if (s && canMove(s)) h.append(btn('Move here', () => move(s), 'solid', 'Closes it in the other terminal and opens it here'));
  if (s && canWait(s)) h.append(btn(s.moving ? 'Cancel the move' : 'Move when done', () => waitMove(s)));
  const into = s && !s.term ? carryTo(s) : [];
  if (into.length) { const m = btn(into.length > 1 ? 'Continue in…' : carryName(into[0]), e => { if (into.length < 2) return carry(s, into[0]); e.preventDefault(); menuAt(m, into.map(t => [carryName(t), () => carry(s, t)])); }, '', 'The same conversation in another agent; the original stays'); h.append(m); }
  if (canFinish(s)) h.append(btn('Finish', () => finish(s.git.root, s.git.root), '', 'Merge the branch of this worktree and remove its folder'));
  if (s) { const m = btn('More', e => { e.preventDefault(); const r = m.getBoundingClientRect(); sessionMenu(s, r.left, r.bottom + 4); }); h.append(m); }
  if (t && t.info.tool === 'claude' && t.info.exit === null) h.append(btn('Research', () => research(t.info.id), '', 'Send a question to a subagent (⌘I)'));
  if (t) h.append(btn('Close', () => closeTerm(t)));
  if (gridTerms().length > 1 || v?.type === 'grid') h.append(btn(v?.type === 'grid' ? 'One terminal' : 'All terminals', bus.grid, '', '⌘\\'));
  const b = btn('Panel', () => togglePanel(), '', 'Changes, files and commands (⌘E)'); b.setAttribute('aria-pressed', panel); if (panel) b.style.background = 'var(--up)'; h.append(b);
}

let busy = false, again = false, waiters = [];
bus.refresh = () => new Promise(ok => { waiters.push(ok); if (busy) { again = true; return; } load(); });
async function load() {
  busy = true; const w = waiters; waiters = [];
  try {
    const o = await api('overview', { rev: S.rev });
    if (o.sessions) {
      Object.assign(S, o); status(o.error || ''); $('#restore').hidden = !o.restorable; $('#restore span').textContent = 'Sessions left open from last time: ' + o.restorable + '.';
      const n = S.sessions.filter(s => s.group === 'waiting').length; document.title = (n ? '(' + n + ') ' : '') + 'Dispatcher'; try { n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.(); } catch {}
      if (prev && 'Notification' in window && Notification.permission === 'granted') for (const s of S.sessions) {
        const p = prev.get(s.key), done = p === 'busy' && s.group === 'idle', watching = document.hasFocus() && s.term && S.view?.id === s.term; if (watching) continue; // no notification for what you are already looking at
        if ((s.group === 'waiting' && p !== 'waiting') || done) { const x = new Notification(base(s.cwd) + (done ? s.limit ? ': stopped, the limit is used up' : ': done' : ': waiting for you'), { body: s.title, tag: s.key }); x.onclick = () => { window.focus(); goSession(s); x.close(); }; }
      }
      for (const n of S.notes || []) if (!told.has(n.id)) { told.add(n.id); if (!firstLoad) { toast(n.text); if ('Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) new Notification('Dispatcher', { body: n.text, tag: n.id }); } } firstLoad = false;
      updateBar(); sameFile(); jumpTo(o.jump);
      prev = new Map(S.sessions.map(s => [s.key, s.group]));
    }
    bus.render(); warnLimits();
  } catch (e) { if (!(e instanceof Error && /not responding/.test(e.message))) console.error(e); }
  busy = false; w.forEach(f => f()); if (again || waiters.length) { again = false; load(); }
}

function sameFile() { // one message for all new conflicts
  const w = fresh(S.sessions, store).map(p => ({ ...p, other: S.sessions.find(s => s.sessionId === p.id) })).filter(p => p.other); if (!w.length) return;
  const text = '“' + w[0].session.title.slice(0, 60) + '”: ' + line(w); toast(text);
  if ('Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) { const x = new Notification('Two sessions change the same file', { body: text, tag: w[0].key }); x.onclick = () => { window.focus(); goSession(w[0].session); x.close(); }; }
}
// a clicked notification leads to its session, once
function jumpTo(j) { if (!j || store.get('jump') === j.id) return; store.set('jump', j.id); const s = j.key && S.sessions.find(s => s.key === j.key); if (s) goSession(s); else if (j.many) toast('More than one session sent a notification. Choose it in the list; those that wait for you are at the top.'); }
const told = new Set(); let firstLoad = true;
let lastNext = null;
function nextWaiting() { const w = S.sessions.filter(s => s.group === 'waiting'); if (!w.length) return toast('No session is waiting for you right now.'); const i = w.findIndex(s => s.key === lastNext), s = w[(i + 1) % w.length]; lastNext = s.key; goSession(s); }
addEventListener('keydown', e => {
  if (!isShortcut(e) && !(!MAC && e.ctrlKey && !e.target.closest?.('.term') && ['k', 'j', 'b', 'e', 'i', '\\'].includes(e.key))) return; e.preventDefault(); const k = e.key.toLowerCase();
  if (k === 'k') return palette(); if ($('dialog[open]')) return;
  if (k === 'j') nextWaiting(); else if (k === '\\') bus.grid(); else if (k === 'e') togglePanel(); else if (k === 'i') { const t = S.terms.get(S.view?.type === 'term' ? S.view.id : S.focus); t && t.info.tool === 'claude' && t.info.exit === null ? research(t.info.id) : toast('Open a Claude session first.'); } else if (k === 'b') { document.body.classList.toggle('norail'); } else { const s = numbered()[+e.code.slice(5) - 1]; if (s) goSession(s); }
});
for (const g of document.querySelectorAll('.grip')) { // column width, with the mouse
  const v = g.dataset.for === 'rail' ? '--rw' : '--pw', set = x => document.documentElement.style.setProperty(v, x + 'px'), sv = store.get(v); if (sv) set(sv);
  g.onpointerdown = e => { g.setPointerCapture(e.pointerId); let w; g.onpointermove = m => { w = v === '--rw' ? Math.max(220, Math.min(480, m.clientX)) : Math.max(320, Math.min(innerWidth - 500, innerWidth - m.clientX)); set(w); }; g.onpointerup = () => { g.onpointermove = null; if (w) store.set(v, w); }; };
}
const tab = t => () => { S.tab = t; store.set('tab', t); renderSide(); };
$('#tab-s').onclick = tab('s'); $('#tab-p').onclick = tab('p'); $('#new').onclick = () => newSession(); $('#brand').onclick = () => bus.go(null); $('#find').onclick = palette; $('#next').onclick = nextWaiting;
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => bus.go({ type: b.dataset.go });
$('#r-yes').onclick = async () => { $('#r-yes').disabled = true; await act('restore', size()); $('#r-yes').disabled = false; }; $('#r-no').onclick = () => act('forget');
document.documentElement.dataset.theme = S.ui.theme === 'auto' ? (lightPage() ? 'light' : 'dark') : S.ui.theme;
const applyTheme = () => { document.documentElement.dataset.theme = lightPage() ? 'light' : 'dark'; restyle(); }; bus.theme = applyTheme; matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme); applyTheme();
if (!TOKEN) { status('This window is not connected to Dispatcher yet.'); askKey(); }
else { bus.refresh().then(() => { if (store.get('panel', false)) togglePanel(true); }); stream(status); setInterval(() => bus.refresh(), 2500); }
Object.assign(window, { dispatcher: { S, bus } }); // for tests and the console
