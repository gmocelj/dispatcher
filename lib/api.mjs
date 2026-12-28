import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Bad, HOME, needDir, text, run } from './util.mjs';
import { UUID, getLive, getHistory, getMessages, find, search, copyUntil } from './sessions.mjs';
import { db, save, projectOf } from './store.mjs';
import { describeAll, terms, clients, hooks, openTerm, closeTerm, input, resize, need, running, info } from './terminals.mjs';
import * as git from './git.mjs';
import { commands as bins } from './agents.mjs';
import * as review from './review.mjs';
import * as carry from './carry.mjs';
import { work, workOf, agentFile } from './work.mjs';
import * as plans from './plan.mjs';
import * as files from './files.mjs';
import { commands, plan } from './commands.mjs';
import { stats } from './stats.mjs';

const state = { restorable: db.open.filter(id => UUID.test(id)) };
const PLANS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'plans');

// spisak otvorenih, da posle restarta mogu da se vrate jednim klikom
function remember() {
  describeAll();
  const next = [...new Set([...running().filter(t => t.kind === 'agent' && !t.agentId && t.sessionId).map(t => t.sessionId), ...state.restorable])];
  if (JSON.stringify(next) !== JSON.stringify(db.open)) { db.open = next; save(); }
}
hooks.changed = remember;

