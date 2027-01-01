// Left side: strips of active sessions, past sessions, projects.
import { $, S, bus, el, btn, ago, base, store, num, WHY, AGENTS, agentTag, toast, limitText, api, vscode, menu, act, form, short } from './core.js';
import { keys } from './keys.js';
import { run, closeTerm, size, adopt } from './terms.js';
import { editProject, newSession } from './pages.js';
import { warnings, line } from './overlap.js';

const GROUPS = [['waiting', 'Waiting for you'], ['busy', 'Working'], ['idle', 'Open, idle']];
const open = new Set(store.get('open', [])), limits = {};
export const active = () => GROUPS.flatMap(([g]) => S.sessions.filter(s => s.group === g));
export const numbered = () => S.sessions.filter(s => s.group !== 'past'); // the number follows the start order, so it does not change while a session works
export const goSession = s => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key });
export const isOn = s => S.view && (S.view.type === 'term' ? S.view.id === s.term : S.view.type === 'grid' ? !!s.term && S.focus === s.term : S.view.key === s.key);
// what can be done with a conversation that is not open here
export const canResume = s => s.tool === 'claude' || S.tools.includes(s.tool);
export function openElsewhere(s) {
  if (s.tool === 'copilotchat') return s.cwd ? vscode(s.cwd) : toast('This conversation has no folder. Open it in VS Code, in the Copilot Chat history.');
  api('openApp', { cwd: s.cwd || undefined }).catch(e => toast(e.message));
}
export const elsewhere = s => s.tool === 'copilotchat' ? 'Open VS Code' : s.tool === 'antigravity' ? 'Open Antigravity' : '';
export const resume = s => !s.term && !s.external && elsewhere(s) ? openElsewhere(s) : s.term || s.external ? goSession(s) : run(s.background && s.agentId ? { mode: 'attach', id: s.agentId } : { mode: 'resume', id: s.sessionId });

