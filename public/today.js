// One day at a glance: grouped by project, what needs you first. Everything comes ready from the server (lib/today.mjs).
import { S, bus, api, el, btn, base, short, num, compact, AGENTS, toast } from './core.js';
import { goSession } from './side.js';
import { help } from './pages.js';

const open = new Set(), CLASS = { working: 'busy', finished: 'idle' }, few = (n, one, many = one + 's') => num(n) + ' ' + (n === 1 ? one : many);
const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
let focus = '';
const go = (o, day, name) => { focus = name; bus.go(day === o.today ? { type: 'today' } : { type: 'today', id: day }); };
function more(id, label, kids) { // stays open when the page is refreshed
  const d = el('details', 'small', el('summary', '', label), kids); d.open = open.has(id); d.ontoggle = () => { d.open ? open.add(id) : open.delete(id); }; return d;
}
function sessionItem(o, s) {
  const b = btn(s.title, () => { const x = S.sessions.find(x => x.key === s.key); x ? goSession(x) : toast('This session no longer exists.'); }, 'link'); b.dataset.keep = 's' + s.key;
  const time = !s.to ? 'nothing recorded on this day' : !s.from ? 'last note at ' + clock(s.to) : clock(s.from) === clock(s.to) ? clock(s.to) : clock(s.from) + ' to ' + clock(s.to);
  const facts = [(AGENTS[s.tool] || s.tool) + (s.place ? ', ' + s.place : ''), time, s.requests !== null && few(s.requests, 'request'), s.tokens !== null && compact(s.tokens) + ' output tokens'].filter(Boolean);
  return el('li', '', el('h3', '', b), el('div', 'st ' + (s.needs ? 'waiting' : CLASS[s.status] || 'mut'), (s.needs ? 'Needs you. ' : '') + s.words), el('div', 'small mut num', facts.join(' · ')), s.last && el('p', '', s.last),
    s.files.length ? more(o.day + s.key, few(s.files.length, 'file') + ' changed', el('ul', 'names', s.files.slice(0, 200).map(f => el('li', '', short(f))), s.files.length > 200 && el('li', 'mut', 'and ' + num(s.files.length - 200) + ' more'))) : null);
}
function repoItem(o, r) {
  const line = c => el('li', '', el('span', 'num mut', clock(c.at) + ' '), c.subject, c.author && el('span', 'mut', ' (' + c.author + ')')), list = l => el('ul', 'names', l.map(line)), n = r.commits.length;
  return el('div', 'repo', el('h3', '', 'Git: ' + r.name), el('div', 'small mut', [n ? few(n, 'commit') + ' on this day' : 'No commits on this day', r.changes === null ? '' : r.changes ? few(r.changes, 'file') + ' not committed now' : 'everything is committed now'].filter(Boolean).join(' · ')),
    n > 0 && n <= 5 && list(r.commits), n > 5 && more(o.day + r.root, 'Show the commits', list(r.commits)));
}
export async function todayPage(v) {
  const o = await api('today', { day: v.id }), box = el('div', 'page today'), nav = (text, day, name) => { const b = btn(text, () => go(o, day, name)); b.disabled = !day; b.dataset.keep = name; return b; }, yes = o.day === o.today;
  const copy = btn('Copy as text', () => navigator.clipboard.writeText(o.text).then(() => toast('Copied as Markdown.'), () => toast('Copying failed.')), 'solid', 'A short Markdown summary, for example for a stand-up note'); copy.dataset.keep = 'copy';
  const title = el('h2', '', (yes ? 'Today, ' : '') + o.title); title.tabIndex = -1;
  box.append(title, el('p', 'sum', o.summary), el('div', 'line wrap', nav('‹ Previous day', o.prev, 'prev'), nav('Next day ›', o.next, 'next'), !yes && nav('Back to today', o.today, 'now'), copy, help('today')));
  if (o.error) box.append(el('p', 'note', 'It is not known which Claude sessions are open now. ' + o.error));
  for (const g of o.groups) {
    const h = el('h2', '', g.project ? btn(g.name, () => bus.go({ type: 'project', id: g.project }), 'link', 'Open the project') : g.folder ? base(g.folder) : g.name, !g.project && g.folder && el('span', 'mut small', '  ' + short(g.folder)));
    box.append(el('section', '', h, g.sessions.length > 0 && el('ul', 'day', g.sessions.map(s => sessionItem(o, s))), g.repos.map(r => repoItem(o, r))));
  }
  if (!o.groups.length) box.append(el('p', 'mut', yes ? 'Nothing is recorded today yet.' : 'Nothing is recorded on this day.'));
  if (focus) { const f = focus; focus = ''; setTimeout(() => { const b = [...box.querySelectorAll('[data-keep]')].find(b => b.dataset.keep === f && !b.disabled); (b || title).focus(); }, 0); }
  return box;
}