// ---------- pregled ----------
function groupOf(a) {
  if (a.status === 'waiting' || a.state === 'blocked') return 'waiting';
  if (a.status === 'busy' || a.state === 'working') return 'busy';
  if (a.pid && !['done', 'failed', 'stopped'].includes(a.state)) return 'idle';
  return 'past';
}
// Codex ne prijavljuje status, pa ga procenjujemo: dok radi, stalno iscrtava ekran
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
async function overview(b = {}) {
  const [lv, hist] = await Promise.all([getLive(), getHistory()]);
  const rows = [], seen = new Set(), used = new Set(), agents = running().filter(t => t.kind === 'agent');
  // Codex sam bira ID, pa novu sesiju povezujemo po folderu i vremenu
  for (const t of agents) if (t.tool !== 'claude' && !t.sessionId) {
    const h = [...hist.values()].filter(h => h.tool === t.tool && h.cwd === t.cwd && h.updated >= t.created && !agents.some(x => x.sessionId === h.sessionId)).sort((x, y) => x.updated - y.updated)[0];
    if (h) { t.sessionId = h.sessionId; if (t.meta) { Object.assign(db.sessions[h.sessionId] ||= {}, t.meta); save(); } if (t.project) { (db.sessions[h.sessionId] ||= {}).project = t.project; save(); } }
  }
  const add = (a, h) => {
    const bg = a?.kind === 'background';
    const t = agents.find(t => (a?.pid && t.pid === a.pid) || (bg && a.id && t.agentId === a.id))
      || agents.find(t => !t.agentId && h && t.sessionId === h.sessionId && !used.has(t.id));
    if (t && a?.status === 'idle') review.settle(t.id);
    if (t) { used.add(t.id); if (a?.sessionId && !bg) t.sessionId = a.sessionId; } // /clear menja ID sesije
    rows.push({
      key: a?.sessionId || h?.sessionId || a?.id || 'pid-' + a?.pid, sessionId: a?.sessionId || h?.sessionId || null, tool: h?.tool || t?.tool || 'claude',
      agentId: bg ? a.id || null : null, place: h?.place || '', notes: !!h?.notes, group: a ? groupOf(a) : h && h.tool !== 'claude' ? otherGroup(h, t) : t ? guess(t) : 'past', term: t?.id || null, cwd: a?.cwd || h?.cwd || '',
      external: (!!a?.pid && !bg && !t) || (!a && !t && !!h && h.tool !== 'claude' && otherGroup(h, null) !== 'past'), background: bg, waitingFor: a?.waitingFor || null,
      title: (bg ? a.name || h?.title : h?.title || t?.title || a?.name) || 'Nova sesija', last: h?.last || '', branch: h?.branch || '',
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
    if (waiting.has(x.sessionId)) x.moving = true;
    const m = db.sessions[x.sessionId] || {};
    Object.assign(x, { project: projectOf(x.sessionId, x.cwd), track: m.track || null, from: m.from || (x.term && terms.get(x.term)?.meta?.from) || null, limit: limitOf(hist.get(x.sessionId), x.group), scheduled: !!m.scheduled, pinned: !!m.pinned, archived: !!m.archived && x.group === 'past', title: m.name || x.title });
    if (x.group !== 'past' && x.tool === 'claude' && hist.get(x.sessionId)) { const w = work(hist.get(x.sessionId).file); if (w && (w.workflows.length || w.agents.length || w.recent.length)) x.work = w; }
    if (x.group !== 'past') { x.git = x.cwd ? git.summary(x.cwd) : null; if (x.git) x.branch = x.git.branch; }
    if (x.group === 'past') delete x.last;
  }
  remember();
  // aktivne stoje po redu pokretanja, da ne skacu dok rade; prosle po poslednjoj izmeni
  rows.sort((x, y) => x.group === 'past' || y.group === 'past' ? y.updated - x.updated : x.started - y.started);
  const live = new Set(rows.filter(r => r.group !== 'past').map(r => r.sessionId));
  state.restorable = state.restorable.filter(id => hist.has(id) && !live.has(id));
  const o = { error: lv.error, home: HOME, sessions: rows, projects: db.projects.map(p => { const s = p.plan ? plans.load(p.plan) : null; return s ? { ...p, progress: { done: s.done, total: s.total } } : p; }), reviews, notes: notes.filter(n => Date.now() - n.at < 3600e3), templates: db.templates, schedules: db.schedules, settings: db.settings, restorable: state.restorable.length, service: !!process.env.DISPECER_SERVICE, tools: Object.keys(bins()).filter(k => bins()[k]) };
  const rev = crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex');
  return rev === b.rev ? { rev } : { rev, ...o };
}

// ---------- pomocno ----------
const project = id => { const p = db.projects.find(p => p.id === id); if (!p) throw new Bad('Projekat više ne postoji.'); return p; };
const folders = v => [...new Set((Array.isArray(v) ? v : []).map(needDir))];
const meta = id => { if (!UUID.test(id)) throw new Bad('Sesija još nema ID.'); return db.sessions[id] ||= {}; };
const extra = (projectId, cwd) => { // ostali folderi projekta
  const dirs = (db.projects.find(p => p.id === projectId)?.folders || []).filter(f => f !== cwd && fs.existsSync(f));
  return dirs.flatMap(d => ['--add-dir', d]);
};
const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan'], EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
function launch(o = {}) { // provereno: samo poznate vrednosti postaju opcije
  const c = { ...db.settings.launch, ...Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== '')) }, a = [];
  if (c.model && c.model !== 'default') { if (!/^[a-z0-9][\w.:[\]-]{0,80}$/i.test(c.model)) throw new Bad('Neispravno ime modela.'); a.push('--model', c.model); }
  if (MODES.includes(c.mode)) a.push('--permission-mode', c.mode);
  if (EFFORTS.includes(c.effort)) a.push('--effort', c.effort);
  return a;
}
// razmak ispred: tekst koji pocinje crticom ne sme da postane opcija
const promptArg = s => s ? [String(s).replace(/^-/, ' -')] : [];