export const canMove = s => s.external && s.tool === 'claude' && s.group === 'idle' && !!s.sessionId;
export async function move(s) {
  let c; try { c = await api('moveCheck', { id: s.sessionId }); } catch (e) { return toast(e.message); }
  if (!confirm('Move “' + s.title + '” here?\n\nClaude is closed in the old terminal and the same conversation opens here. Text you started there but did not send is lost.' + (c.left.length ? '\n\nWARNING, this was started from that session and will probably stop:\n' + c.left.map(x => '- ' + x).join('\n') : ''))) return;
  toast('Moving…'); try { const t = await api('move', { id: s.sessionId, ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); toast('The session is moved. You can close the old terminal window.'); } catch (e) { toast(e.message); bus.refresh(); }
}
export const canWait = s => s.external && s.tool === 'claude' && s.group !== 'past' && !!s.sessionId && (s.moving || s.group !== 'idle');
export const waitMove = s => s.moving ? act('moveLater', { id: s.sessionId, cancel: true }, 'Canceled. The session stays where it is.') : confirm('Move “' + s.title + '” here as soon as it finishes?\n\nDispatcher waits for the session and its subagents to finish, then closes it in the old terminal and opens it here. Text you start there but do not send is lost.') && act('moveLater', { id: s.sessionId, ...size() }, 'It will be moved when it finishes.');
// continue the same conversation in another agent; the original stays as it is
const INTO = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity' }, FIRM = { claude: 'Anthropic', codex: 'OpenAI', agy: 'Google' };
export const carryTo = s => s.sessionId && s.cwd && !s.background && s.group !== 'busy' && s.tool !== 'antigravity' ? Object.keys(INTO).filter(t => t !== s.tool && S.tools.includes(t)) : [];
export const carryName = t => 'Continue in ' + INTO[t];
export function carry(s, to) {
  const box = el('div', 'carry'); let o = null, no = 0; box.setAttribute('aria-live', 'polite');
  const load = async v => {
    const me = ++no; o = null; box.replaceChildren(el('p', 'mut', 'Preparing the preview…')); let r, e; try { r = await api('carryPreview', { id: s.sessionId, to, size: v }); } catch (x) { e = x; } if (me !== no) return;
    if (e) return box.replaceChildren(el('p', 'err', e.message)); o = r;
    const all = el('details', '', el('summary', '', 'See exactly what is sent'), el('div', 'carrytext', el('p', 'mut', 'Title: ' + r.title), r.msgs.flatMap(m => [el('h4', '', m.role === 'user' ? 'You' : AGENTS[s.tool] || s.tool), el('pre', '', m.text)])));
    box.replaceChildren(el('p', '', 'Messages: ' + num(r.messages) + ', about ' + num(r.tokens) + ' tokens.' + (r.left ? ' Older messages left out: ' + num(r.left) + '.' : ' The whole conversation is carried over.')),
      el('p', '', r.hidden ? 'Possible passwords and keys hidden: ' + num(r.hidden) + '. The check does not catch everything, so look at the text.' : 'No passwords or keys found. The check does not catch everything, so look at the text.'), all);
  };
  form(carryName(to), [{ type: 'node', node: el('p', 'mut', 'This conversation is sent to ' + FIRM[to] + '. The original stays unchanged, and a new session opens here in the same folder.') },
    { name: 'size', type: 'select', label: 'How much of the conversation', options: [['full', 'Everything that fits'], ['short', 'Only the last part']], value: 'full', change: load }, { type: 'node', node: box },
    { name: 'prompt', type: 'area', rows: 3, label: 'First message (optional)', placeholder: 'For example: continue where we stopped', help: to === 'agy' ? 'If you leave it empty, Antigravity reads the conversation and briefly says where you left off.' : 'If you leave it empty, the session opens and waits for your message.' }], carryName(to), async v => {
    if (!o) throw new Error('The preview is not ready yet.'); const p = o.prep; o = null;
    try { const t = await api('carry', { prep: p, prompt: v.prompt, ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); } catch (e) { load(v.size); throw e; }
  });
  load('full');
}
// finish the work in a separate worktree: commit, merge, remove
export const canFinish = s => !!s?.git?.tree && s.group !== 'busy' && s.group !== 'past';
export async function finish(cwd, path, after = () => {}) {
  let o; try { o = await api('finishLook', { cwd, path }); } catch (e) { return toast(e.message); }
  const list = (l, n = 8) => el('ul', 'small', l.slice(0, n).map(x => el('li', '', x)), l.length > n ? el('li', 'mut', 'more: ' + (l.length - n)) : null), node = n => ({ type: 'node', node: n }), some = o.files.length || o.commits.length;
  form('Finish ' + o.branch, [node(el('p', '', some ? 'Merges the branch ' + o.branch + ' into ' + o.into + ', in the folder ' + short(o.main) + '.' : 'There is nothing to merge: this branch has no changes that ' + o.into + ' does not have.')),
    o.commits.length && node(el('div', '', el('p', '', 'Commits: ' + o.commits.length), list(o.commits, 5))),
    o.files.length && node(el('div', '', el('p', '', 'Not committed yet, all of it goes into one commit: ' + o.files.length), list(o.files))),
    o.files.length && { name: 'message', label: 'Commit message', required: true },
    o.busy.length && node(el('p', 'err', 'A session is working in the main folder: ' + o.busy[0] + '. The merge changes files under it.')),
    { name: 'remove', type: 'check', label: 'Then remove the folder and the branch', value: !o.block, help: o.block ? 'Not possible now. ' + o.block : 'Files that git ignores there are deleted too.' + (o.sessions.length ? ' Its session is closed; you can still read the conversation, but not continue it.' : '') },
  ], some ? 'Merge' : 'Finish', async v => { const r = await api('finish', { cwd: o.main, path: o.path, seen: o.seen, message: v.message, remove: v.remove }); toast(r.text); await bus.refresh(); after(); });
}
export function sessionMenu(s, x, y) {
  const set = b => act('session', { id: s.sessionId, ...b }), p = S.projects.find(p => p.id === s.project);
  menu(x, y, [
    canMove(s) && ['Move here', () => move(s)],
    canWait(s) && [s.moving ? 'Cancel the move' : 'Move when done', () => waitMove(s)],
    !s.term && !s.external && [s.background ? 'Open terminal' : elsewhere(s) || 'Continue here', () => resume(s)],
    s.sessionId && s.tool === 'claude' && !s.background && ['Copy the conversation', () => run({ mode: 'fork', id: s.sessionId })],
    ...carryTo(s).map(t => [carryName(t), () => carry(s, t)]),
    s.sessionId && [s.pinned ? 'Unpin' : 'Pin to the top', () => set({ pinned: !s.pinned })],
    s.sessionId && ['Rename', () => form('Rename session', [{ name: 'name', label: 'Name', value: s.title, help: 'Changes only in Dispatcher. An empty field restores the original name.' }], 'Save', v => act('session', { id: s.sessionId, name: v.name }))],
    s.sessionId && s.group === 'past' && [s.archived ? 'Restore from archive' : 'Archive', () => set({ archived: !s.archived })],
    canFinish(s) && ['Finish the worktree', () => finish(s.git.root, s.git.root)],
    s.term && ['Close terminal', () => closeTerm(S.terms.get(s.term))],
    p?.tracks?.length && 'Track', ...(p?.tracks?.length ? [[(s.track ? '' : '✓ ') + 'No track', () => set({ track: null })], ...p.tracks.map(t => [(t.id === s.track ? '✓ ' : '') + t.name, () => set({ track: t.id })])] : []),
    s.sessionId && 'Project', ...(s.sessionId ? [[(s.project ? '' : '✓ ') + 'No project', () => set({ project: null })], ...S.projects.filter(p => !p.done || p.id === s.project).map(p => [(p.id === s.project ? '✓ ' : '') + p.name, () => set({ project: p.id })])] : []),
  ]);
}
const ctx = (b, s) => { b.dataset.key = s.key; b.title = s.title; b.onclick = () => goSession(s); b.oncontextmenu = e => { e.preventDefault(); sessionMenu(s, e.clientX, e.clientY); }; return b; };

export const bar = (done, total) => { const b = el('div', 'prog', el('span')); b.firstChild.style.width = (total ? done / total * 100 : 0) + '%'; b.setAttribute('role', 'progressbar'); b.setAttribute('aria-valuenow', done); b.setAttribute('aria-valuemax', total); b.setAttribute('aria-label', 'Done ' + done + ' of ' + total); return b; };
function workLine(w) {
  const rows = w.workflows.slice(0, 2).map(f => el('div', 'wl', el('span', 'cut grow', f.name), f.phases.length > 1 && el('span', 'num', 'phase ' + f.step + '/' + f.phases.length), el('span', 'num', f.done + '/' + f.agents.length)));
  const more = [w.workflows.length > 2 && 'more workflows: ' + (w.workflows.length - 2), w.agents.length && 'agents: ' + w.agents.length].filter(Boolean).join(', ');
  return el('div', 'small wls', rows, more && el('div', 'mut', more));
}
export function strip(s) {
  const n = numbered().indexOf(s) + 1, g = s.git, same = warnings(s, S.sessions, store), work = s.work?.workflows.length || s.work?.agents.length;
  return ctx(el('button', 'strip ' + s.group + (isOn(s) ? ' on' : ''), el('span', 'no', String(n)), el('span', 'in',
    el('span', 'line', el('span', 't cut grow', s.title), el('span', 'mut small', ago(s.updated))),
    s.group === 'waiting' ? el('div', 'why cut', WHY[s.waitingFor] || s.waitingFor || 'Waiting for you') : s.limit && s.group === 'idle' ? el('div', 'why cut', limitText(s.limit)) : same.length ? [el('div', 'why cut', line(same)), work ? workLine(s.work) : null] : work ? workLine(s.work) : s.last ? el('div', 'mut small cut', s.last.replace(/\*\*|`|^#+ /g, '')) : null,
    el('div', 'line small mut', el('span', 'cut grow', base(s.cwd) + (s.branch ? ' / ' + s.branch : '')), s.scheduled && el('span', '', 'scheduled'), agentTag(s) && el('span', 'cut', agentTag(s)), s.external && s.tool === 'claude' && el('span', '', s.moving ? 'moves when done' : 'other terminal'), s.background && el('span', '', 'background'),
      g?.add || g?.del ? el('span', 'num', el('span', 'plus', '+' + g.add), ' ', el('span', 'minus', '−' + g.del)) : null))), s);
}
export const row = s => ctx(el('button', 'row' + (isOn(s) ? ' on' : ''), el('span', 't cut', s.title), s.scheduled && el('span', 'mut small', 'scheduled'), agentTag(s) && el('span', 'mut small', agentTag(s)), el('span', 'mut small', ago(s.updated))), s);
export const asleep = p => p.snooze > Date.now() && !S.sessions.some(s => s.project === p.id && s.group === 'waiting'); // wakes up earlier when one of its sessions waits for you

function toggle(key, label, title) { const o = open.has(key), b = btn((o ? '▾ ' : '▸ ') + label, () => { o ? open.delete(key) : open.add(key); store.set('open', [...open]); sig = ''; renderSide(); }, 'name', title); b.setAttribute('aria-expanded', o); b.dataset.key = key; return [b, o]; }
let only = store.get('only', '');
const shown = s => !only || s.tool === only || (only === 'copilot' && s.tool === 'copilotchat') || (only === 'agy' && s.tool === 'antigravity');
function agentFilter() {
  const has = new Set(S.sessions.map(s => ({ copilotchat: 'copilot', antigravity: 'agy' })[s.tool] || s.tool)); if (has.size < 2) return null; if (only && !has.has(only)) only = '';
  const e = el('select', 'agents', [['', 'All agents'], ...['claude', 'codex', 'copilot', 'agy'].filter(t => has.has(t)).map(t => [t, t === 'agy' ? 'Antigravity' : AGENTS[t]])].map(([v, t]) => { const o = el('option', '', t); o.value = v; o.selected = v === only; return o; })); e.setAttribute('aria-label', 'Show agents'); e.dataset.key = '#only'; e.onchange = () => { only = e.value; store.set('only', only); sig = ''; renderSide(); }; return e;
}
let sig = '';
export function renderSide() {
  const waiting = S.sessions.filter(s => s.group === 'waiting').length, nx = $('#next');
  nx.hidden = !waiting; if (waiting) nx.replaceChildren(el('span', '', waiting === 1 ? 'One session is waiting for you' : 'Waiting for you: ' + waiting), el('kbd', '', keys('⌘J')));
  for (const b of document.querySelectorAll('[data-go]')) b.classList.toggle('on', S.view?.type === b.dataset.go);
  const jobs = S.sessions.reduce((n, s) => n + (s.work ? s.work.workflows.length + s.work.agents.length : 0), 0), jb = document.querySelector('[data-go=work]'), jt = 'Running' + (jobs ? ' (' + jobs + ')' : ''); if (jb.textContent !== jt) jb.textContent = jt;
  const n = JSON.stringify([S.rev, S.hid, S.view, S.focus, S.tab, limits, [...S.terms.values()].map(t => t.info), Math.floor(Date.now() / 60000)]); if (n === sig) return; sig = n;
  $('#tab-s').setAttribute('aria-selected', S.tab === 's'); $('#tab-p').setAttribute('aria-selected', S.tab === 'p');
  const list = $('#list'), y = list.scrollTop, foc = list.contains(document.activeElement) && document.activeElement.dataset.key, out = [];
  if (S.tab === 'p') {
    const card = p => { const st = GROUPS.map(([g]) => [g, S.sessions.filter(s => s.project === p.id && s.group === g).length]).filter(x => x[1]), left = p.todos.filter(t => !t.done).length, b = btn('', () => bus.go({ type: 'project', id: p.id }), 'pcard' + (S.view?.type === 'project' && S.view.id === p.id ? ' on' : ''));
      b.dataset.key = 'P' + p.id; b.append(el('div', 'line', el('span', 't cut grow', p.name), st.map(([g, n]) => el('span', 'st ' + g, n + (n === 1 ? { waiting: ' waiting', busy: ' working', idle: ' idle' } : { waiting: ' waiting', busy: ' working', idle: ' idle' })[g]))), el('div', 'line small mut', el('span', 'cut grow', p.folders.map(base).join(', ') || 'no folder'), p.progress?.total ? el('span', 'num', 'plan ' + p.progress.done + '/' + p.progress.total) : null, left ? el('span', '', 'tasks: ' + left) : null)); return b; };
    const wait = p => S.sessions.some(s => s.project === p.id && s.group === 'waiting') ? 0 : 1, on = S.projects.filter(p => !p.done && !asleep(p)).sort((a, b) => wait(a) - wait(b) || a.name.localeCompare(b.name));
    out.push(...on.map(card));
    for (const [k, label, l] of [['#z', 'Snoozed', S.projects.filter(p => !p.done && asleep(p))], ['#d', 'Finished', S.projects.filter(p => p.done)]]) if (l.length) { const [b, o] = toggle(k, label + ' (' + l.length + ')'); out.push(el('div', 'fold', b), ...(o ? l.map(card) : [])); }
    if (!S.projects.length) out.push(el('p', 'pempty', 'A project joins several folders, their sessions and tasks.'));
    out.push(el('div', 'pbar', btn('New project', () => editProject())));
  } else {
    const f = agentFilter(); if (f) out.push(f); const mine = S.sessions.filter(shown);
    for (const [g, name] of GROUPS) { const r = mine.filter(s => s.group === g); if (r.length) out.push(el('h3', '', name), ...r.map(strip)); }
    const other = [...S.terms.values()].filter(t => t.info.kind !== 'agent');
    if (other.length) out.push(el('h3', '', 'Terminals and commands'), ...other.map(t => { const b = btn('', () => bus.go({ type: 'term', id: t.info.id }), 'row' + (S.view?.id === t.info.id ? ' on' : '')); b.append(el('span', 't cut', t.info.title), el('span', 'mut small', base(t.info.cwd)), el('span', 'small ' + (t.info.exit === null ? 'plus' : t.info.exit ? 'minus' : 'mut'), t.info.exit === null ? 'running' : t.info.exit ? 'error' : 'done')); b.dataset.key = t.info.id; return b; }));
    const pins = mine.filter(s => s.pinned && s.group === 'past' && !s.archived); if (pins.length) out.push(el('h3', '', 'Pinned'), ...pins.map(row));
    const by = new Map(); for (const s of mine) if (s.group === 'past' && !s.archived && !s.pinned) by.has(s.cwd) ? by.get(s.cwd).push(s) : by.set(s.cwd, [s]);
    if (by.size) out.push(el('h3', '', 'Past, by folder'));
    for (const [cwd, r] of by) {
      const [b, o] = toggle(cwd, base(cwd) + ' (' + r.length + ')', cwd); out.push(el('div', 'fold', b, cwd && btn('+', () => newSession({ cwd }), '', 'New session in ' + base(cwd))));
      if (o) { const l = limits[cwd] || 10; out.push(...r.slice(0, l).map(row)); if (r.length > l) out.push(btn('Show more', () => { limits[cwd] = l + 50; renderSide(); }, 'bare mut')); }
    }
    const arch = mine.filter(s => s.archived); if (arch.length) { const [b, o] = toggle('#a', 'Archived (' + arch.length + ')'); out.push(el('div', 'fold', b), ...(o ? arch.slice(0, limits['#a'] || 200).map(row) : []), o && arch.length > (limits['#a'] || 200) ? btn('Show more', () => { limits['#a'] = (limits['#a'] || 200) + 200; renderSide(); }, 'bare mut') : ''); }
    if (!out.length) out.push(el('p', 'pempty', 'No sessions yet. Start the first one.'));
  }
  list.replaceChildren(...out); list.scrollTop = y; if (foc) [...list.querySelectorAll('[data-key]')].find(b => b.dataset.key === foc)?.focus({ preventScroll: true });
}
$('#list').ondblclick = e => { const k = e.target.closest('.row,.strip')?.dataset.key, s = k && S.sessions.find(s => s.key === k); if (s && !s.term) resume(s); };
