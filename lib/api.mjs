import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Bad, HOME, needDir, text, run, inside, gone } from './util.mjs';
import { UUID, getLive, getHistory, helpers, getMessages, find, search, copyUntil } from './sessions.mjs';
import { db, save, projectOf } from './store.mjs';
import { describeAll, terms, clients, hooks, openTerm, closeTerm, input, resize, need, running, info } from './terminals.mjs';
import * as git from './git.mjs';
import * as finish from './finish.mjs';
import * as notify from './notify.mjs';
import * as clicks from './clicks.mjs';
import * as update from './update.mjs';
import { commands as bins, LINE } from './agents.mjs';
import * as review from './review.mjs';
import { asksTrust, screen } from './asks.mjs';
import * as carry from './carry.mjs';
import { work, workOf, agentFile } from './work.mjs';
import { overlaps } from './overlap.mjs';
import * as plans from './plan.mjs';
import * as files from './files.mjs';
import { commands, plan } from './commands.mjs';
import { stats } from './stats.mjs';
import { limits, statusLine } from './limits.mjs';
import { today } from './today.mjs';

const state = { restorable: db.open.filter(id => UUID.test(id)) };
const PLANS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'plans');

// list of open ones, so after a restart they can come back with one click
function remember() {
  describeAll();
  const next = [...new Set([...running().filter(t => t.kind === 'agent' && !t.agentId && t.sessionId).map(t => t.sessionId), ...state.restorable])];
  if (JSON.stringify(next) !== JSON.stringify(db.open)) { db.open = next; save(); }
}
hooks.changed = remember;

// ---------- overview ----------
function groupOf(a) {
  if (a.status === 'waiting' || a.state === 'blocked') return 'waiting';
  if (a.status === 'busy' || a.state === 'working') return 'busy';
  if (a.pid && !['done', 'failed', 'stopped'].includes(a.state)) return 'idle';
  return 'past';
}
// Codex does not report its status, so it is estimated: while it works, it keeps drawing the screen
const guess = t => t.tool !== 'claude' && Date.now() - t.lastOut < 1500 && t.lastOut - t.lastIn > 700 ? 'busy' : 'idle';

// Codex and Copilot write down when work starts and ends; old unfinished records mean the program was closed
function stateOf(h) {
  if (!h?.state) return ''; const age = Date.now() - h.updated;
  if (h.state === 'idle') return age < 4000 ? 'busy' : 'idle'; // a short pause between two steps
  return age < (h.state === 'waiting' ? 3600e3 : 600e3) ? h.state : 'idle';
}
const otherGroup = (h, t) => { const s = stateOf(h); return t ? (s && h.updated > t.created ? s : guess(t)) : s === 'busy' || s === 'waiting' ? s : 'past'; };

// shown while it lasts; without a known end, in open sessions and for a day after
const limitOf = (h, g) => h?.limit && (h.limit.until ? h.limit.until > Date.now() : g !== 'past' || Date.now() - h.updated < 864e5) ? h.limit : null;
// files changed by two active sessions; Codex keeps subagents as conversations of their own, so they are added to the main one
function sameFiles(rows, hist) {
  const up = new Map(helpers().filter(h => h.parent).map(h => [LINE[h.tool]?.id(h.file), h])), more = new Map();
  for (const h of up.values()) { let id = h.parent, n = 0; while (up.has(id) && n++ < 20) id = up.get(id).parent; more.has(id) ? more.get(id).push(h) : more.set(id, [h]); }
  return overlaps(rows.map(x => hist.get(x.sessionId)).filter(Boolean).map(h => ({ id: h.sessionId, tool: h.tool, file: h.file, cwd: h.cwd, more: more.get(h.sessionId) })));
}
async function overview(b = {}) {
  const [lv, hist] = await Promise.all([getLive(), getHistory()]);
  const rows = [], seen = new Set(), used = new Set(), agents = running().filter(t => t.kind === 'agent');
  // Codex picks its own ID, so a new session is matched by folder and time; a conversation that began before the terminal is not its own
  for (const t of agents) if (t.tool !== 'claude' && !t.sessionId) {
    const h = [...hist.values()].filter(h => h.tool === t.tool && h.cwd === t.cwd && h.updated >= t.created && (!h.start || h.start > t.created - 2000) && !agents.some(x => x.sessionId === h.sessionId)).sort((x, y) => x.updated - y.updated)[0];
    if (h) { t.sessionId = h.sessionId; if (t.meta) { Object.assign(db.sessions[h.sessionId] ||= {}, t.meta); save(); } if (t.project) { (db.sessions[h.sessionId] ||= {}).project = t.project; save(); } }
  }
  const add = (a, h) => {
    const bg = a?.kind === 'background';
    const t = agents.find(t => (a?.pid && t.pid === a.pid) || (bg && a.id && t.agentId === a.id))
      || agents.find(t => !t.agentId && h && t.sessionId === h.sessionId && !used.has(t.id));
    if (t && a?.status === 'idle') review.settle(t.id);
    if (t) { used.add(t.id); if (a?.sessionId && !bg) t.sessionId = a.sessionId; } // /clear changes the session ID
    rows.push({
      key: a?.sessionId || h?.sessionId || a?.id || 'pid-' + a?.pid, sessionId: a?.sessionId || h?.sessionId || null, tool: h?.tool || t?.tool || 'claude',
      agentId: bg ? a.id || null : null, place: h?.place || '', notes: !!h?.notes, group: a ? groupOf(a) : h && h.tool !== 'claude' ? otherGroup(h, t) : t ? guess(t) : 'past', term: t?.id || null, cwd: a?.cwd || h?.cwd || '',
      external: (!!a?.pid && !bg && !t) || (!a && !t && !!h && h.tool !== 'claude' && otherGroup(h, null) !== 'past'), background: bg, waitingFor: a?.waitingFor || null,
      title: (bg ? a.name || h?.title : h?.title || t?.title || a?.name) || 'New session', last: h?.last || '', branch: h?.branch || '',
      updated: h?.updated || a?.startedAt || 0, started: a?.startedAt || t?.created || 0,
    });
  };
  for (const a of lv.list) {
    if (a.sessionId) { if (seen.has(a.sessionId)) continue; seen.add(a.sessionId); }
    add(a, hist.get(a.sessionId));
  }
  for (const [id, h] of hist) if (!seen.has(id)) add(null, h);
  for (const t of agents) if (!used.has(t.id)) rows.push({ key: t.sessionId || t.id, sessionId: t.sessionId, tool: t.tool, agentId: t.agentId, group: guess(t), term: t.id, cwd: t.cwd,
    external: false, background: false, waitingFor: null, title: t.title, last: '', branch: '', updated: t.created, started: t.created });
  const reviews = review.list();
  for (const x of rows) {
    if (x.term && reviews.some(r => r.term === x.term)) { x.group = 'waiting'; x.waitingFor = 'review'; }
    if (x.term && !x.agentId && x.group !== 'waiting' && asksTrust(terms.get(x.term), hist.get(x.sessionId))) { x.group = 'waiting'; x.waitingFor = 'folder trust'; }
    if (waiting.has(x.sessionId)) x.moving = true;
    const m = db.sessions[x.sessionId] || {};
    Object.assign(x, { project: projectOf(x.sessionId, x.cwd) || (!x.sessionId && x.term && terms.get(x.term)?.project) || null, track: m.track || null, from: m.from || (x.term && terms.get(x.term)?.meta?.from) || null, limit: limitOf(hist.get(x.sessionId), x.group), scheduled: !!m.scheduled, copied: m.copied, pinned: !!m.pinned, archived: !!m.archived && x.group === 'past', title: m.name || x.title });
    if (x.group !== 'past' && x.tool === 'claude' && hist.get(x.sessionId)) { const w = work(hist.get(x.sessionId).file); if (w && (w.workflows.length || w.agents.length || w.recent.length)) x.work = w; }
    if (x.group !== 'past') { x.git = x.cwd ? git.summary(x.cwd) : null; if (x.git) x.branch = x.git.branch; }
    if (x.group === 'past') delete x.last;
  }
  const same = sameFiles(rows.filter(x => x.group !== 'past'), hist); for (const x of rows) if (x.group !== 'past') x.overlap = same.get(x.sessionId) || [];
  remember();
  // active ones keep their start order, so they do not jump while working; past ones by last change
  const past = x => x.group === 'past'; rows.sort((x, y) => past(x) - past(y) || (past(x) ? y.updated - x.updated : x.started - y.started));
  const live = new Set(rows.filter(r => r.group !== 'past').map(r => r.sessionId));
  state.restorable = state.restorable.filter(id => hist.has(id) && !live.has(id));
  const o = { error: lv.error, home: HOME, sessions: rows, projects: db.projects.map(p => { const s = p.plan ? plans.load(p.plan) : null; return s ? { ...p, progress: { done: s.done, total: s.total } } : p; }), reviews, limits: await limits([...hist.values(), ...helpers()]), notes: notes.filter(n => Date.now() - n.at < 3600e3), templates: db.templates, schedules: db.schedules, settings: db.settings, restorable: state.restorable.length, service: !!process.env.DISPATCHER_SERVICE, notifier: notify.can, update: update.can ? { on: db.settings.updates ?? null, version: update.VERSION, found: db.settings.updates ? update.found() : null, ...update.last() } : null, jump: jump && Date.now() - jump.at < 60e3 ? jump : null, tools: Object.keys(bins()).filter(k => bins()[k]) };
  const rev = crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex');
  return rev === b.rev ? { rev } : { rev, ...o };
}