const INSTALL = { codex: 'npm install -g @openai/codex', copilot: 'npm install -g @github/copilot', agy: 'Antigravity CLI' };
const bin = tool => { const f = Object.hasOwn(INSTALL, tool) && bins()[tool]; if (!f) throw new Bad(Object.hasOwn(INSTALL, tool) ? 'Komanda „' + tool + '“ nije instalirana. Instalacija: ' + INSTALL[tool] : 'Ovaj razgovor ne može da se nastavi iz Dispečera.'); return f; };
const SANDBOX = ['read-only', 'workspace-write', 'danger-full-access'], APPROVAL = ['on-request', 'never', 'untrusted'];
// the codex inside the VS Code extension has no background server of its own
const noDaemon = new Map();
function alone(f) {
  if (!f.includes('/extensions/')) return [];
  if (!noDaemon.has(f)) { let ok = false; try { ok = execFileSync(f, ['--help'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).includes('--no-daemon'); } catch {} noDaemon.set(f, ok); }
  return noDaemon.get(f) ? ['--no-daemon'] : [];
}
function codexFlags() { const c = db.settings.codex || {}; return [...alone(bin('codex')), ...(c.model ? ['-m', c.model] : []), ...(SANDBOX.includes(c.sandbox) ? ['-s', c.sandbox] : []), ...(APPROVAL.includes(c.approval) ? ['-a', c.approval] : [])]; }
function otherNew(tool, prompt, p, cwd) {
  const f = bin(tool), dirs = extra(p?.id, cwd), text = promptArg(prompt), ask = text.length ? ['-i', ...text] : [];
  if (tool === 'codex') return [f, ...codexFlags(), ...(db.settings.codex?.sandbox === 'read-only' ? [] : dirs), ...text];
  return [f, ...dirs, ...ask];
}
const otherResume = h => h.tool === 'codex' ? [bin('codex'), 'resume', h.sessionId, ...codexFlags()] : h.tool === 'agy' ? [bin('agy'), '--conversation', h.sessionId] : [bin(h.tool), '--resume=' + h.sessionId];

function startNew(b) {
  const cwd = needDir(b.cwd), p = b.project ? project(b.project) : null, title = b.prompt ? b.prompt.replace(/\s+/g, ' ').slice(0, 140) : 'Nova sesija';
  if (b.tool && b.tool !== 'claude') {
    const o = openTerm({ argv: otherNew(b.tool, b.prompt, p, cwd), cwd, tool: b.tool, title, rows: b.rows, cols: b.cols });
    if (p) terms.get(o.id).project = p.id;
    return o;
  }
  const sessionId = crypto.randomUUID();
  if (p) { const m = meta(sessionId); m.project = p.id; if (p.tracks?.some(t => t.id === b.track)) m.track = b.track; save(); }
  return claude([...promptArg(b.prompt), '--session-id', sessionId, ...launch(b.launch), ...(p?.brief ? ['--append-system-prompt=' + p.brief] : []), ...(b.worktree ? ['--worktree', ...(b.planDir ? ['--add-dir', b.planDir] : [])] : []), ...extra(p?.id, cwd)], { cwd, sessionId, title, rows: b.rows, cols: b.cols });
}

// Claude terminal; with review on, edits that need permission are shown in the panel first
function claude(args, o) {
  if (db.settings.review === false) return openTerm({ ...o, tool: 'claude', argv: ['claude', ...args] });
  const hookKey = review.newKey();
  return openTerm({ ...o, tool: 'claude', hookKey, env: review.hookEnv(hookKey), argv: ['claude', ...args, ...review.hookArgs()] });
}

// ---------- raspored ----------
const hhmm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const dayKey = d => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
// slot key: the same slot never runs twice; interval tasks run on round times (:00, :15, ...)
export function slot(s, d) {
  if (!s.enabled || !s.days.includes(d.getDay())) return null;
  return (s.every ? (d.getHours() * 60 + d.getMinutes()) % s.every === 0 : s.time === hhmm(d)) ? dayKey(d) + ' ' + hhmm(d) : null;
}
async function runSchedule(s, now) {
  s.lastError = null;
  try {
    const old = s.every && s.termId && terms.get(s.termId);
    if (old && old.exit === null) { // interval tasks reuse one place, otherwise terminals would pile up
      const a = (await getLive()).list.find(a => a.pid === old.pid);
      if (a?.status !== 'idle') throw new Bad('prethodna sesija još nije završila.');
      closeTerm(old);
    }
    const o = startNew({ cwd: s.cwd, project: db.projects.some(p => p.id === s.project) ? s.project : null, prompt: s.prompt, launch: s.launch });
    s.termId = o.id; s.lastRun = +now; if (o.sessionId) meta(o.sessionId).scheduled = true;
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
  const h = UUID.test(id) && await find(id); if (!h || h.tool !== 'claude') throw new Bad('Sesija nije pronađena.');
  const a = (await getLive(true)).list.find(a => a.sessionId === id && a.pid && a.kind !== 'background'); if (!a) throw new Bad('Sesija više nije otvorena u drugom terminalu. Klikni „Nastavi ovde“.');
  if (running().some(t => t.pid === a.pid)) throw new Bad('Sesija je već otvorena ovde.');
  if (a.status !== 'idle') throw new Bad(a.status === 'waiting' ? 'Sesija čeka tvoj odgovor. Prvo joj odgovori u njenom terminalu.' : 'Sesija još radi. Sačekaj da završi, pa probaj ponovo.');
  const w = await workOf(h.file); if (w.workflows.length || w.agents.some(x => Date.now() - x.updated < 180e3)) throw new Bad('U sesiji još rade workflow ili subagenti. Sačekaj da završe.');
  const ps = (await run('/bin/ps', ['-axo', 'pid=,ppid=,tty=,command='])).split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], tty: m[3], cmd: m[4] })), me = ps.find(p => p.pid === a.pid);
  if (!me || !/claude/i.test(me.cmd)) throw new Bad('Proces sesije nije pronađen.');
  if (/^\?+$/.test(me.tty)) throw new Bad('Ova sesija je otvorena u nekoj aplikaciji, ne u terminalu. Zatvori je tamo, pa klikni „Nastavi ovde“.');
  // shells started by Claude are commands it left running, for example a dev server or a tunnel
  const left = ps.filter(p => p.ppid === a.pid && /shell-snapshots\/|\beval '/.test(p.cmd)).map(p => (/eval '([\s\S]*?)'(?: |$)/.exec(p.cmd)?.[1] || p.cmd).slice(0, 160));
  return { h, pid: a.pid, left };
}
const gone = pid => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };

// "move when done": waits until the session has been idle for a while; anything unusual is reported, not forced
const waiting = new Map(), notes = [];
const note = text => { notes.push({ id: crypto.randomUUID(), at: Date.now(), text }); if (notes.length > 20) notes.shift(); };
async function moveWaiting() {
  for (const [id, w] of [...waiting]) {
    const h = await find(id), name = db.sessions[id]?.name || h?.title || 'Sesija', live = (await getLive()).list.find(a => a.sessionId === id && a.pid);
    if (!live) { waiting.delete(id); note('„' + name + '“ je u međuvremenu zatvorena. Nađi je u prošlim sesijama i klikni „Nastavi ovde“.'); continue; }
    if (live.status !== 'idle') { w.idle = 0; continue; }
    w.idle ||= Date.now(); if (Date.now() - w.idle < 20000) continue;
    let m; try { m = await movable(id); } catch (e) { if (/workflow|radi|čeka/.test(e.message)) { w.idle = 0; continue; } waiting.delete(id); note('„' + name + '“ nije prebačena: ' + e.message); continue; }
    waiting.delete(id); if (m.left.length) { note('„' + name + '“ je završila, ali nije prebačena jer je iz nje pokrenuto: ' + m.left.join(', ') + '. Prebaci je ručno.'); continue; }
    try { await API.move({ id, ...w.size }); note('„' + name + '“ je završila i prebačena je ovde.'); } catch (e) { note('„' + name + '“ nije prebačena: ' + e.message); }
  }
}
let moving = false; setInterval(() => { if (moving || !waiting.size) return; moving = true; moveWaiting().catch(console.error).finally(() => { moving = false; }); }, 4000).unref();

