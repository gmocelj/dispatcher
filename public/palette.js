// ⌘K: one search for actions, sessions, projects and the text of conversations.
import { $, S, bus, api, el, ago, agentTag, base } from './core.js';
import { goSession, active } from './side.js';
import { newSession, editProject, editSchedule } from './pages.js';
import { GUIDE } from './guide.js';
import { openTab, togglePanel } from './panel.js';

const d = $('#pal'), q = $('#palq'), list = $('#palr'); let items = [], at = 0, no = 0, timer; const who = String(Math.random());
const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); // "kosarica" finds "košarica"
const ACTIONS = [['New session', () => newSession()], ['New project', () => editProject()], ['Schedule a task', () => editSchedule()], ['All terminals', () => bus.grid()], ['Changes', () => openTab('changes')], ['Files', () => openTab('files')], ['Commit history', () => openTab('log')], ['Worktrees', () => openTab('trees')], ['Project commands', () => openTab('cmds')], ['Show or hide the panel', () => togglePanel()], ['Today: what was done and what needs you', () => bus.go({ type: 'today' })], ['Running workflows and subagents', () => bus.go({ type: 'work' })], ['Schedule', () => bus.go({ type: 'schedule' })], ['Statistics', () => bus.go({ type: 'stats' })], ['Guide', () => bus.go({ type: 'guide' })], ['Settings', () => bus.go({ type: 'settings' })]];
function draw(found = null) {
  const v = fold(q.value.trim()), has = s => v.split(/\s+/).every(w => fold(s).includes(w)); items = []; const out = [];
  const group = (t, l) => { if (!l.length) return; out.push(el('h3', '', t)); for (const [name, side, go, snip] of l) { const i = items.length, o = el('div', 'opt', el('span', 'grow', el('span', '', name), snip && el('span', 'snip', snip)), el('span', 'mut small', side)); o.id = 'opt-' + i; o.setAttribute('role', 'option'); o.onclick = () => pick(i); o.onmousemove = () => { if (at !== i) { at = i; mark(); } }; items.push(go); out.push(o); } };
  const S1 = active().filter(s => has([s.title, s.cwd, s.branch].join(' '))), past = v ? S.sessions.filter(s => s.group === 'past' && has([s.title, s.cwd, agentTag(s)].join(' '))) : S.sessions.filter(s => s.group === 'past').slice(0, 5), m = s => [s.title, [agentTag(s), s.cwd && base(s.cwd), ago(s.updated)].filter(Boolean).join(', '), () => goSession(s)];
  group('Active sessions', S1.map(m)); group('Projects', S.projects.filter(p => v && has(p.name)).map(p => [p.name, '', () => bus.go({ type: 'project', id: p.id })])); group('Actions', ACTIONS.filter(a => has(a[0])).slice(0, v ? 14 : 6).map(([n, f]) => [n, '', f])); group(v ? 'Past sessions' : 'Recent sessions', past.slice(0, 20).map(m));
  if (v) group('Guide', GUIDE.filter(g => has(g.title + ' ' + g.keys)).slice(0, 4).map(g => [g.title, '', () => bus.go({ type: 'guide', id: g.id })]));
  if (found) group('In conversations', found.map(f => [f, S.sessions.find(s => s.sessionId === f.sessionId)]).filter(x => x[1]).slice(0, 50).map(([f, s]) => [...m(s), f.snippet])); else if (v.length > 1) out.push(el('p', 'pempty', 'Searching conversations…'));
  if (!items.length && (found || v.length < 2)) out.push(el('p', 'pempty', 'No results.')); list.replaceChildren(...out); at = Math.min(at, Math.max(0, items.length - 1)); mark();
}
function mark() { for (const o of list.querySelectorAll('.opt')) { const on = o.id === 'opt-' + at; o.setAttribute('aria-selected', on); if (on) { o.scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', o.id); } } }
const pick = i => { const f = items[i]; if (f) { d.close(); f(); } };
q.oninput = () => { at = 0; const n = ++no, v = q.value.trim(); clearTimeout(timer); draw(); if (v.length > 1) timer = setTimeout(async () => { const { results } = await api('search', { q: v, who }).catch(() => ({ results: [] })); if (n === no && d.open) draw(results); }, 250); };
q.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % (items.length || 1); mark(); } if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); pick(at); } };
d.onclick = e => { if (e.target === d) d.close(); };
export function palette() { if (d.open) return d.close(); q.value = ''; at = 0; no++; draw(); d.showModal(); q.focus(); }