// ---------- helpers ----------
const project = id => { const p = db.projects.find(p => p.id === id); if (!p) throw new Bad('The project no longer exists.'); return p; };
// was: what a form showed when it was opened; edits made elsewhere since then must not be lost
const changed = (was, now, what) => { if (now) for (const k of Object.keys(was || {})) if (JSON.stringify(was[k] ?? null) !== JSON.stringify(now[k] ?? null)) throw new Bad(what + ' has changed in the meantime. Close this and open it again.'); };
// sessions of phases belong to one plan; they are kept for when it is chosen again
const setPlan = (p, file) => { if (p.plan === file) return; if (p.plan) (p.planned ||= {})[p.plan] = p.phases || {}; p.phases = p.planned?.[file] || {}; if (file) p.plan = file; else delete p.plan; };
const folders = v => [...new Set((Array.isArray(v) ? v : []).map(needDir))];
const meta = id => { if (!UUID.test(id)) throw new Bad('The session has no ID yet.'); return db.sessions[id] ||= {}; };
const extra = (projectId, cwd, top) => { // other folders of the project; top: the repository a separate folder was made from, which the agent must leave alone
  const same = f => { const d = fs.realpathSync(f); return inside(d, top) || inside(top, d); };
  const dirs = (db.projects.find(p => p.id === projectId)?.folders || []).filter(f => f !== cwd && fs.existsSync(f) && !(top && same(f)));
  return dirs.flatMap(d => ['--add-dir', d]);
};
const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan'], EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
function launch(o = {}) { // checked: only known values become options; an empty one means as in Settings, “default” means none
  const c = { ...db.settings.launch, ...Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== '')) }, a = [];
  if (c.model && c.model !== 'default') { if (!/^[a-z0-9][\w.:[\]-]{0,80}$/i.test(c.model)) throw new Bad('Invalid model name.'); a.push('--model', c.model); }
  if (MODES.includes(c.mode)) a.push('--permission-mode', c.mode);
  if (EFFORTS.includes(c.effort)) a.push('--effort', c.effort);
  return a;
}
// a space in front: text that starts with a dash must not become an option
const promptArg = s => s ? [String(s).replace(/^-/, ' -')] : [];