let searchNo = 0;
export const API = {
  overview,
  messages: async b => ({ messages: UUID.test(b.id) ? await getMessages(b.id) : [] }),
  async agentMessages(b) { const h = UUID.test(b.id) && await find(b.id), f = h && h.tool === 'claude' && await agentFile(h.file, String(b.agent), b.run ? String(b.run) : ''); if (!f) throw new Bad('Agent nije pronađen.'); return { messages: await getMessages(null, f) }; },
  // types a request into an open Claude session, exactly as the user would
  async research(b) {
    const t = need(b.id), q = text(b.question, 8000, 'Upiši šta da istraži.'); if (t.tool !== 'claude' || t.exit !== null) throw new Bad('Ovo radi samo u otvorenoj Claude sesiji.');
    const a = (await getLive(true)).list.find(a => a.pid === t.pid || (t.agentId && a.id === t.agentId)); if (!a) throw new Bad('Sesija još nije spremna.');
    if (a.status === 'waiting' || a.state === 'blocked' || review.list().some(r => r.term === t.id)) throw new Bad('Sesija čeka tvoj odgovor. Prvo joj odgovori, pa ponovi.');
    const how = b.deep ? 'general-purpose' : 'Explore', msg = `Pokreni subagenta (${how}) u pozadini da istraži sledeće, a ti nastavi sa onim što radiš. Subagent ništa ne menja. Kad završi, ukratko mi prenesi šta je našao.\n\n${q}`;
    input(t, '\x1b[200~' + msg.replace(/\x1b/g, '') + '\x1b[201~'); setTimeout(() => input(t, '\r'), 350); return {};
  },
  search: async b => { const n = ++searchNo, q = String(b.q || '').trim(); return { results: q.length < 2 ? [] : await search(q, () => n !== searchNo) }; },
  stats,
  // continue in another agent: first a preview, then exactly what was shown
  async carryPreview(b) {
    const h = UUID.test(b.id) && await find(b.id); if (!h) throw new Bad('Sesija nije pronađena.'); needDir(h.cwd);
    if (b.to !== 'claude') bin(b.to);
    const a = h.tool === 'claude' && (await getLive(true)).list.find(a => a.sessionId === h.sessionId && a.pid);
    if (a ? a.status === 'busy' : h.tool !== 'claude' && stateOf(h) === 'busy') throw new Bad('Sesija još radi. Sačekaj da završi, pa probaj ponovo.');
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
      const o = startNew({ ...b, prompt: todo ? todo.text : typeof b.prompt === 'string' ? b.prompt.trim().slice(0, 20000) : '' });
      if (todo && o.sessionId) { todo.sessionId = o.sessionId; save(); }
      return o;
    }
    if (b.mode === 'shell') { const cwd = needDir(b.cwd); return openTerm({ argv: [process.env.SHELL || '/bin/sh', '-l'], cwd, kind: 'shell', title: 'Terminal', ...size }); }
    if (b.mode === 'attach') {
      const a = (await getLive()).list.find(a => a.kind === 'background' && a.id === b.id);
      if (!a || !/^\w[\w-]*$/.test(a.id)) throw new Bad('Pozadinska sesija nije pronađena.');
      const old = running().find(t => t.agentId === a.id);
      return old ? info(old) : openTerm({ argv: ['claude', 'attach', a.id], cwd: needDir(fs.existsSync(a.cwd) ? a.cwd : HOME), tool: 'claude', sessionId: a.sessionId || null, agentId: a.id, title: a.name || 'Pozadinska sesija', ...size });
    }
    if (b.mode !== 'resume' && b.mode !== 'fork') throw new Bad('Nepoznata radnja.');
    const h = UUID.test(b.id) && await find(b.id);
    if (!h) throw new Bad('Sesija nije pronađena.');
    const cwd = needDir(h.cwd), pid = projectOf(h.sessionId, h.cwd);
    if (b.mode === 'fork') {
      if (h.tool !== 'claude') throw new Bad('Kopiranje radi samo za Claude sesije.');
      const sessionId = crypto.randomUUID();
      if (pid) { meta(sessionId).project = pid; save(); }
      return claude(['--resume', h.sessionId, '--fork-session', '--session-id', sessionId, ...extra(pid, cwd)], { cwd, sessionId, title: 'Kopija: ' + h.title, ...size });
    }
    const old = running().find(t => t.kind === 'agent' && t.sessionId === h.sessionId);
    if (old) return info(old);
    if (h.tool !== 'claude') { if (otherGroup(h, null) !== 'past') throw new Bad('Ovaj razgovor upravo radi na drugom mestu. Sačekaj da završi.'); return openTerm({ argv: otherResume(h), cwd, tool: h.tool, sessionId: h.sessionId, title: h.title, ...size }); }
    // dva procesa nad istim razgovorom bi ga pokvarila
    if ((await getLive()).list.some(a => a.sessionId === h.sessionId && a.pid)) throw new Bad('Sesija je već otvorena u drugom terminalu.');
    return claude(['--resume', h.sessionId, ...extra(pid, cwd)], { cwd, sessionId: h.sessionId, title: h.title, ...size });
  },
  async copyAt(b) { // continue from an earlier answer, the original stays as it is
    if (!UUID.test(b.id) || !UUID.test(b.uuid)) throw new Bad('Poruka nije pronađena.');
    const newId = crypto.randomUUID(), h = await copyUntil(b.id, b.uuid, newId); if (!h) throw new Bad('Kopija može da se napravi samo od Claude odgovora.');
    const pid = projectOf(h.sessionId, h.cwd), m = meta(newId); if (pid) m.project = pid; m.name = ('Kopija: ' + (db.sessions[h.sessionId]?.name || h.title)).slice(0, 140); save();
    return claude(['--resume', newId, ...extra(pid, needDir(h.cwd))], { cwd: needDir(h.cwd), sessionId: newId, title: m.name, rows: b.rows, cols: b.cols });
  },
  openApp(b) { if (process.platform !== 'darwin') throw new Bad('Radi samo na Mac-u.'); return run('/usr/bin/open', ['-a', 'Antigravity', ...(b.cwd ? [needDir(b.cwd)] : [])]).then(() => ({}), () => { throw new Bad('Antigravity nije pronađen.'); }); },
  async restore(b) {
    const errors = [];
    for (const id of [...state.restorable]) try { await API.open({ mode: 'resume', id, rows: b.rows, cols: b.cols }); } catch (e) { errors.push(e.message); }
    state.restorable = []; remember();
    if (errors.length) throw new Bad('Neke sesije nisu vraćene: ' + errors[0]);
    return {};
  },
  async moveLater(b) {
    if (b.cancel) { waiting.delete(b.id); return {}; }
    if (!UUID.test(b.id) || !(await getLive()).list.some(a => a.sessionId === b.id && a.pid)) throw new Bad('Sesija više nije otvorena u drugom terminalu.');
    waiting.set(b.id, { idle: 0, size: { rows: b.rows, cols: b.cols } }); return {};
  },
  moveCheck: async b => { const { left } = await movable(b.id); return { left }; },
  async move(b) {
    const { h, pid } = await movable(b.id); needDir(h.cwd); process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 60 && !gone(pid); i++) await new Promise(r => setTimeout(r, 200));
    if (!gone(pid)) throw new Bad('Sesija se nije zatvorila. Upiši /exit u njenom terminalu, pa ovde klikni „Nastavi ovde“.');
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
    const name = text(b.name, 80, 'Upiši ime projekta.'), dirs = folders(b.folders);
    let p = b.id ? project(b.id) : null;
    const tpl = !p && b.template ? db.templates.find(t => t.id === b.template) : null;
    if (!p) db.projects.push(p = { id: crypto.randomUUID(), done: false, todos: (tpl?.todos || []).map(text => ({ id: crypto.randomUUID(), text, done: false, sessionId: null })) });
    const old = p.tracks || [], tracks = [...new Set((b.tracks || []).map(t => String(t).trim().slice(0, 60)).filter(Boolean).concat(tpl?.tracks || []))];
    p.tracks = tracks.map(n => old.find(t => t.name === n) || { id: crypto.randomUUID(), name: n });
    Object.assign(p, { name, folders: dirs, brief: String(b.brief || '').trim().slice(0, 20000) }); save(); return { id: p.id };
  },
  templateSave(b) {
    const p = project(b.project), name = text(b.name, 80, 'Upiši ime šablona.');
    db.templates = [...db.templates.filter(t => t.name !== name), { id: crypto.randomUUID(), name, tracks: (p.tracks || []).map(t => t.name), todos: b.todos ? p.todos.map(t => t.text) : [] }];
    save(); return {};
  },
  templateDelete(b) { db.templates = db.templates.filter(t => t.id !== b.id); save(); return {}; },
  projectSet(b) { const p = project(b.id); if ('done' in b) p.done = !!b.done; if ('snooze' in b) p.snooze = Number(b.snooze) || 0; save(); return {}; },
  projectDelete: b => { const p = project(b.id); db.projects = db.projects.filter(x => x !== p); save(); return {}; },
  planGet(b) { const p = project(b.project), s = p.plan ? plans.load(p.plan) : null; return { file: p.plan || null, missing: !!p.plan && !s, suggest: p.folders.flatMap(f => ['PLAN.md', 'ROADMAP.md', 'TODO.md', 'docs/PLAN.md', 'docs/ROADMAP.md'].map(n => path.join(f, n))).filter(f => plans.load(f)?.total), phases: s?.phases.map(x => ({ ...x, sessionId: p.phases?.[x.key] || null })) || [] }; },
  planSet(b) {
    const p = project(b.project); if (!b.file && !b.create) { delete p.plan; save(); return {}; }
    const file = plans.locate(p, b.file, { create: !!b.create });
    if (b.create) try { fs.writeFileSync(file, plans.TEMPLATE(p.name), { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; throw new Bad('Fajl već postoji. Izaberi ga umesto pravljenja novog.'); }
    p.plan = file; save(); return { file };
  },
  planMake(b) { const p = project(b.project), file = plans.locate(p, b.file, { create: true }), goal = text(b.goal, 20000, 'Upiši šta želiš da postigneš.'); if (fs.existsSync(file)) throw new Bad('Fajl već postoji. Izaberi drugo ime ili postojeći plan.'); const o = startNew({ ...b, cwd: p.folders[0], prompt: plans.makePrompt(file, goal) }); p.plan = file; save(); return o; },
  planTick(b) { const p = project(b.project); if (!p.plan || !plans.load(p.plan)) throw new Bad('Plan više ne postoji.'); plans.tick(plans.locate(p, p.plan), b); return {}; },
  planPrompt(b) { const p = project(b.project), ph = plans.load(p.plan)?.phases.find(x => x.key === b.key); if (!ph) throw new Bad('Faza više ne postoji u planu.'); return { prompt: plans.phasePrompt(p.plan, ph) }; },
  planRun(b) {
    const p = project(b.project); if (!plans.load(p.plan)?.phases.some(x => x.key === b.key)) throw new Bad('Faza više ne postoji u planu.');
    const o = startNew({ ...b, prompt: text(b.prompt, 20000, 'Upiši prompt.'), planDir: path.dirname(p.plan) }); (p.phases ||= {})[b.key] = o.sessionId; if (o.sessionId) meta(o.sessionId).name = b.key; save(); return o;
  },
  todo(b) {
    const p = project(b.project);
    if (b.op === 'add') p.todos.push({ id: crypto.randomUUID(), text: text(b.text, 4000, 'Upiši zadatak.'), done: false, sessionId: null });
    else {
      const t = p.todos.find(t => t.id === b.id); if (!t) throw new Bad('Zadatak više ne postoji.');
      if (b.op === 'done') t.done = !!b.done; else if (b.op === 'delete') p.todos = p.todos.filter(x => x !== t);
    }
    save(); return {};
  },
  scheduleSave(b) {
    const days = [...new Set((b.days || []).map(Number))].filter(d => d >= 0 && d <= 6);
    if (!days.length) throw new Bad('Izaberi bar jedan dan.');
    const every = [15, 30, 60].includes(+b.every) ? +b.every : 0;
    if (!every && !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) throw new Bad('Vreme upiši kao HH:MM.');
    launch(b.launch);
    const v = { prompt: text(b.prompt, 20000, 'Upiši šta Claude treba da uradi.'), cwd: needDir(b.cwd), project: b.project ? project(b.project).id : null, days, every, time: every ? '' : b.time, launch: b.launch || {} };
    const s = b.id && db.schedules.find(s => s.id === b.id);
    if (s) Object.assign(s, v); else db.schedules.push({ id: crypto.randomUUID(), enabled: true, ...v });
    save(); return {};
  },
  async scheduleRun(b) { const s = db.schedules.find(s => s.id === b.id); if (!s) throw new Bad('Zakazani zadatak više ne postoji.'); await runSchedule(s, new Date()); if (s.lastError) throw new Bad('Nije pokrenuto: ' + s.lastError); return { term: s.termId }; },
  scheduleSet(b) {
    const s = db.schedules.find(s => s.id === b.id); if (!s) throw new Bad('Zakazani zadatak više ne postoji.');
    if (b.remove) db.schedules = db.schedules.filter(x => x !== s); else s.enabled = !!b.enabled;
    save(); return {};
  },
  settings(b) { launch(b.launch); const c = b.codex || {}; if (c.model && !/^[a-z0-9][\w.:/-]{0,80}$/i.test(c.model)) throw new Bad('Neispravno ime modela.'); db.settings = { codex: { model: c.model || '', sandbox: SANDBOX.includes(c.sandbox) ? c.sandbox : '', approval: APPROVAL.includes(c.approval) ? c.approval : '' }, off: (b.off || []).filter(t => ['codex', 'copilot', 'copilotchat', 'agy', 'antigravity'].includes(t)), review: b.review !== false, reopen: b.reopen !== false, launch: { model: b.launch?.model || '', mode: MODES.includes(b.launch?.mode) ? b.launch.mode : '', effort: EFFORTS.includes(b.launch?.effort) ? b.launch.effort : '' } }; save(); return {}; },

  reviewGet: b => review.show(b.id),
  reviewDecide: b => review.decide(b),

  gitStatus: b => git.status(b.cwd),
  gitDiff: async b => ({ diff: await git.diff(b.cwd, b.path, b.side) }),
  gitAct: b => git.act(b.cwd, b),
  gitLog: b => git.log(b.cwd, b.limit),
  gitShow: async b => ({ text: await git.show(b.cwd, String(b.hash)) }),
  async gitRemote(b) { // u terminalu, da se vidi izlaz i da git moze da trazi prijavu
    if (!['push', 'pull', 'fetch'].includes(b.op)) throw new Bad('Nepoznata radnja.');
    const s = await git.status(b.cwd), args = b.op === 'push' && !s.upstream ? ['push', '-u', 'origin', s.branch] : b.op === 'pull' ? ['pull', '--ff-only'] : [b.op];
    if (b.op === 'push' && !s.branch) throw new Bad('Nisi ni na jednoj grani.');
    return openTerm({ argv: ['git', ...args], cwd: s.root, kind: 'cmd', cmdKey: 'git:' + b.op, title: 'git ' + b.op, rows: b.rows, cols: b.cols });
  },
  async worktrees(b) { const o = await git.worktrees(b.cwd); return { ...o, setup: db.worktreeSetup[o.worktrees[0].path] || '' }; },
  async worktreeAdd(b) {
    const main = (await git.worktrees(b.cwd)).worktrees[0].path, setup = String(b.setup || '').trim().slice(0, 2000);
    if (setup) db.worktreeSetup[main] = setup; else delete db.worktreeSetup[main]; save();
    const o = await git.worktreeAdd(b.cwd, b);
    if (setup) o.term = openTerm({ argv: [process.env.SHELL || '/bin/sh', '-lc', setup], cwd: o.path, kind: 'cmd', cmdKey: 'setup', title: 'priprema', rows: b.rows, cols: b.cols });
    return o;
  },
  worktreeRemove: async b => {
    if (running().some(t => t.cwd === b.path || t.cwd.startsWith(b.path + '/')) || (await getLive()).list.some(a => a.pid && (a.cwd === b.path || a.cwd?.startsWith(b.path + '/')))) throw new Bad('U ovom worktree-u je otvorena sesija. Prvo je zatvori.');
    const all = (await git.worktrees(b.cwd)).worktrees, w = all.find(w => w.path === b.path), main = all[0].path;
    await git.worktreeRemove(b.cwd, b); if (b.branch && w?.branch) await git.act(main, { op: 'branchDelete', branch: w.branch }); return {};
  },

  fileList: async b => ({ entries: await files.list(b.root, b.path) }),
  fileNames: async b => ({ names: await files.names(b.root) }),
  fileRead: b => files.read(b.root, b.path),
  fileWrite: b => files.write(b.root, b.path, b.text, b.mtime),
  // putanja iz terminala: relativna prema folderu sesije ili apsolutna unutar njega
  fileFind(b) {
    const root = needDir(b.root), p = path.resolve(root, String(b.path).replace(/^~(?=\/)/, HOME));
    const rel = path.relative(root, p); if (rel.startsWith('..') || !fs.statSync(p, { throwIfNoEntry: false })?.isFile()) return { path: null };
    return { path: rel };
  },
  claudeFiles(b) { // instructions and memory that Claude reads for this folder
    const conf = path.dirname(PLANS), cwd = needDir(b.cwd), mem = path.join(conf, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), 'memory'), is = p => fs.statSync(p, { throwIfNoEntry: false })?.isFile();
    const list = [[conf, 'CLAUDE.md', 'Za sve projekte'], [cwd, 'CLAUDE.md', 'Ovaj projekat'], [cwd, '.claude/CLAUDE.md', 'Ovaj projekat (.claude)'], [cwd, 'CLAUDE.local.md', 'Ovaj projekat, samo za tebe'], [cwd, 'AGENTS.md', 'AGENTS.md']].filter(([r, p]) => is(path.join(r, p)));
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
