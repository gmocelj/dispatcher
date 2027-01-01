// Pages in the middle: project, conversation, schedule, statistics, settings.
import { limitText, $, S, bus, api, act, el, btn, dur, AGENTS, agentTag, ago, base, short, num, compact, form, md, menuAt, store, toast, vscode } from './core.js';
import { run, start, restyle, size, adopt } from './terms.js';
import { GUIDE } from './guide.js';
import { MAC, keys } from './keys.js';
import { bar, strip, row, active, resume } from './side.js';
import { openFile } from './panel.js';
import { todayPage } from './today.js';

export const MODELS = [['', 'Default'], ['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const MODES = [['', 'Default'], ['manual', 'Asks for every action'], ['acceptEdits', 'Accepts file edits by itself'], ['plan', 'Makes a plan first'], ['auto', 'Automatic'], ['bypassPermissions', 'No questions at all (risky)']];
const EFFORT = [['', 'Default'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Very high'], ['max', 'Maximum']];
// like: a scheduled task follows Settings unless something else is chosen; elsewhere the form starts with the values from Settings
const launchFields = (v = {}, like = false) => { const o = l => like ? [['', 'As in Settings'], ['default', 'Default'], ...l.slice(1)] : l; return { type: 'row', fields: [{ name: 'model', type: 'select', label: 'Model', options: o(MODELS), value: v.model }, { name: 'mode', type: 'select', label: 'Permissions', options: o(MODES), value: v.mode }, { name: 'effort', type: 'select', label: 'Effort', options: o(EFFORT), value: v.effort }] }; };
const pick = v => ({ model: v.model, mode: v.mode, effort: v.effort }), chosen = v => ({ model: v.model || 'default', mode: v.mode || 'default', effort: v.effort || 'default' }); // “Default” must win over Settings
const dirs = () => [...new Set([...S.projects.flatMap(p => p.folders), ...S.sessions.map(s => s.cwd)].filter(Boolean))].slice(0, 300).map(short);
const projOpts = keep => [['', 'Automatic, by folder'], ...S.projects.filter(p => !p.done || p.id === keep).map(p => [p.id, p.name])];
const viewCwd = () => { const v = S.view; return v?.type === 'term' || v?.type === 'grid' ? S.terms.get(v.id || S.focus)?.info.cwd : v?.type === 'session' ? S.sessions.find(s => s.key === v.key)?.cwd : v?.type === 'project' ? S.projects.find(p => p.id === v.id)?.folders[0] : ''; };

export function newSession(d = {}) {
  const cwd = d.cwd || viewCwd() || active()[0]?.cwd || S.sessions[0]?.cwd || '', last = store.get('tool', 'claude'), near = el('p', 'small mut'); near.setAttribute('aria-live', 'polite');
  const look = v => { // who already works there; only for git folders, elsewhere there is no worktree to offer
    const dir = v.trim().replace(/^~(?=\/|$)/, S.home).replace(/(.)\/+$/, '$1'), l = active().filter(s => s.git && s.cwd === dir); near.hidden = !l.length;
    near.textContent = 'Already open in this folder: ' + (l[0]?.title || '') + (l.length > 1 ? ', more: ' + (l.length - 1) : '') + '. A separate worktree keeps them from changing the same files.';
  };
  look(cwd);
  form('New session', [
    { name: 'cwd', label: 'Folder', value: short(cwd), required: true, list: dirs(), placeholder: '~/Workspaces/project', change: look },
    { name: 'prompt', type: 'area', label: 'First prompt', rows: 3, value: d.prompt, help: 'Optional. ⌘↵ starts the session.' },
    { name: 'project', type: 'select', label: 'Project', options: projOpts(d.project), value: d.project || '' },
    launchFields(S.settings.launch),
    { name: 'tool', type: 'select', label: 'Agent', options: [['claude', 'Claude Code'], ...['codex', 'copilot', 'agy'].filter(t => S.tools.includes(t)).map(t => [t, AGENTS[t]])], value: S.tools.includes(last) ? last : 'claude', help: 'Model, permissions and effort are for Claude. Codex is set up in Settings, and the others use their own settings.' },
    { type: 'node', node: near },
    { name: 'worktree', type: 'check', label: 'In a separate git worktree, so it does not collide with other sessions', help: 'A new branch in its own folder. Changes that are not committed and files that git ignores, such as .env, are not in it. Merge the branch later.' },
  ], 'Start', async v => { store.set('tool', v.tool); await start({ mode: 'new', cwd: v.cwd, prompt: v.prompt, project: v.project || null, track: d.track, tool: v.tool, worktree: v.worktree, launch: chosen(v) }); });
  const p = $('#f-prompt'); if (cwd) p.focus();
}
export function editProject(p) {
  const was = { name: p?.name || '', folders: p?.folders || (viewCwd() ? [viewCwd()] : []), brief: p?.brief || '', tracks: (p?.tracks || []).map(t => t.name) }, shown = { ...was, folders: was.folders.map(short).join('\n'), tracks: was.tracks.join('\n') }, edited = (v, k) => !p || v[k] !== shown[k].replace(/\r\n?/g, '\n');
  form(p ? 'Edit project' : 'New project', [
    { name: 'name', label: 'Name', value: p?.name, required: true },
    !p && S.templates.length && { name: 'template', type: 'select', label: 'Template', options: [['', 'No template'], ...S.templates.map(t => [t.id, t.name])], value: '', help: 'Adds tracks and tasks from the template.' },
    { name: 'folders', type: 'area', code: true, label: 'Folders, one per line', value: shown.folders, placeholder: '~/Workspaces/api\n~/Workspaces/web', help: 'Sessions from these folders join the project by themselves. New sessions see all the folders.' },
    { name: 'brief', type: 'area', rows: 4, label: 'Instructions for Claude', value: p?.brief, help: 'Optional. Every new Claude session of this project gets it: the goal, rules, what is where.' },
    { name: 'tracks', type: 'area', rows: 2, label: 'Tracks, one per line', value: shown.tracks, help: 'Optional. For example: payment, search, design. Sessions stay in a track when you change its name.' },
  ], 'Save', async v => { const l = s => s.split('\n').map(x => x.trim()).filter(Boolean), ks = Object.keys(was).filter(k => edited(v, k)), some = f => Object.fromEntries(ks.map(k => [k, f(k)])), { id } = await api('projectSave', { id: p?.id, template: v.template || null, ...some(k => k === 'folders' || k === 'tracks' ? l(v[k]) : v[k]), was: p && some(k => was[k]) }); S.tab = 'p'; await bus.refresh(); bus.go({ type: 'project', id }); });
}
const saveTemplate = p => form('Save as template', [{ name: 'name', label: 'Template name', value: p.name, required: true, help: 'The same name replaces the existing template.' }, { name: 'todos', type: 'check', label: 'Include tasks', value: true }], 'Save', async v => { await api('templateSave', { project: p.id, name: v.name, todos: v.todos }); await bus.refresh(); toast('The template is saved.'); });
export const help = (id, text = 'How does this work?') => btn(text, () => bus.go({ type: 'guide', id }), 'link small');
export function snoozeItems(p) {
  const at = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return +d; }, set = t => act('projectSet', { id: p.id, snooze: t }), monday = (8 - new Date().getDay()) % 7 || 7;
  return ['Snooze until', ['In 3 hours', () => set(Date.now() + 3 * 3600e3)], new Date().getHours() < 18 && ['This evening at 19:00', () => set(at(0, 19))], ['Tomorrow at 9:00', () => set(at(1, 9))], monday > 1 && ['Monday at 9:00', () => set(at(monday, 9))]];
}

const limits = {};
// ---------- plan with phases ----------
const STATE = { waiting: 'waiting for you', busy: 'working', idle: 'idle' }, folded = new Set();
const splitPath = (p, f) => { const root = p.folders.find(d => f.startsWith(d + '/')) || f.slice(0, f.lastIndexOf('/')); return [root, f.slice(root.length + 1)]; };
function makePlan(p, o) {
  form('Make a plan with Claude', [{ name: 'goal', type: 'area', rows: 5, label: 'What do you want to achieve', required: true, help: 'Claude looks through the project and writes a plan with phases. It changes nothing else.' }, { name: 'file', label: 'File', value: 'PLAN.md', help: 'In the folder ' + short(p.folders[0]) }, launchFields(S.settings.launch)], 'Start', async v => { const t = await api('planMake', { project: p.id, goal: v.goal, file: v.file, launch: chosen(v), ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); });
}
function choosePlan(p, o) { form('Choose a plan', [{ name: 'file', label: 'Markdown file', required: true, value: o.file ? short(o.file) : o.suggest[0] ? short(o.suggest[0]) : 'PLAN.md', list: o.suggest.map(short), help: 'Headings in the file are phases, and items are lines like “- [ ] text”.' }], 'Choose', async v => { await api('planSet', { project: p.id, file: v.file.replace(/^~(?=\/)/, S.home) }); await bus.refresh(); bus.render(true); }); }
async function runPhase(p, ph) {
  let prompt; try { ({ prompt } = await api('planPrompt', { project: p.id, key: ph.key })); } catch (e) { return toast(e.message); }
  const crowded = S.sessions.some(s => s.group !== 'past' && s.cwd === p.folders[0]);
  form('Start phase: ' + ph.title, [{ name: 'prompt', type: 'area', rows: 9, label: 'Prompt', value: prompt, required: true }, { name: 'cwd', type: 'select', label: 'Folder', options: p.folders.map(f => [f, short(f)]), value: p.folders[0] }, launchFields(S.settings.launch), { name: 'worktree', type: 'check', label: 'In a separate git worktree', value: false, help: crowded ? 'Another session already works in this folder. A separate worktree keeps them from changing the same files, but the changes have to be merged later.' : 'Useful when several phases run at the same time.' }], 'Start', async v => { const t = await api('planRun', { project: p.id, key: ph.key, prompt: v.prompt, cwd: v.cwd, worktree: v.worktree, launch: chosen(v), ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); });
}
function planBox(p, o) {
  const out = [], all = o.phases.flatMap(x => x.items), done = all.filter(i => i.done).length, more = btn('More', e => { e.preventDefault(); menuAt(more, [['Open file', () => openFile(...splitPath(p, o.file))], ['Choose another file', () => choosePlan(p, o)], ['Remove the plan from the project', () => act('planSet', { project: p.id }, 'The plan is removed from the project. The file stays on disk.')]]); });
  if (!o.file) return [el('h2', '', 'Plan'), el('p', 'mut', 'Split the work into phases, start each one as its own session and follow how far it is. ', help('projects')), p.folders.length ? el('div', 'add', btn('Make it with Claude', () => makePlan(p, o), 'solid'), btn('Choose an existing file', () => choosePlan(p, o)), btn('Empty plan', () => act('planSet', { project: p.id, file: 'PLAN.md', create: true }).then(r => { if (r) openFile(...splitPath(p, r.file)); }))) : el('p', 'mut', 'First add a folder under “Edit”.')];
  out.push(el('h2', '', el('span', 'line', el('span', 'grow', 'Plan'), all.length ? el('span', 'mut small num', done + ' of ' + all.length) : null, more)));
  if (o.missing) return [...out, el('p', 'mut', 'The file ' + short(o.file) + ' does not exist yet. If Claude is creating it right now, it will appear here.')];
  if (!all.length) return [...out, el('p', 'mut', 'The file ' + short(o.file) + ' has no items like “- [ ] text”.')];
  out.push(bar(done, all.length));
  for (const ph of o.phases) {
    const n = ph.items.filter(i => i.done).length, full = n === ph.items.length, k = p.id + ph.key, shut = folded.has(k) !== full, s = S.sessions.find(s => ph.sessionId && s.sessionId === ph.sessionId);
    const t = btn((shut ? '▸ ' : '▾ ') + ph.title, () => { folded.has(k) ? folded.delete(k) : folded.add(k); bus.render(true); }, 'name'); t.setAttribute('aria-expanded', !shut);
    out.push(el('div', 'phase' + (full ? ' full' : ''), el('div', 'line', t, s && STATE[s.group] ? el('span', 'st ' + s.group, STATE[s.group]) : null, el('span', 'mut small num', full ? 'done' : n + ' of ' + ph.items.length), s ? btn('Open session', () => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key })) : null, full || (s && s.group !== 'past') ? null : btn(s ? 'Start again' : 'Start', () => runPhase(p, ph))), bar(n, ph.items.length),
      ...(shut ? [] : ph.items.map(i => { const c = el('input'); c.type = 'checkbox'; c.checked = i.done; c.onchange = () => api('planTick', { project: p.id, line: i.line, text: i.text, done: c.checked }).then(() => bus.refresh(), e => { toast(e.message); bus.render(true); }); const l = el('label', 'pitem' + (i.done ? ' done' : ''), c, md(i.text)); l.style.marginLeft = i.depth * 18 + 'px'; return l; }))));
  }
  return out;
}
async function project(v) {
  const p = S.projects.find(p => p.id === v.id); if (!p) return null; const plan = await api('planGet', { project: p.id });
  const mine = S.sessions.filter(s => s.project === p.id && !s.archived), act1 = active().filter(s => s.project === p.id), past = mine.filter(s => s.group === 'past'), l = limits[p.id] || 12, box = el('div', 'page');
  if (p.snooze > Date.now()) box.append(el('p', 'note', 'The project is snoozed until ' + new Date(p.snooze).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) + '. It comes back earlier if one of its sessions waits for you. ', btn('Bring back now', () => act('projectSet', { id: p.id, snooze: 0 }), 'link')));
  box.append(el('h2', '', 'Active sessions'), ...act1.map(strip)); if (!act1.length) box.append(el('p', 'mut', 'There are no active sessions right now.'));
  box.append(...planBox(p, plan).filter(Boolean));
  box.append(el('h2', '', 'Tasks'));
  for (const t of p.todos) {
    const c = el('input'), s = S.sessions.find(s => t.sessionId && s.sessionId === t.sessionId); c.type = 'checkbox'; c.checked = t.done; c.setAttribute('aria-label', 'Done: ' + t.text.slice(0, 80)); c.onchange = () => act('todo', { project: p.id, op: 'done', id: t.id, done: c.checked });
    box.append(el('div', 'item' + (t.done ? ' done' : ''), c, el('span', 'grow', t.text), s ? btn('Open session', () => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key })) : !t.done && p.folders.length ? btn('Start', () => run({ mode: 'new', cwd: p.folders[0], project: p.id, todo: t.id }), '', 'Opens a session with this task as the first prompt') : null, btn('Delete', () => act('todo', { project: p.id, op: 'delete', id: t.id }), 'bare mut')));
  }
  const inp = el('input'), f = el('form', 'add', inp, el('button', '', 'Add')); inp.placeholder = 'New task'; inp.setAttribute('aria-label', 'New task'); inp.dataset.keep = 'todo';
  f.onsubmit = e => { e.preventDefault(); const t = inp.value.trim(); if (t) { inp.value = ''; act('todo', { project: p.id, op: 'add', text: t }); } }; box.append(f);
  for (const t of p.tracks || []) { const r = past.filter(s => s.track === t.id), k = p.id + t.id, n = limits[k] || 5; box.append(el('h2', '', el('span', 'line', el('span', 'grow', t.name + (r.length ? ' (' + r.length + ')' : '')), btn('New session', () => newSession({ cwd: p.folders[0], project: p.id, track: t.id })))), ...r.slice(0, n).map(row)); if (r.length > n) box.append(btn('Show more', () => { limits[k] = n + 50; bus.render(true); }, 'bare mut')); if (!r.length) box.append(el('p', 'mut', 'No past sessions in this track.')); }
  box.append(el('h2', '', 'Folders'), ...p.folders.map(d => el('div', 'item', el('span', 'grow cut', short(d)), btn('VS Code', () => vscode(d)), btn('New session', () => newSession({ cwd: d, project: p.id }))))); if (!p.folders.length) box.append(el('p', 'mut', 'The project has no folders yet. Add them under “Edit”.'));
  const rest = p.tracks?.length ? past.filter(s => !p.tracks.some(t => t.id === s.track)) : past;
  box.append(el('h2', '', (p.tracks?.length ? 'Other past sessions (' : 'Past sessions (') + rest.length + ')'), ...rest.slice(0, l).map(row)); if (rest.length > l) box.append(btn('Show more', () => { limits[p.id] = l + 50; bus.render(true); }, 'bare mut'));
  return box;
}
const copyFrom = (s, m) => api('copyAt', { id: s.sessionId, uuid: m.uuid, ...size() }).then(async t => { adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); toast('Copied up to the chosen answer. The files on disk stay as they are now.'); }, e => toast(e.message));
async function session(v) {
  const s = S.sessions.find(s => s.key === v.key); if (!s) return null; let messages = [], cut = false; if (s.sessionId) ({ messages, cut } = await api('messages', { id: s.sessionId }));
  const box = el('div', 'page'); box.dataset.end = '1';
  if (s.notes) box.append(el('p', 'note', 'Conversations of the Antigravity app are encrypted, so they cannot be read. These are plans and notes the agent made in that conversation.'));
  if (s.limit) box.append(el('p', 'note', limitText(s.limit) + '. You can continue the same conversation in another agent with the button above. ', help('continue')));
  if (s.external && s.tool !== 'claude') box.append(el('p', 'note', agentTag(s) + ' is working on this conversation right now. You can follow it here, and continue when it finishes.'));
  else if (s.external) box.append(el('p', 'note', 'This session is open in another terminal, so here it is read only. ' + (s.group === 'idle' ? 'It is idle, so you can move it right away with “Move here”.' : s.moving ? 'It moves here as soon as it finishes.' : 'It is still working. “Move when done” moves it as soon as it finishes.'), ' ', help('move')));
  if (cut) box.append(el('p', 'note', 'Only the newest ' + messages.length + ' messages are shown. The search also finds older text.'));
  for (const m of messages) box.append(el('div', 'msg ' + m.role, el('b', '', m.role === 'user' ? 'You' : AGENTS[s.tool] || s.tool), m.role === 'assistant' && s.tool === 'claude' && m.uuid ? btn('New copy from here', () => copyFrom(s, m), 'link small copy', 'A new session with the conversation up to this answer. This one stays the same.') : null, m.text && md(m.text), m.tools.length ? el('div', 'mut small', 'Tools: ' + [...new Set(m.tools)].join(', ')) : null));
  if (!messages.length) box.append(el('p', 'mut', 'No messages yet.')); return box;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayText = d => d.length === 7 ? 'every day' : [1, 2, 3, 4, 5].every(x => d.includes(x)) && d.length === 5 ? 'on weekdays' : [...d].sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(x => DAYS[x]).join(', ');
export function editSchedule(s) {
  form(s ? 'Edit scheduled task' : 'Schedule a task', [
    { name: 'prompt', type: 'area', label: 'What Claude should do', value: s?.prompt, required: true, placeholder: 'Look through the open TODO comments and suggest what to solve first' },
    { name: 'cwd', label: 'Folder', value: short(s?.cwd || viewCwd() || S.sessions[0]?.cwd || ''), required: true, list: dirs() },
    { name: 'days', type: 'days', label: 'Days', value: s?.days || [1, 2, 3, 4, 5] }, { name: 'every', type: 'select', label: 'How often', options: [['0', 'Once a day'], ['60', 'Every hour'], ['30', 'Every 30 minutes'], ['15', 'Every 15 minutes']], value: String(s?.every || 0), help: 'For frequent tasks a new session replaces the previous one when it finishes. While the previous one works or waits for you, the slot is skipped.' }, { name: 'time', type: 'time', label: 'Time (for once a day)', value: s?.time || '09:00', required: true },
    { name: 'project', type: 'select', label: 'Project', options: projOpts(s?.project), value: s?.project || '' }, launchFields(s?.launch, true),
    { name: 'worktree', type: 'check', label: 'In a separate git worktree', value: !!s?.worktree, help: 'Every run gets a new branch in its own folder, so it does not collide with your work. The changes wait there until you click Finish. Folders without changes are removed before the next run.' },
  ], 'Save', async v => { await api('scheduleSave', { id: s?.id, was: s && Object.fromEntries(['prompt', 'cwd', 'days', 'every', 'time', 'project', 'launch', 'worktree'].map(k => [k, s[k] ?? null])), prompt: v.prompt, cwd: v.cwd, days: v.days, every: +v.every, time: v.time, project: v.project || null, launch: pick(v), worktree: v.worktree }); await bus.refresh(); bus.render(true); });
}
const EVERY = { 15: 'every 15 minutes', 30: 'every 30 minutes', 60: 'every hour' };
function nextRun(s) {
  if (!s.enabled) return 'paused'; const d = new Date(); d.setSeconds(0, 0);
  for (let i = 0; i < 8 * 1440; i++) { d.setMinutes(d.getMinutes() + 1); if (s.days.includes(d.getDay()) && (s.every ? (d.getHours() * 60 + d.getMinutes()) % s.every === 0 : s.time === String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'))) return 'next: ' + d.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }); }
  return '';
}
function schedule() {
  const box = el('div', 'page', el('p', 'mut', 'A scheduled task opens a new Claude session at the chosen time. It works only while Dispatcher is running and the computer is awake. ', help('schedule')));
  for (const s of S.schedules) box.append(el('div', 'item', el('span', 'grow', el('div', 'cut', s.prompt), el('div', 'small ' + (s.lastError ? 'err' : 'mut'), (s.every ? EVERY[s.every] : s.time) + ', ' + dayText(s.days) + ', ' + base(s.cwd) + (s.worktree ? ' (separate worktree)' : '') + ', ' + nextRun(s) + (s.lastError ? '. Not started: ' + s.lastError : s.lastRun ? '. Last time: ' + new Date(s.lastRun).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : ''))),
    btn('Run now', () => act('scheduleRun', { id: s.id }, 'Started.')), btn(s.enabled ? 'Pause' : 'Turn on', () => act('scheduleSet', { id: s.id, enabled: !s.enabled })), btn('Edit', () => editSchedule(s)), btn('Delete', () => { if (confirm('Delete this scheduled task?')) act('scheduleSet', { id: s.id, remove: true }); }, 'bare mut')));
  if (!S.schedules.length) box.append(el('p', '', 'No scheduled tasks yet.')); box.append(el('div', 'add', btn('Schedule a task', () => editSchedule(), 'solid'))); return box;
}

const key = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const model = m => m.replace(/^claude-/, '').replace(/-\d{8}$/, '');
let range = 30;
async function statsPage() {
  const o = await api('stats'), ds = Array.from({ length: range }, (_, i) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - range + 1 + i); return { d, k: key(d), ...(o.days[key(d)] || { out: 0, in: 0, msgs: 0, s: 0 }) }; }), box = el('div', 'page');
  const sum = k => ds.reduce((a, x) => a + x[k], 0), max = Math.max(...ds.map(d => d.out)), sel = el('select', '', [7, 30, 90].map(n => { const x = el('option', '', 'Last ' + n + ' days'); x.value = n; x.selected = n === range; return x; })); sel.style.width = 'auto'; sel.setAttribute('aria-label', 'Period'); sel.onchange = () => { range = +sel.value; bus.render(true); };
  box.append(el('div', 'line', sel), el('br'), el('div', 'tiles', [['Output tokens', compact(sum('out'))], ['Replies', num(sum('msgs'))], ['Active days', num(ds.filter(d => d.msgs).length)]].map(([l, v]) => el('div', '', el('b', '', v), el('span', 'mut', l)))));
  if (!max) { box.append(el('p', 'mut', 'No usage is recorded in this period.')); return box; }
  const pow = 10 ** Math.floor(Math.log10(max)), topv = [1, 2, 5, 10].map(x => x * pow).find(x => x >= max), W = 860, H = 220, L = 62, B = 24, NS = 'http://www.w3.org/2000/svg', g = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t) e.textContent = t; return e; };
  const svg = g('svg', { viewBox: `0 0 ${W} ${H + B}`, role: 'img', 'aria-label': 'Output tokens per day' }), tip = el('div', 'tip'); tip.hidden = true; const chart = el('div', 'chart', svg, tip), slot = (W - L) / ds.length, bw = Math.min(24, slot - 2);
  for (const f of [0, .5, 1]) { const y = H - f * (H - 10); svg.append(g('line', { x1: L, x2: W, y1: y, y2: y, stroke: 'var(--line)' }), g('text', { x: L - 8, y: y + 4, 'text-anchor': 'end' }, compact(topv * f))); }
  ds.forEach((d, i) => {
    const h = d.out / topv * (H - 10), x = L + i * slot + (slot - bw) / 2, r = Math.min(4, bw / 2, h), G = g('g', { tabindex: d.out ? 0 : -1 }), label = d.d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    G.append(g('rect', { x: L + i * slot, y: 0, width: slot, height: H, fill: 'transparent' })); if (d.out) G.append(g('path', { class: 'bar', d: `M${x} ${H}V${H - h + r}Q${x} ${H - h} ${x + r} ${H - h}H${x + bw - r}Q${x + bw} ${H - h} ${x + bw} ${H - h + r}V${H}Z` }));
    const show = () => { tip.replaceChildren(el('b', '', label), el('div', '', num(d.out) + ' tokens'), el('div', 'mut', num(d.msgs) + ' replies')); tip.hidden = false; tip.style.left = Math.max(9, Math.min(91, (x + bw / 2) / W * 100)) + '%'; tip.style.top = (H - h - 6) / (H + B) * 100 + '%'; }; G.onmouseenter = G.onfocus = show; G.onmouseleave = G.onblur = () => { tip.hidden = true; };
    svg.append(G); if (i % Math.ceil(ds.length / 7) === 0) svg.append(g('text', { x: x + bw / 2, y: H + 18, 'text-anchor': 'middle' }, label));
  });
  box.append(el('h2', '', 'Output tokens per day'), chart);
  // year of activity: one square per day, darker = more replies
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 364 - (now.getDay() + 6) % 7, 12), cells = [], C = 14; for (const d = new Date(first); d <= now || key(d) === key(now); d.setDate(d.getDate() + 1)) cells.push([new Date(d), o.days[key(d)]?.msgs || 0]);
  const vals = cells.map(c => c[1]).filter(Boolean).sort((x, y) => x - y), lvl = v => !v ? 0 : 1 + [.25, .5, .75].filter(q => v > vals[Math.floor(q * (vals.length - 1))]).length, OP = [0, .3, .52, .76, 1], heat = g('svg', { viewBox: `0 0 ${Math.ceil(cells.length / 7) * C + 30} ${7 * C + 18}`, role: 'img', 'aria-label': 'Activity per day in the last year' });
  const sq = (x, y, l) => g('rect', { x, y, width: C - 2, height: C - 2, rx: 2, fill: l ? 'var(--bar)' : 'var(--up)', 'fill-opacity': l ? OP[l] : 1 });
  ['Mon', 'Wed', 'Fri'].forEach((t, i) => heat.append(g('text', { x: 24, y: 18 + i * 2 * C + 10, 'text-anchor': 'end', style: 'font-size:9px' }, t)));
  cells.forEach(([d, v], i) => { const x = 30 + Math.floor(i / 7) * C, y = 18 + i % 7 * C, r = sq(x, y, lvl(v)); r.append(g('title', {}, d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ': ' + num(v) + ' replies')); heat.append(r); if (d.getDate() <= 7 && i % 7 === 0) heat.append(g('text', { x, y: 11, style: 'font-size:9px' }, d.toLocaleDateString('en-GB', { month: 'short' }))); });
  const key5 = g('svg', { width: 5 * C, height: C, style: 'width:auto;flex:none' }); [0, 1, 2, 3, 4].forEach(l => key5.append(sq(l * C, 1, l)));
  box.append(el('h2', '', 'Activity in the last year'), el('div', 'chart', heat), el('div', 'line small mut', 'less', key5, 'more replies'));
  const ks = new Set(ds.map(d => d.k)), tot = m => Object.entries(m).map(([n, v]) => [n, Object.entries(v).reduce((a, [d, x]) => ks.has(d) ? a.map((z, i) => z + x[i]) : a, [0, 0, 0])]).filter(x => x[1][2]).sort((a, b) => b[1][0] - a[1][0]);
  const byAgent = tot(o.agents || {});
  const table = (h, rows) => el('table', 'data', el('tr', '', h.map((t, i) => el('th', i ? 'r' : '', t))), rows.map(r => el('tr', '', r.map((c, i) => el('td', i ? 'r' : '', c)))));
  if (byAgent.length > 1) box.append(el('h2', '', 'By agent'), table(['Agent', 'Output tokens', 'Input tokens', 'Replies'], byAgent.map(([n, v]) => [AGENTS[n] || n, ...v.map(num)])));
  box.append(el('h2', '', 'By model'), table(['Model', 'Output tokens', 'Input tokens', 'Replies'], tot(o.models).map(([n, v]) => [model(n), ...v.map(num)])), el('h2', '', 'By folder'), table(['Folder', 'Output tokens', 'Input tokens', 'Replies'], tot(o.folders).slice(0, 15).map(([n, v]) => [short(n), ...v.map(num)])));
  const det = el('details', '', el('summary', '', 'Numbers per day'), table(['Day', 'Output tokens', 'Input tokens', 'Replies'], ds.filter(d => d.msgs).reverse().map(d => [d.k, num(d.out), num(d.in), num(d.msgs)]))); det.style.marginTop = '20px';
  box.append(det, el('p', 'small mut', 'Calculated from conversations on this computer, for agents that record usage (Claude, Codex, and Copilot from the terminal or VS Code). Tokens read from the cache are not counted. See what is left of your subscription limit with /usage in a session.')); return box;
}
function settings() {
  const u = S.ui, save = () => { store.set('ui', u); document.documentElement.dataset.theme = u.theme; bus.theme(); }, sel = (label, opts, v, on) => { const s = el('select', '', opts.map(([k, t]) => { const o = el('option', '', t); o.value = k; o.selected = k === String(v ?? ''); return o; })), l = el('label', 'grow', label); s.style.width = '260px'; s.id = 'set-' + label; l.htmlFor = s.id; s.onchange = () => on(s.value); return el('div', 'item', l, s); };
  const L = S.settings.launch || {}, C = S.settings.codex || {}, off = new Set(S.settings.off || []), set = (key, value) => act('settingSet', { key, value }, 'Saved'), put = key => v => set(key, v), k = (a, b) => el('tr', '', el('td', '', el('kbd', '', keys(a))), el('td', '', b)), box = el('div', 'page');
  box.append(el('h2', '', 'Appearance'), sel('Theme', [['auto', 'Same as the system'], ['dark', 'Dark'], ['light', 'Light']], u.theme, v => { u.theme = v; save(); }), sel('Terminal background', [['dark', 'Always dark'], ['page', 'Same as the theme']], u.termTheme, v => { u.termTheme = v; save(); }), sel('Font size in the terminal', [11, 12, 13, 14, 15, 16, 18].map(n => [String(n), n + ' px']), u.font, v => { u.font = +v; save(); }),
    el('h2', '', 'New Claude sessions'), sel('Model', MODELS, L.model, put('launch.model')), sel('Permissions', MODES, L.mode, put('launch.mode')), sel('Effort', EFFORT, L.effort, put('launch.effort')),
    sel('Review changes before they are written', [['1', 'On'], ['0', 'Off']], S.settings.review === false ? '0' : '1', v => set('review', v === '1')), el('p', 'small mut', 'When Claude asks for permission to edit a file, you see the difference in the panel and decide there. Applies to sessions started here after the change, and only in permission modes where Claude asks. ', help('review')));
  const cm = el('input'); cm.id = 'set-codex-model'; cm.value = C.model || ''; cm.placeholder = 'default'; cm.style.width = '260px'; cm.onchange = () => set('codex.model', cm.value.trim()); const cl = el('label', 'grow', 'Model'); cl.htmlFor = cm.id;
  if (S.tools.includes('codex')) box.append(el('h2', '', 'Codex'), el('div', 'item', cl, cm), sel('File access', [['', 'Default'], ['read-only', 'Read only'], ['workspace-write', 'Edits in the project folder'], ['danger-full-access', 'The whole computer (risky)']], C.sandbox, put('codex.sandbox')), sel('Approvals', [['', 'Default'], ['untrusted', 'Asks for everything that is not safe'], ['on-request', 'Asks when it decides it should'], ['never', 'Never asks']], C.approval, put('codex.approval')));
  box.append(el('h2', '', 'Show conversations'), ...[['codex', 'Codex'], ['copilot', 'Copilot CLI and the Copilot agent in VS Code'], ['copilotchat', 'Copilot Chat in VS Code'], ['agy', 'Antigravity CLI'], ['antigravity', 'Antigravity app (only plans and notes)']].map(([t, n]) => { const c = el('input'); c.type = 'checkbox'; c.checked = !off.has(t); c.onchange = () => set('show.' + t, c.checked); return el('label', 'item check', c, n); }));
  box.append(el('h2', '', 'Running in the background'), el('p', 'mut', S.service ? 'Dispatcher runs as a service: it starts when you log in to the Mac, and sessions keep working when you close the window.' : 'Dispatcher was started from a terminal' + (MAC ? '. To keep it running in the background: npm run service:on' : ' and runs until you stop it there. Your sessions keep working, and the next start shows them again.')), sel('After the computer restarts', [['1', 'Open the sessions that were open'], ['0', 'Ask me']], S.settings.reopen === false ? '0' : '1', v => set('reopen', v === '1')));
  if (S.update) { const p = S.update; box.append(el('h2', '', 'Version'), el('p', 'mut', 'This is version ' + p.version + '. ' + (p.found ? 'Version ' + p.found.version + ' is available. ' : p.on && p.at && !p.error ? 'It was the newest one ' + (ago(p.at) === 'now' ? 'just now' : ago(p.at) + ' ago') + '. ' : '') + (p.on && p.error || '')),
    sel('Check GitHub once a day for a new version', [['0', 'No'], ['1', 'Yes']], p.on ? '1' : '0', v => act('updates', { on: v === '1' }).then(() => bus.render(true))), el('div', 'item', el('span', 'grow small mut', 'Only git asks for the newest version; nothing about you or your sessions is sent. Nothing is installed by itself. ', help('update')), p.found ? btn('Update', updateNow) : p.on ? btn('Check now', () => act('updates', { on: true }).then(() => bus.render(true))) : null)); }
  if (S.templates.length) box.append(el('h2', '', 'Project templates'), ...S.templates.map(t => el('div', 'item', el('span', 'grow', t.name, el('span', 'mut small', '  tracks: ' + t.tracks.length + ', tasks: ' + t.todos.length)), btn('Delete', () => { if (confirm('Delete the template “' + t.name + '”? The projects stay.')) act('templateDelete', { id: t.id }).then(() => bus.render(true)); }, 'bare mut'))));
  if ('Notification' in window) box.append(el('h2', '', 'Notifications'), Notification.permission === 'default' ? el('div', 'item', el('span', 'grow', 'Tell me when a session waits for me or finishes'), btn('Turn on', async () => { await Notification.requestPermission(); bus.render(true); })) : el('p', 'mut', Notification.permission === 'granted' ? 'They are on. Turn them off in the browser settings.' : 'They are blocked in the browser settings.'));
  if (S.notifier) box.append(sel('While the Dispatcher window is closed', [['1', 'Notify me'], ['app', 'Notify me, click to open'], ['0', 'No notifications']], S.settings.notify === false ? '0' : S.settings.notify === 'app' ? 'app' : '1', async v => { await set('notify', v === 'app' ? 'app' : v === '1'); bus.render(true); if (v === 'app') act('notifySetup', {}, 'If macOS asks, allow notifications from Dispatcher, then send a test.'); }), el('div', 'item', el('span', 'grow small mut', (S.settings.notify === 'app' ? 'The first time, macOS asks whether to allow notifications from Dispatcher; until you allow them you see nothing. ' : 'macOS shows them under the name Script Editor, and a click does not open Dispatcher. ') + 'If you do not see the test, allow them in System Settings, Notifications. ', help('waiting')), btn('Send a test', () => act('notifyTest', {}, 'Sent.'))));
  box.append(el('h2', '', 'Shortcuts'), el('table', 'data', k('⌘K', 'Search or start anything'), k('⌘J', 'Next session that waits for you'), k('⌃1 to ⌃9', 'Active session with that number'), k('⌘\\', 'All terminals or one'), k('⌘E', 'Changes, files and commands'), k('⌘B', 'Hide or show the list'), k('⇧↵', 'New line in the terminal'), k('⌘ + click', 'Open a link or a file from the terminal'), k('⌘I', 'Research in a subagent'), k('⌘F', 'Find in the terminal'), k('right click', 'Session actions')));
  return box;
}
// ---------- new version ----------
export const updateNow = () => api('updateRun', size()).then(t => { adopt(t); bus.go({ type: 'term', id: t.id }); }, e => toast(e.message));
let updateSig = '';
export function updateBar() {
  const u = S.update, v = u?.found?.version, box = $('#update'), ask = !!u && u.on === null, show = ask || (!!v && store.get('updateHid') !== v), sig = JSON.stringify([ask, show && v]); if (sig === updateSig) return; updateSig = sig; box.hidden = !show; if (!show) return;
  const say = on => act('updates', { on }, on ? 'Dispatcher will tell you here when there is a new version.' : 'All right. You can change it in Settings.');
  if (ask) return box.replaceChildren(el('span', '', 'Check GitHub once a day for a new version of Dispatcher? Nothing about you or your sessions is sent.'), btn('Yes', () => say(true), 'solid'), btn('No', () => say(false)));
  box.replaceChildren(el('span', '', 'Version ' + v + ' is available.'), S.update.found.news && btn('What is new', () => form('What is new', [{ type: 'node', node: md(S.update.found.news) }], 'Update', async () => { updateNow(); })), btn('Update', updateNow, 'solid', 'Sessions are not interrupted'), btn('Hide', () => { store.set('updateHid', v); updateBar(); }, '', 'Until the next version'));
}
function welcome() {
  const box = el('div', 'page', el('h2', '', S.sessions.length ? 'Choose a session or start a new one' : 'Start your first session'), el('p', 'mut', 'Sessions that wait for you are always at the top of the list. ' + keys('⌘J') + ' takes you to the next one.'), el('div', 'add', btn('New session', () => newSession(), 'solid'), btn('New project', () => editProject()), btn('Guide', () => bus.go({ type: 'guide' }))));
  if (store.get('startDone', false)) return box; const ext = S.sessions.find(s => s.external && s.tool === 'claude'), note = 'Notification' in window ? Notification.permission : 'none';
  const steps = [[S.sessions.some(s => s.term), 'Open a session in Dispatcher', ext ? 'You have a session in another terminal and can move it here.' : 'Start a new one or continue a past one.', ext ? ['How to move it', () => bus.go({ type: 'guide', id: 'move' })] : ['New session', () => newSession()]],
    [note !== 'default', 'Turn on notifications', 'Tells you when a session waits for you or finishes.', ['Turn on', async () => { await Notification.requestPermission(); bus.render(true); }]], [S.projects.length > 0, 'Create a project', 'Joins several folders, their sessions, tasks and plan.', ['New project', () => editProject()]]];
  if (steps.every(x => x[0])) return box; box.append(el('h2', '', el('span', 'line', el('span', 'grow', 'First steps'), btn('Hide', () => { store.set('startDone', true); bus.render(true); }, 'link small'))), ...steps.map(([ok, t, d, [b, go]]) => el('div', 'item' + (ok ? ' done' : ''), el('span', 'mut', ok ? '✓' : '○'), el('span', 'grow', el('div', '', t), !ok && el('div', 'small mut', d)), ok ? null : btn(b, go)))); return box;
}
// ---------- workflows and subagents of all sessions ----------
export function research(id) {
  form('Research in a subagent', [{ name: 'q', type: 'area', rows: 4, label: 'What to research', required: true, placeholder: 'Where is the cart price calculated, and does any place do it differently', help: 'The answer arrives in this same session, and the main work is not interrupted. ⌘↵ sends.' }, { name: 'deep', type: 'check', label: 'Wider research, also outside the code (slower)', help: 'The input field in the terminal should be empty, because the request is typed into it.' }], 'Send', async v => { await api('research', { id, question: v.q, deep: v.deep }); toast('Sent.'); });
}
const short1 = m => (m || '').replace(/^claude-/, '').replace(/-\d{8}$/, '');
function agentRow(s, a, run) {
  const state = a.failed ? el('span', 'st minus', 'error') : a.done ? el('span', 'mut small', 'done') : Date.now() - a.updated > 180e3 ? el('span', 'mut small', 'no news for ' + dur(Date.now() - a.updated)) : el('span', 'st busy', 'working'), b = btn('', () => bus.go({ type: 'agent', key: s.key, agent: a.id, run, label: a.label }), 'row');
  b.append(el('span', 't cut', a.label), a.phase ? el('span', 'mut small', a.phase) : '', !a.done && a.tool ? el('span', 'mut small', a.tool) : '', el('span', 'mut small num', compact(a.tokens) + ' tok.'), el('span', 'mut small num', dur((a.done ? a.updated : Date.now()) - a.started)), state); return b;
}
function workPage() {
  const box = el('div', 'page'), list = S.sessions.filter(s => s.work); const active1 = list.filter(s => s.work.workflows.length || s.work.agents.length);
  if (!active1.length) box.append(el('p', 'mut', 'No workflow or subagent is running right now. ', help('running')));
  for (const s of active1) {
    const h = btn(s.title, () => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key }), 'link'); box.append(el('h2', '', h, el('span', 'mut small', '  ' + base(s.cwd))));
    for (const w of s.work.workflows) box.append(el('div', 'phase', el('div', 'line', el('b', 'grow cut', w.name), w.phases.length > 1 ? el('span', 'mut small num', 'phase ' + w.step + ' of ' + w.phases.length + (w.phase ? ': ' + w.phase : '')) : w.phase && el('span', 'mut small', w.phase), el('span', 'mut small num', dur(Date.now() - w.started)), el('span', 'mut small num', compact(w.tokens) + ' tok.')), w.summary && el('div', 'mut small', w.summary), el('div', 'line small mut', 'Started agents that finished: ' + w.done + ' of ' + w.agents.length), bar(w.done, w.agents.length), ...w.agents.map(a => agentRow(s, a, w.run))));
    if (s.work.agents.length) box.append(el('div', 'phase', el('b', '', 'Subagents'), ...s.work.agents.map(a => agentRow(s, a, ''))));
  }
  const rec = list.flatMap(s => s.work.recent.map(r => [s, r])).sort((a, b) => b[1].at - a[1].at).slice(0, 20), ST = { completed: 'finished', failed: 'error', stopped: 'stopped', killed: 'stopped' };
  if (rec.length) box.append(el('h2', '', 'Finished workflows, last 24 hours'), el('table', 'data', el('tr', '', ['Workflow', 'Session', 'Agents', 'Duration', 'Tokens', 'When', ''].map((t, i) => el('th', i > 1 && i < 6 ? 'r' : '', t))), rec.map(([s, r]) => el('tr', '', el('td', '', r.name), el('td', '', s.title), el('td', 'r', num(r.agents)), el('td', 'r', dur(r.ms)), el('td', 'r', r.tokens ? compact(r.tokens) : ''), el('td', 'r', ago(r.at)), el('td', r.status === 'failed' ? 'minus' : 'mut', ST[r.status] || r.status)))));
  box.append(el('p', 'small mut', 'For active ones only output tokens are counted, so the number is lower than in the Claude terminal.'));
  return box;
}
async function agentPage(v) {
  const s = S.sessions.find(s => s.key === v.key); if (!s) return null; const { messages, cut } = await api('agentMessages', { id: s.sessionId, agent: v.agent, run: v.run }), box = el('div', 'page'); box.dataset.end = '1'; if (cut) box.append(el('p', 'note', 'Only the newest ' + messages.length + ' messages are shown.'));
  for (const m of messages) box.append(el('div', 'msg ' + m.role, el('b', '', m.role === 'user' ? 'Task' : 'Agent'), m.text && md(m.text), m.tools.length ? el('div', 'mut small', 'Tools: ' + [...new Set(m.tools)].join(', ')) : null)); if (!messages.length) box.append(el('p', 'mut', 'No messages yet.')); return box;
}
function guidePage(v) {
  const t = GUIDE.find(t => t.id === v.id) || GUIDE[0], box = el('div', 'page guide'), nav = el('nav', '', GUIDE.map(x => { const b = btn(x.title, () => bus.go({ type: 'guide', id: x.id }), 'row' + (x === t ? ' on' : '')); if (x === t) b.setAttribute('aria-current', 'page'); return b; })), i = GUIDE.indexOf(t), next = GUIDE[i + 1];
  nav.setAttribute('aria-label', 'Topics'); box.append(nav, el('article', '', el('h2', '', t.title), md(keys(t.md)), next && el('p', '', btn('Next: ' + next.title, () => bus.go({ type: 'guide', id: next.id }))))); return box;
}
export const PAGES = { today: todayPage, guide: guidePage, work: workPage, agent: agentPage, project, session, schedule, stats: statsPage, settings, welcome };
export function pageHead(v) {
  if (v.type === 'agent') return [btn('‹ Running', () => bus.go({ type: 'work' }))];
  if (v.type === 'project') { const p = S.projects.find(p => p.id === v.id); if (!p) return []; const more = btn('More', e => { e.preventDefault(); menuAt(more, [['Edit', () => editProject(p)], ['Save as template', () => saveTemplate(p)], [p.done ? 'Make active again' : 'Mark as finished', () => act('projectSet', { id: p.id, done: !p.done })], ...(p.done ? [] : snoozeItems(p)), 'Careful', ['Delete project', () => { if (confirm('Delete the project “' + p.name + '” and its tasks? Folders and sessions stay on disk.')) { S.view = null; act('projectDelete', { id: p.id }); } }]]); }); return [btn('New session', () => newSession({ cwd: p.folders[0], project: p.id })), more]; }
  return [];
}