const INSTALL = { codex: 'npm install -g @openai/codex', copilot: 'npm install -g @github/copilot', agy: 'Antigravity CLI' };
const bin = tool => { const f = Object.hasOwn(INSTALL, tool) && bins()[tool]; if (!f) throw new Bad(Object.hasOwn(INSTALL, tool) ? 'The command “' + tool + '” is not installed. To install it: ' + INSTALL[tool] : 'This conversation cannot be continued from Dispatcher.'); return f; };
const SANDBOX = ['read-only', 'workspace-write', 'danger-full-access'], APPROVAL = ['on-request', 'never', 'untrusted'];
// the codex inside the VS Code extension has no background server of its own
const noDaemon = new Map();
function alone(f) {
  if (!f.includes('/extensions/')) return [];
  if (!noDaemon.has(f)) { let ok = false; try { ok = execFileSync(f, ['--help'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).includes('--no-daemon'); } catch {} noDaemon.set(f, ok); }
  return noDaemon.get(f) ? ['--no-daemon'] : [];
}
function codexFlags() { const c = db.settings.codex || {}; return [...alone(bin('codex')), ...(c.model ? ['-m', c.model] : []), ...(SANDBOX.includes(c.sandbox) ? ['-s', c.sandbox] : []), ...(APPROVAL.includes(c.approval) ? ['-a', c.approval] : [])]; }
function otherNew(tool, prompt, p, cwd, top) {
  const f = bin(tool), dirs = extra(p?.id, cwd, top), text = promptArg(prompt), ask = text.length ? ['-i', ...text] : [];
  if (tool === 'codex') return [f, ...codexFlags(), ...(db.settings.codex?.sandbox === 'read-only' ? [] : dirs), ...text];
  return [f, ...dirs, ...ask];
}
const otherResume = h => h.tool === 'codex' ? [bin('codex'), 'resume', h.sessionId, ...codexFlags()] : h.tool === 'agy' ? [bin('agy'), '--conversation', h.sessionId] : [bin(h.tool), '--resume=' + h.sessionId];

// Claude makes its own worktree; for the others a new branch and folder are made here. Returns the folder to work in.
async function ownFolder(b, prompt) {
  const cwd = needDir(b.cwd), top = await git.top(cwd); bin(b.tool); // a missing agent must not leave a folder behind
  const words = prompt.toLowerCase().normalize('NFD').replace(/[^a-z0-9\s-]/g, '').split(/[\s-]+/).filter(Boolean).slice(0, 4).join('-').slice(0, 40);
  const { path: dir } = await git.worktreeAdd(cwd, { branch: [b.tool, words, crypto.randomBytes(3).toString('hex')].filter(Boolean).join('-') });
  const same = path.join(dir, path.relative(top, fs.realpathSync(cwd))); return { dir: fs.existsSync(same) ? same : dir, top };
}
function startNew(b) {
  const cwd = needDir(b.cwd), p = b.project ? project(b.project) : null, title = b.prompt ? b.prompt.replace(/\s+/g, ' ').slice(0, 140) : 'New session';
  if (b.tool && b.tool !== 'claude') {
    const o = openTerm({ argv: otherNew(b.tool, b.prompt, p, cwd, b.own?.top), cwd: b.own?.dir || cwd, tool: b.tool, title, rows: b.rows, cols: b.cols }), pid = p?.id || (b.own && projectOf(null, cwd)); // a separate folder is outside the project
    if (pid) terms.get(o.id).project = pid;
    return o;
  }
  const sessionId = crypto.randomUUID();
  if (p) { const m = meta(sessionId); m.project = p.id; if (p.tracks?.some(t => t.id === b.track)) m.track = b.track; save(); }
  return claude([...promptArg(b.prompt), '--session-id', sessionId, ...launch(b.launch), ...(p?.brief ? ['--append-system-prompt=' + p.brief] : []), ...(b.worktree ? [typeof b.worktree === 'string' ? '--worktree=' + b.worktree : '--worktree', ...(b.planDir ? ['--add-dir', b.planDir] : [])] : []), ...extra(p?.id, cwd)], { cwd, sessionId, title, rows: b.rows, cols: b.cols });
}

// Claude terminal; with review on, edits that need permission are shown in the panel first
function claude(args, o) {
  const line = statusLine(o.cwd); if (db.settings.review === false) return openTerm({ ...o, tool: 'claude', argv: ['claude', ...args, ...review.hookArgs(line, false)] });
  const hookKey = review.newKey();
  return openTerm({ ...o, tool: 'claude', hookKey, env: review.hookEnv(hookKey), argv: ['claude', ...args, ...review.hookArgs(line)] });
}

// ---------- schedule ----------
const hhmm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const dayKey = d => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
// slot key: the same slot never runs twice; interval tasks run on round times (:00, :15, ...)
export function slot(s, d) {
  if (!s.enabled || !s.days.includes(d.getDay())) return null;
  return (s.every ? (d.getHours() * 60 + d.getMinutes()) % s.every === 0 : s.time === hhmm(d)) ? dayKey(d) + ' ' + hhmm(d) : null;
}
// folders left by earlier runs of a task: an empty one is removed, one with results stays until the user finishes it
const KEEP = 10;
async function tidy(s) {
  const { worktrees: all } = await git.worktrees(s.cwd), left = [], { unsure } = await getLive();
  for (const name of s.trees || []) {
    const w = all.find(w => !w.main && path.basename(w.path) === name); if (!w || w.missing) continue;
    const { mine, open } = await around({ path: w.path, main: all[0].path, others: all.filter(x => x !== w).map(x => x.path) }), used = unsure || mine.length || open.length;
    if (!used && await finish.empty(all[0].path, w).catch(() => false)) try { await finish.unlock(all[0].path, w, gone); await finish.drop(all[0].path, w); continue; } catch (e) { console.error('schedule', e.message); }
    left.push(name);
  }
  s.trees = left; if (left.length >= KEEP) throw new Bad('results of ' + left.length + ' earlier runs are waiting in separate worktrees. Finish or remove them: panel, Worktrees.');
  const words = s.prompt.toLowerCase().normalize('NFD').replace(/[^a-z0-9\s-]/g, '').split(/[\s-]+/).filter(Boolean).slice(0, 4).join('-').slice(0, 40), name = ['task', words, crypto.randomBytes(3).toString('hex')].filter(Boolean).join('-');
  s.trees.push(name); return name;
}
// an agent that refuses to start is gone within seconds, and nobody may be looking at its terminal then
async function early(s, t) {
  for (let i = 0; i < 40 && t.exit === null; i++) await new Promise(ok => setTimeout(ok, 500).unref());
  if (!t.exit || !terms.has(t.id) || s.termId !== t.id) return; // still running, ended well, or closed by the user
  const said = screen(Buffer.concat(t.chunks).toString(), t.rows, t.cols).map(l => l.trim()).filter(Boolean).slice(-4).join(' ').slice(0, 300);
  s.lastError = /trust/i.test(said) && /accept|dialog/i.test(said) ? 'Claude was not yet allowed to work in this folder. Open a session in it once, answer the question about trust, then run the task again.' : said || 'the agent ended at once (code ' + t.exit + ').';
  note('The scheduled task “' + s.prompt.replace(/\s+/g, ' ').slice(0, 60) + '” did not start: ' + s.lastError); save();
}
async function runSchedule(s, now) {
  s.lastError = null;
  try {
    const old = s.every && s.termId && terms.get(s.termId);
    if (old) { // interval tasks reuse one place, otherwise terminals would pile up
      const runs = old.exit === null, lv = runs && await getLive();
      if (runs && (lv.error || lv.list.find(a => a.pid === old.pid)?.status !== 'idle')) throw new Bad('the previous session has not finished yet.');
      closeTerm(old); if (runs && s.worktree) for (let i = 0; i < 80 && old.pid && !gone(old.pid); i++) await new Promise(ok => setTimeout(ok, 100));
    }
    const worktree = s.worktree ? await tidy(s) : null;
    const o = startNew({ cwd: s.cwd, worktree, project: db.projects.some(p => p.id === s.project) ? s.project : null, prompt: s.prompt, launch: s.launch });
    s.termId = o.id; early(s, terms.get(o.id)); s.lastRun = +now; if (o.sessionId) meta(o.sessionId).scheduled = true;
  } catch (e) { s.lastError = e.message; }
  save();
}
export async function tick() {
  const now = new Date();
  for (const s of [...db.schedules]) { const k = slot(s, now); if (!k || s.lastSlot === k) continue; s.lastSlot = k; save(); await runSchedule(s, now); }
}
setInterval(() => tick().catch(console.error), 15000).unref();

// Moving a session from another terminal: ask that Claude to quit, wait until it is gone, resume here.
// Only an idle session in a real terminal, with nothing running in the background; never a forced kill.
async function movable(id) {
  const h = UUID.test(id) && await find(id); if (!h || h.tool !== 'claude') throw new Bad('Session not found.');
  const lv = await getLive(true); if (lv.error) throw new Bad('It is not known what the session is doing now. Try again in a moment.');
  const a = lv.list.find(a => a.sessionId === id && a.pid && a.kind !== 'background'); if (!a) throw new Bad('The session is no longer open in another terminal. Click “Continue here”.');
  if (running().some(t => t.pid === a.pid)) throw new Bad('The session is already open here.');
  if (a.status !== 'idle') throw new Bad(a.status === 'waiting' ? 'The session is waiting for your answer. Answer it in its own terminal first.' : 'The session is still working. Wait until it finishes, then try again.');
  const w = await workOf(h.file); if (w.workflows.length || w.agents.some(x => Date.now() - x.updated < 180e3)) throw new Bad('A workflow or subagents are still running in the session. Wait until they finish.');
  const ps = (await run('/bin/ps', ['-axo', 'pid=,ppid=,tty=,command='])).split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], tty: m[3], cmd: m[4] })), me = ps.find(p => p.pid === a.pid);
  if (!me || !/claude/i.test(me.cmd)) throw new Bad('The process of the session was not found.');
  if (/^\?+$/.test(me.tty)) throw new Bad('This session is open in an app, not in a terminal. Close it there, then click “Continue here”.');
  // shells started by Claude are commands it left running, for example a dev server or a tunnel
  const left = ps.filter(p => p.ppid === a.pid && /shell-snapshots\/|\beval '/.test(p.cmd)).map(p => (/eval '([\s\S]*?)'(?: |$)/.exec(p.cmd)?.[1] || p.cmd).slice(0, 160));
  return { h, pid: a.pid, left };
}

// "move when done": waits until the session has been idle for a while; anything unusual is reported, not forced
const waiting = new Map(), notes = [];
const note = text => { notes.push({ id: crypto.randomUUID(), at: Date.now(), text }); if (notes.length > 20) notes.shift(); };
async function moveWaiting() {
  if ((await getLive()).error) return; // not known now, so it waits
  for (const [id, w] of [...waiting]) {
    const h = await find(id), name = db.sessions[id]?.name || h?.title || 'Session', live = (await getLive()).list.find(a => a.sessionId === id && a.pid);
    if (!live) { waiting.delete(id); note('“' + name + '” was closed in the meantime. Find it in past sessions and click “Continue here”.'); continue; }
    if (live.status !== 'idle') { w.idle = 0; continue; }
    w.idle ||= Date.now(); if (Date.now() - w.idle < 20000) continue;
    let m; try { m = await movable(id); } catch (e) { if (/workflow|working|waiting/.test(e.message)) { w.idle = 0; continue; } waiting.delete(id); note('“' + name + '” was not moved: ' + e.message); continue; }
    waiting.delete(id); if (m.left.length) { note('“' + name + '” finished, but was not moved because this was started from it: ' + m.left.join(', ') + '. Move it by hand.'); continue; }
    try { await API.move({ id, ...w.size }); note('“' + name + '” finished and was moved here.'); } catch (e) { note('“' + name + '” was not moved: ' + e.message); }
  }
}
let moving = false; setInterval(() => { if (moving || !waiting.size) return; moving = true; moveWaiting().catch(console.error).finally(() => { moving = false; }); }, 4000).unref();

// sessions and terminals around a worktree, and the reason why it cannot be removed now
async function around(o) {
  const { sessions } = await overview(), { unsure } = await getLive(), here = c => !!c && finish.inTree(c, o.path, o.others), open = sessions.filter(s => s.group !== 'past' && here(s.cwd)), mine = running().filter(t => here(t.cwd) || open.some(s => s.term === t.id)), name = s => '“' + s.title.slice(0, 60) + '”';
  const outside = open.find(s => !s.term), works = open.find(s => s.group !== 'idle' || s.work?.workflows.length || s.work?.agents.length), other = mine.find(t => t.kind !== 'agent'), lock = finish.holder(o);
  const block = works ? (works.group === 'waiting' ? 'A session in this folder waits for your answer: ' : 'A session in this folder is still working: ') + name(works) + '.' : outside ? 'A session in this folder is open in another terminal: ' + name(outside) + '. Close it there first.' : other ? 'A terminal or command is still running in this folder: ' + name(other) + '. Close it first.' : lock < 0 || (lock && !gone(lock) && !mine.some(t => t.pid === lock)) ? 'This worktree is locked' + (o.lock ? ': ' + o.lock : '') + '.' : unsure ? UNSURE : '';
  return { block, mine, open, sessions: open.map(s => s.title), busy: sessions.filter(s => s.group === 'busy' && s.cwd && finish.inTree(s.cwd, o.main, [o.path, ...o.others])).map(s => s.title) };
}
const UNSURE = 'Claude does not say which sessions are open, so one may be working in this folder. Try again in a moment, or run “claude update”.', latest = new Map();
export const API = {
  overview,
  messages: async b => { const messages = UUID.test(b.id) ? await getMessages(b.id) : []; return { messages, cut: !!messages.cut }; },
  async agentMessages(b) { const h = UUID.test(b.id) && await find(b.id), f = h && h.tool === 'claude' && await agentFile(h.file, String(b.agent), b.run ? String(b.run) : ''); if (!f) throw new Bad('Agent not found.'); const messages = await getMessages(null, f); return { messages, cut: !!messages.cut }; },
  // types a request into an open Claude session, exactly as the user would
  async research(b) {
    const t = need(b.id), q = text(b.question, 8000, 'Write what to research.'); if (t.tool !== 'claude' || t.exit !== null) throw new Bad('This works only in an open Claude session.');
    const lv = await getLive(true), a = !lv.error && lv.list.find(a => a.pid === t.pid || (t.agentId && a.id === t.agentId)); if (!a) throw new Bad('The session is not ready yet.');
    if (a.status === 'waiting' || a.state === 'blocked' || asksTrust(t, null, Infinity) || review.list().some(r => r.term === t.id)) throw new Bad('The session is waiting for your answer. Answer it first, then try again.');
    const how = b.deep ? 'general-purpose' : 'Explore', msg = `Start a subagent (${how}) in the background to research the following, and continue with what you are doing. The subagent changes nothing. When it finishes, briefly tell me what it found, in the language of the question.\n\n${q}`;
    input(t, '\x1b[200~' + msg.replace(/\x1b/g, '') + '\x1b[201~'); setTimeout(() => input(t, '\r'), 350); return {};
  },
  async search(b) { // who: the window; a newer search ends only its own older one
    const q = String(b.q || '').trim(), who = String(b.who || crypto.randomUUID()), me = {}; latest.set(who, me);
    try { return { results: q.length < 2 ? [] : await search(q, () => latest.get(who) !== me) }; } finally { if (latest.get(who) === me) latest.delete(who); }
  },
  stats,
  async today(b) { const o = await overview(); return today(b.day, o.sessions, db.projects, { error: o.error }); },
  // continue in another agent: first a preview, then exactly what was shown
  async carryPreview(b) {
    const h = UUID.test(b.id) && await find(b.id); if (!h) throw new Bad('Session not found.'); needDir(h.cwd);
    if (b.to !== 'claude') bin(b.to);
    const a = h.tool === 'claude' && (await getLive(true)).list.find(a => a.sessionId === h.sessionId && a.pid);
    if (a ? a.status === 'busy' : h.tool !== 'claude' && stateOf(h) === 'busy') throw new Bad('The session is still working. Wait until it finishes, then try again.');
    return carry.prepare({ ...h, title: db.sessions[h.sessionId]?.name || h.title }, b.to, b.size);
  },
  async carry(b) {
    const first = typeof b.prompt === 'string' ? b.prompt.trim().slice(0, 20000) : '', r = carry.take(b.prep), cwd = needDir(r.cwd), pid = projectOf(r.from, r.cwd), old = db.sessions[r.from] || {};
    const note = { name: r.title, from: { id: r.from, tool: r.tool }, ...(pid ? { project: pid } : {}), ...(old.track ? { track: old.track } : {}) };
    if (r.to === 'agy') { // picks its own ID, so the details are attached when its record appears
      const f = bin('agy'), k = carry.toFile(r), o = openTerm({ argv: [f, '--add-dir', k.dir, ...extra(pid, cwd), '-i', carry.firstAsk(k.file, first)], cwd, tool: 'agy', title: r.title, rows: b.rows, cols: b.cols });
      terms.get(o.id).meta = note; return o;
    }
    const id = r.to === 'claude' ? carry.toClaude(r) : await carry.toCodex(r, bin('codex')); Object.assign(meta(id), note); save();
    const o = { cwd, sessionId: id, title: r.title, rows: b.rows, cols: b.cols };
    return r.to === 'claude' ? claude([...promptArg(first), '--resume', id, ...extra(pid, cwd)], o) : openTerm({ ...o, tool: 'codex', argv: [...otherResume({ tool: 'codex', sessionId: id }), ...promptArg(first)] });
  },
  async open(b) {
    const size = { rows: b.rows, cols: b.cols };
    if (b.mode === 'new') {
      const p = b.project ? project(b.project) : null, todo = p && b.todo ? p.todos.find(t => t.id === b.todo) : null;
      const prompt = todo ? todo.text : typeof b.prompt === 'string' ? b.prompt.trim().slice(0, 20000) : '';
      const o = startNew({ ...b, prompt, own: b.worktree && b.tool && b.tool !== 'claude' ? await ownFolder(b, prompt) : null });
      if (todo && o.sessionId) { todo.sessionId = o.sessionId; save(); }
      return o;
    }
    if (b.mode === 'shell') { const cwd = needDir(b.cwd); return openTerm({ argv: [process.env.SHELL || '/bin/sh', '-l'], cwd, kind: 'shell', title: 'Terminal', ...size }); }
    if (b.mode === 'attach') {
      const a = (await getLive()).list.find(a => a.kind === 'background' && a.id === b.id);
      if (!a || !/^\w[\w-]*$/.test(a.id)) throw new Bad('Background session not found.');
      const old = running().find(t => t.agentId === a.id);
      return old ? info(old) : openTerm({ argv: ['claude', 'attach', a.id], cwd: needDir(fs.existsSync(a.cwd) ? a.cwd : HOME), tool: 'claude', sessionId: a.sessionId || null, agentId: a.id, title: a.name || 'Background session', ...size });
    }
    if (b.mode !== 'resume' && b.mode !== 'fork') throw new Bad('Unknown action.');
    const h = UUID.test(b.id) && await find(b.id);
    if (!h) throw new Bad('Session not found.');
    const cwd = needDir(h.cwd), pid = projectOf(h.sessionId, h.cwd);
    if (b.mode === 'fork') {
      if (h.tool !== 'claude') throw new Bad('Copying works only for Claude sessions.');
      const sessionId = crypto.randomUUID();
      const m = meta(sessionId); m.copied = Date.now(); if (pid) m.project = pid; save();
      return claude(['--resume', h.sessionId, '--fork-session', '--session-id', sessionId, ...extra(pid, cwd)], { cwd, sessionId, title: 'Copy: ' + h.title, ...size });
    }
    const old = running().find(t => t.kind === 'agent' && t.sessionId === h.sessionId);
    if (old) return info(old);
    if (h.tool !== 'claude') { if (otherGroup(h, null) !== 'past') throw new Bad('This conversation is running somewhere else right now. Wait until it finishes.'); return openTerm({ argv: otherResume(h), cwd, tool: h.tool, sessionId: h.sessionId, title: h.title, ...size }); }
    // two processes on the same conversation would damage it
    const { list } = await getLive(), late = running().find(t => t.kind === 'agent' && t.sessionId === h.sessionId); if (late) return info(late); // opened by another request while this one waited
    if (list.some(a => a.sessionId === h.sessionId && a.pid)) throw new Bad('The session is already open in another terminal.');
    return claude(['--resume', h.sessionId, ...extra(pid, cwd)], { cwd, sessionId: h.sessionId, title: h.title, ...size });
  },
  async copyAt(b) { // continue from an earlier answer, the original stays as it is
    if (!UUID.test(b.id) || !UUID.test(b.uuid)) throw new Bad('Message not found.');
    const newId = crypto.randomUUID(), h = await copyUntil(b.id, b.uuid, newId); if (!h) throw new Bad('A copy can be made only from an answer of Claude.');
    const pid = projectOf(h.sessionId, h.cwd), m = meta(newId); m.copied = Date.now(); if (pid) m.project = pid; m.name = ('Copy: ' + (db.sessions[h.sessionId]?.name || h.title)).slice(0, 140); save();
    return claude(['--resume', newId, ...extra(pid, needDir(h.cwd))], { cwd: needDir(h.cwd), sessionId: newId, title: m.name, rows: b.rows, cols: b.cols });
  },
  openApp(b) { if (process.platform !== 'darwin') throw new Bad('Works only on a Mac.'); return run('/usr/bin/open', ['-a', 'Antigravity', ...(b.cwd ? [needDir(b.cwd)] : [])]).then(() => ({}), () => { throw new Bad('Antigravity was not found.'); }); },
  async restore(b) {
    const errors = [];
    for (const id of [...state.restorable]) try { await API.open({ mode: 'resume', id, rows: b.rows, cols: b.cols }); } catch (e) { errors.push(e.message); }
    state.restorable = []; remember();
    if (errors.length) throw new Bad('Some sessions were not reopened: ' + errors[0]);
    return {};
  },
  async moveLater(b) {
    if (b.cancel) { waiting.delete(b.id); return {}; }
    if (!UUID.test(b.id) || !(await getLive()).list.some(a => a.sessionId === b.id && a.pid)) throw new Bad('The session is no longer open in another terminal.');
    waiting.set(b.id, { idle: 0, size: { rows: b.rows, cols: b.cols } }); return {};
  },
  moveCheck: async b => { const { left } = await movable(b.id); return { left }; },
  async move(b) {
    const { h, pid } = await movable(b.id); needDir(h.cwd); process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 60 && !gone(pid); i++) await new Promise(r => setTimeout(r, 200));
    if (!gone(pid)) throw new Bad('The session did not close. Type /exit in its terminal, then click “Continue here”.');
    await getLive(true); return API.open({ mode: 'resume', id: b.id, rows: b.rows, cols: b.cols });
  },
  forget: () => { state.restorable = []; remember(); return {}; },
  input: b => { input(need(b.id), String(b.d)); return {}; },
  resize: b => { resize(need(b.id), b.rows, b.cols); return {}; },
  close: b => { closeTerm(need(b.id)); return {}; },

  session(b) {
    const m = meta(b.id);
    if ('name' in b) { const n = String(b.name || '').trim().slice(0, 140); if (n) m.name = n; else delete m.name; }
    for (const k of ['pinned', 'archived']) if (k in b) { if (b[k]) m[k] = true; else delete m[k]; }
    if ('project' in b) { m.project = b.project ? project(b.project).id : null; delete m.track; }
    if ('track' in b) { if (b.track) m.track = String(b.track); else delete m.track; }
    save(); return {};
  },
  projectSave(b) {
    let p = b.id ? project(b.id) : null; const keep = k => p && b[k] === undefined; // a form sends only the fields that were edited
    changed(b.was, p && { name: p.name, folders: p.folders, brief: p.brief || '', tracks: (p.tracks || []).map(t => t.name) }, 'The project');
    const name = keep('name') ? p.name : text(b.name, 80, 'Write a project name.'), dirs = keep('folders') ? p.folders : folders(b.folders), brief = keep('brief') ? p.brief || '' : String(b.brief || '').trim().slice(0, 20000);
    const tpl = !p && b.template ? db.templates.find(t => t.id === b.template) : null;
    if (!p) db.projects.push(p = { id: crypto.randomUUID(), done: false, todos: (tpl?.todos || []).map(text => ({ id: crypto.randomUUID(), text, done: false, sessionId: null })) });
    const old = p.tracks || [], tracks = keep('tracks') ? old.map(t => t.name) : [...new Set((b.tracks || []).map(t => String(t).trim().slice(0, 60)).filter(Boolean).concat(tpl?.tracks || []))];
    // sessions belong to the ID of a track; as many new names as missing ones means that they were renamed, in the same order
    const missing = old.filter(t => !tracks.includes(t.name)), added = tracks.filter(n => !old.some(t => t.name === n)), renamed = missing.length === added.length;
    p.tracks = tracks.map(n => old.find(t => t.name === n) || (renamed ? { ...missing[added.indexOf(n)], name: n } : { id: crypto.randomUUID(), name: n }));
    Object.assign(p, { name, folders: dirs, brief }); save(); return { id: p.id };
  },
  templateSave(b) {
    const p = project(b.project), name = text(b.name, 80, 'Write a template name.');
    db.templates = [...db.templates.filter(t => t.name !== name), { id: crypto.randomUUID(), name, tracks: (p.tracks || []).map(t => t.name), todos: b.todos ? p.todos.map(t => t.text) : [] }];
    save(); return {};
  },
  templateDelete(b) { db.templates = db.templates.filter(t => t.id !== b.id); save(); return {}; },
  projectSet(b) { const p = project(b.id); if ('done' in b) p.done = !!b.done; if ('snooze' in b) p.snooze = Number(b.snooze) || 0; save(); return {}; },
  projectDelete: b => { const p = project(b.id); db.projects = db.projects.filter(x => x !== p); save(); return {}; },
  planGet(b) { const p = project(b.project), s = p.plan ? plans.load(p.plan) : null; return { file: p.plan || null, missing: !!p.plan && !s, suggest: p.folders.flatMap(f => ['PLAN.md', 'ROADMAP.md', 'TODO.md', 'docs/PLAN.md', 'docs/ROADMAP.md'].map(n => path.join(f, n))).filter(f => plans.load(f)?.total), phases: s?.phases.map(x => ({ ...x, sessionId: p.phases?.[x.key] || null })) || [] }; },
  planSet(b) {
    const p = project(b.project); if (!b.file && !b.create) { setPlan(p); save(); return {}; }
    const file = plans.locate(p, b.file, { create: !!b.create });
    if (b.create) try { fs.writeFileSync(file, plans.TEMPLATE(p.name), { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; throw new Bad('The file already exists. Choose it instead of creating a new one.'); }
    setPlan(p, file); save(); return { file };
  },
  planMake(b) { const p = project(b.project), file = plans.locate(p, b.file, { create: true }), goal = text(b.goal, 20000, 'Write what you want to achieve.'); if (fs.existsSync(file)) throw new Bad('The file already exists. Choose another name or the existing plan.'); const o = startNew({ ...b, cwd: p.folders[0], prompt: plans.makePrompt(file, goal) }); setPlan(p, file); save(); return o; },
  planTick(b) { const p = project(b.project); if (!p.plan || !plans.load(p.plan)) throw new Bad('The plan no longer exists.'); plans.tick(plans.locate(p, p.plan), b); return {}; },
  planPrompt(b) { const p = project(b.project), ph = plans.load(p.plan)?.phases.find(x => x.key === b.key); if (!ph) throw new Bad('The phase is no longer in the plan.'); return { prompt: plans.phasePrompt(p.plan, ph) }; },
  planRun(b) {
    const p = project(b.project); if (!plans.load(p.plan)?.phases.some(x => x.key === b.key)) throw new Bad('The phase is no longer in the plan.');
    const o = startNew({ ...b, prompt: text(b.prompt, 20000, 'Write a prompt.'), planDir: path.dirname(p.plan) }); (p.phases ||= {})[b.key] = o.sessionId; if (o.sessionId) meta(o.sessionId).name = b.key; save(); return o;
  },
  todo(b) {
    const p = project(b.project);
    if (b.op === 'add') p.todos.push({ id: crypto.randomUUID(), text: text(b.text, 4000, 'Write a task.'), done: false, sessionId: null });
    else {
      const t = p.todos.find(t => t.id === b.id); if (!t) throw new Bad('The task no longer exists.');
      if (b.op === 'done') t.done = !!b.done; else if (b.op === 'delete') p.todos = p.todos.filter(x => x !== t);
    }
    save(); return {};
  },
  async scheduleSave(b) {
    const days = [...new Set((b.days || []).map(Number))].filter(d => d >= 0 && d <= 6);
    if (!days.length) throw new Bad('Choose at least one day.');
    const every = [15, 30, 60].includes(+b.every) ? +b.every : 0;
    if (!every && !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) throw new Bad('Write the time as HH:MM.');
    launch(b.launch);
    const v = { prompt: text(b.prompt, 20000, 'Write what Claude should do.'), cwd: needDir(b.cwd), project: b.project ? project(b.project).id : null, days, every, time: every ? '' : b.time, launch: b.launch || {}, worktree: !!b.worktree };
    if (v.worktree) await git.top(v.cwd); // says so when it is not a git repository
    const s = b.id && db.schedules.find(s => s.id === b.id); if (b.id && !s) throw new Bad('The scheduled task no longer exists.'); changed(b.was, s, 'The scheduled task');
    if (s) Object.assign(s, v); else db.schedules.push({ id: crypto.randomUUID(), enabled: true, ...v }); // names of the folders stay in s.trees
    save(); return {};
  },
  async scheduleRun(b) { const s = db.schedules.find(s => s.id === b.id); if (!s) throw new Bad('The scheduled task no longer exists.'); await runSchedule(s, new Date()); if (s.lastError) throw new Bad('Not started: ' + s.lastError); return { term: s.termId }; },
  scheduleSet(b) {
    const s = db.schedules.find(s => s.id === b.id); if (!s) throw new Bad('The scheduled task no longer exists.');
    if (b.remove) db.schedules = db.schedules.filter(x => x !== s); else s.enabled = !!b.enabled;
    save(); return {};
  },
  settingSet(b) { // one setting, so a window does not bring back what another one changed
    const o = structuredClone(db.settings), [k, sub] = String(b.key).split('.'), v = b.value;
    if (['launch.model', 'launch.mode', 'launch.effort', 'codex.model', 'codex.sandbox', 'codex.approval'].includes(b.key)) o[k] = { ...o[k], [sub]: String(v ?? '') };
    else if (k === 'show' && sub) o.off = [...(o.off || []).filter(t => t !== sub), ...(v === false ? [sub] : [])]; else if (['review', 'reopen', 'notify'].includes(b.key)) o[k] = v; else throw new Bad('Unknown setting.');
    return API.settings(o);
  },
  settings(b) { launch(b.launch); const c = b.codex || {}; if (c.model && !/^[a-z0-9][\w.:/-]{0,80}$/i.test(c.model)) throw new Bad('Invalid model name.'); db.settings = { codex: { model: c.model || '', sandbox: SANDBOX.includes(c.sandbox) ? c.sandbox : '', approval: APPROVAL.includes(c.approval) ? c.approval : '' }, off: (b.off || []).filter(t => ['codex', 'copilot', 'copilotchat', 'agy', 'antigravity'].includes(t)), review: b.review !== false, reopen: b.reopen !== false, notify: b.notify === 'app' ? 'app' : b.notify !== false, updates: db.settings.updates, launch: { model: b.launch?.model || '', mode: MODES.includes(b.launch?.mode) ? b.launch.mode : '', effort: EFFORTS.includes(b.launch?.effort) ? b.launch.effort : '' } }; save(); return {}; },

  reviewGet: b => review.show(b.id),
  reviewDecide: b => review.decide(b),

  gitStatus: b => git.status(b.cwd),
  gitDiff: async b => ({ diff: await git.diff(b.cwd, b.path, b.side) }),
  gitAct: b => git.act(b.cwd, b),
  gitLog: b => git.log(b.cwd, b.limit),
  gitShow: async b => ({ text: await git.show(b.cwd, String(b.hash)) }),
  async gitRemote(b) { // in a terminal, so the output is visible and git can ask for sign-in
    if (!['push', 'pull', 'fetch'].includes(b.op)) throw new Bad('Unknown action.');
    const s = await git.status(b.cwd), args = b.op === 'push' && !s.upstream ? ['push', '-u', 'origin', s.branch] : b.op === 'pull' ? ['pull', '--ff-only'] : [b.op];
    if (b.op === 'push' && !s.branch) throw new Bad('You are not on any branch.');
    return openTerm({ argv: ['git', ...args], cwd: s.root, kind: 'cmd', cmdKey: 'git:' + b.op, title: 'git ' + b.op, rows: b.rows, cols: b.cols });
  },
  async worktrees(b) { const o = await git.worktrees(b.cwd); return { ...o, setup: db.worktreeSetup[o.worktrees[0].path] || '' }; },
  async worktreeAdd(b) {
    const main = (await git.worktrees(b.cwd)).worktrees[0].path, setup = String(b.setup || '').trim().slice(0, 2000);
    if (setup) db.worktreeSetup[main] = setup; else delete db.worktreeSetup[main]; save();
    const o = await git.worktreeAdd(b.cwd, b);
    if (setup) o.term = openTerm({ argv: [process.env.SHELL || '/bin/sh', '-lc', setup], cwd: o.path, kind: 'cmd', cmdKey: 'setup', title: 'setup', rows: b.rows, cols: b.cols });
    return o;
  },
  // what finishing would do; sessions: open in that folder, busy: working in the main folder
  async finishLook(b) { const o = await finish.look(needDir(b.cwd), b.path), { mine, open, ...x } = await around(o); return { ...o, others: undefined, ...x }; },
  async finish(b) {
    const o = await finish.look(needDir(b.cwd), b.path);
    if (b.remove) { const { block } = await around(o); if (block) throw new Bad(block); }
    if (b.seen !== o.seen) throw new Bad('The files have changed in the meantime. Close this and look again.');
    await finish.merge(o, b.message); const text = 'Merged into ' + o.into + '.'; if (!b.remove) return { text };
    try { // the work is merged, so from here on nothing can be lost; what does not succeed is only reported
      const { block, mine } = await around(o); if (block) throw new Bad(block);
      for (const t of mine) closeTerm(t); for (let i = 0; i < 80 && mine.some(t => t.pid && !gone(t.pid)); i++) await new Promise(ok => setTimeout(ok, 100));
      await finish.unlock(o.main, o, gone); await finish.remove(o); return { text: text + ' The folder and the branch ' + o.branch + ' are removed.', removed: true };
    } catch (e) { return { text: text + ' The folder was not fully removed: ' + e.message }; }
  },
  // the answer to the question whether to look for new versions; saying yes looks at once
  async updates(b) { if (!update.can) throw new Bad('This copy cannot look for new versions.'); db.settings.updates = !!b.on; save(); if (b.on) await update.check(); return {}; },
  updateRun(b) { // in a terminal, which also survives the restart at the end
    const env = process.env.PORT ? { PORT: process.env.PORT } : {}; return openTerm({ argv: ['/bin/sh', path.join(update.DIR, 'install.sh'), '--update'], cwd: update.DIR, env, kind: 'cmd', cmdKey: 'update', title: 'Update Dispatcher', rows: b.rows, cols: b.cols });
  },
  // the first one stays open longer, so macOS has time to ask whether to allow them
  async notifySetup() { if (!notify.can) throw new Bad('This works only on macOS.'); await clicks.build(ICON); if (!await clicks.show('Dispatcher', 'Notifications are on. Send a test in Settings to try a click.', 80)) throw new Bad('macOS did not start the notification.'); return {}; },
  async notifyTest() { if (!await tell('Dispatcher', 'This is how a notification looks when the window is closed.')) throw new Bad('macOS did not accept the notification.'); return {}; },
  worktreeRemove: async b => {
    if (running().some(t => t.cwd === b.path || t.cwd.startsWith(b.path + '/')) || (await getLive()).list.some(a => a.pid && (a.cwd === b.path || a.cwd?.startsWith(b.path + '/')))) throw new Bad('A session is open in this worktree. Close it first.');
    if ((await getLive()).unsure) throw new Bad(UNSURE);
    const all = (await git.worktrees(b.cwd)).worktrees, w = all.find(w => w.path === b.path), main = all[0].path;
    if (w && !w.main && !w.missing) await finish.unlock(main, w, gone);
    await git.worktreeRemove(b.cwd, b); if (b.branch && w?.branch) await git.act(main, { op: 'branchDelete', branch: w.branch }); return {};
  },

  fileList: async b => ({ entries: await files.list(b.root, b.path) }),
  fileNames: async b => ({ names: await files.names(b.root) }),
  fileRead: b => files.read(b.root, b.path),
  fileWrite: b => files.write(b.root, b.path, b.text, b.mtime),
  // a path from the terminal: relative to the folder of the session, or absolute inside it
  fileFind(b) {
    const root = needDir(b.root), p = path.resolve(root, String(b.path).replace(/^~(?=\/)/, HOME));
    const rel = path.relative(root, p); if (rel.startsWith('..') || !fs.statSync(p, { throwIfNoEntry: false })?.isFile()) return { path: null };
    return { path: rel };
  },
  claudeFiles(b) { // instructions and memory that Claude reads for this folder
    const conf = path.dirname(PLANS), cwd = needDir(b.cwd), mem = path.join(conf, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), 'memory'), is = p => fs.statSync(p, { throwIfNoEntry: false })?.isFile();
    const list = [[conf, 'CLAUDE.md', 'For all projects'], [cwd, 'CLAUDE.md', 'This project'], [cwd, '.claude/CLAUDE.md', 'This project (.claude)'], [cwd, 'CLAUDE.local.md', 'This project, only for you'], [cwd, 'AGENTS.md', 'AGENTS.md']].filter(([r, p]) => is(path.join(r, p)));
    const memory = fs.existsSync(mem) ? fs.readdirSync(mem).filter(f => f.endsWith('.md')).sort().slice(0, 60).map(f => [mem, f, f.replace(/\.md$/, '')]) : [];
    return { list, memory };
  },
  plans: async () => ({ root: PLANS, plans: fs.existsSync(PLANS) ? fs.readdirSync(PLANS).filter(f => f.endsWith('.md')).map(f => ({ name: f, at: fs.statSync(path.join(PLANS, f)).mtimeMs })).sort((a, b) => b.at - a.at).slice(0, 200) : [] }),

  commands: b => { const { list, errors } = commands(b.cwd); return { errors, list: list.map(({ key, label, source, detail, deps }) => ({ key, label, source, detail: detail || deps.map(d => d.slice(5)).join(', ') })) }; },
  commandRun(b) {
    const out = [];
    for (const s of plan(b.cwd, b.key)) {
      const old = [...terms.values()].find(t => t.kind === 'cmd' && t.cmdKey === s.key && t.cwd === s.cwd);
      if (old && old.exit === null && !b.restart) { out.push(info(old)); continue; }
      if (old) closeTerm(old);
      out.push(openTerm({ ...s, kind: 'cmd', cmdKey: s.key, title: s.label, rows: b.rows, cols: b.cols }));
    }
    return { terms: out };
  },
};

// Sessions that were open but have no process any more, for example after the Mac restarted.
// Resuming only opens the conversation; Claude does nothing until asked.
export async function reopen() {
  if (db.settings.reopen === false || !state.restorable.length) return;
  await getHistory(); await API.restore({}).catch(e => console.error(e.message));
}
// through the small app when it is turned on; anything wrong with it falls back to the plain way
const ICON = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/icon-512.png'); let jump = null, told = [];
async function tell(title, body, key = null) {
  if (!notify.can) return false; if (db.settings.notify === 'app') try { await clicks.build(ICON); if (await clicks.show(title, body)) { told = [...told, { key, at: Date.now() }].slice(-200); return true; } } catch (e) { console.error('notification', e.message); }
  return notify.send(title, body);
}
// a click opens the window and, when it is about a session, that session; an open window gets it with the next overview
export function onClick(open) { if (notify.can) clicks.listen(async () => { const at = Date.now(), rows = await Promise.race([overview().then(o => o.sessions, () => []), new Promise(ok => setTimeout(ok, 2500, []))]); jump = { id: crypto.randomUUID(), at, ...clicks.about(told, at, k => rows.some(s => s.key === k && s.group === 'waiting')) }; open(); }); }
// while no window is open, the server itself says that a session waits or is done
const step = notify.watcher({ look: overview, send: tell, away: () => !clients.size, on: () => notify.can && db.settings.notify !== false }); let stepping = false;
setInterval(() => { if (stepping) return; stepping = true; step().catch(console.error).finally(() => { stepping = false; }); }, 5000).unref();
setInterval(() => { if (update.can && db.settings.updates && update.due()) update.check(); }, 600e3).unref();
