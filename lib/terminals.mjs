// Terminals: Claude, Codex, a plain shell and project commands.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Bad } from './util.mjs';
import { DATA } from './store.mjs';
import { answers } from './asks.mjs';

const HELPER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'hold.py'), RUN = path.join(DATA, 'run');
fs.mkdirSync(RUN, { recursive: true, mode: 0o700 });
const MAX_BUFFER = 2 * 1024 * 1024;
export const terms = new Map(), clients = new Set(), hooks = { changed() {} };

export const emit = msg => { const line = JSON.stringify(msg) + '\n'; for (const c of clients) c.writableLength > 64e6 ? c.destroy() : c.write(line); };
export const info = t => ({ id: t.id, kind: t.kind, tool: t.tool, sessionId: t.sessionId, agentId: t.agentId, cmdKey: t.cmdKey, cwd: t.cwd, title: t.title, pid: t.pid, exit: t.exit, created: t.created });
const frame = (type, data) => { const h = Buffer.alloc(5); h.write(type); h.writeUInt32BE(data.length, 1); return Buffer.concat([h, data]); };
const dim = (v, d) => Math.min(500, Math.max(2, Math.floor(Number(v)) || d));

function childEnv(extra) {
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'dispatcher' };
  // when the server was started from a Claude session, a new session must not inherit its identity
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_SSE_PORT', 'NO_COLOR', 'PORT', 'NO_OPEN', 'DISPATCHER_SERVICE', 'DISPATCHER_DATA', 'XPC_SERVICE_NAME', 'XPC_FLAGS']) delete env[k];
  for (const k of Object.keys(env)) if (/^npm_(config|package|lifecycle)_/.test(k)) delete env[k];
  // without UTF-8 settings, letters and borders in the terminal break
  if (![env.LC_ALL, env.LC_CTYPE, env.LANG].some(v => v && /utf-?8/i.test(v))) { delete env.LC_ALL; env.LC_CTYPE = process.platform === 'darwin' ? 'UTF-8' : 'C.UTF-8'; }
  return { ...env, ...extra };
}

// Every terminal lives in its own process (hold.py) with a socket and a small description in ~/.dispatcher/run.
// Dispatcher only connects to it, so it can stop, crash or be updated while Claude keeps working.
const KEEP = ['id', 'kind', 'tool', 'sessionId', 'agentId', 'cmdKey', 'hookKey', 'cwd', 'title', 'created', 'project', 'rows', 'cols'];
const file = (t, ext) => path.join(RUN, t.id.slice(0, 13) + ext);
const describe = t => { const s = JSON.stringify(Object.fromEntries(KEEP.map(k => [k, t[k] ?? null]))); if (s === t.saved) return; fs.writeFileSync(file(t, '.json.tmp'), s, { mode: 0o600 }); fs.renameSync(file(t, '.json.tmp'), file(t, '.json')); t.saved = s; };
const forget = t => { for (const e of ['.json', '.sock']) fs.rmSync(file(t, e), { force: true }); };
export const describeAll = () => { for (const t of terms.values()) describe(t); };

const fresh = o => ({ pid: null, exit: null, chunks: [], size: 0, lastOut: 0, lastIn: 0, answered: 0, queue: [], sock: null, ...o });
function output(t, d) {
  t.chunks.push(d); t.size += d.length; t.lastOut = Date.now();
  while (t.size > MAX_BUFFER && t.chunks.length > 1) { const c = t.chunks.shift(); t.size -= c.length; if (c.rows) t.from = c; }
  if (terms.has(t.id)) emit({ type: 'data', id: t.id, d: d.toString('base64') });
}
// Output only makes sense at the size it was drawn for, so the history keeps the changes of size between the pieces of output, as empty pieces.
function sized(t) { const c = Object.assign(Buffer.alloc(0), { rows: t.rows, cols: t.cols }); if (t.chunks.at(-1)?.rows) t.chunks.pop(); t.chunks.push(c); }
export function replay(t) {
  const out = []; let part = []; const flush = () => { if (part.length) out.push({ type: 'data', id: t.id, d: Buffer.concat(part).toString('base64') }); part = []; };
  for (const c of [t.from, ...t.chunks]) if (c?.rows) { flush(); out.push({ type: 'size', id: t.id, rows: c.rows, cols: c.cols }); } else if (c) part.push(c);
  flush(); return out;
}
// The history from the holder, cut where the size changed. A holder started by an older version sends no sizes.
export function history(t, body, marks) {
  marks = marks.filter(m => m.length === 3 && m.every(Number.isInteger));
  if (!marks.length) { if (t.rows && t.cols) sized(t); if (body.length) output(t, body); return; }
  marks.forEach(([at, rows, cols], i) => { t.rows = rows; t.cols = cols; sized(t); const d = body.subarray(at, marks[i + 1]?.[0]); if (d.length) output(t, d); });
}
function ended(t, code) { if (t.exit !== null) return; t.exit = code; if (terms.has(t.id)) emit({ type: 'term', term: info(t) }); hooks.changed(); }
function connect(t, tries, ready = () => {}) {
  const s = net.connect(file(t, '.sock')); let buf = Buffer.alloc(0), up = false, marks = [];
  s.on('connect', () => { up = true; t.sock = s; for (const f of t.queue) s.write(f); t.queue = []; });
  s.on('data', d => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 5) {
      const n = buf.readUInt32BE(1); if (buf.length < 5 + n) break;
      const kind = String.fromCharCode(buf[0]), body = buf.subarray(5, 5 + n); buf = buf.subarray(5 + n);
      if (kind === 'P') t.pid = Number(body) || null;
      else if (kind === 'S') marks = body.toString().split('\n').map(l => l.split(' ').map(Number));
      else if (kind === 'B') { t.adopted ? history(t, Buffer.from(body), marks) : n && output(t, Buffer.from(body)); setImmediate(ready, true); }
      else if (kind === 'D') output(t, Buffer.from(body));
      else if (kind === 'X') ended(t, Number(body));
    }
  });
  s.on('error', () => {});
  s.on('close', () => {
    t.sock = null;
    if (!up && tries > 0 && t.exit === null) return void setTimeout(connect, 100, t, tries - 1, ready);
    if (!up) ready(false);
    ended(t, 1); // the holder is gone, and the command with it
  });
}
export function openTerm({ argv, cwd, kind = 'agent', tool = null, sessionId = null, agentId = null, cmdKey = null, hookKey = null, title, env, rows, cols }) {
  const t = fresh({ id: crypto.randomUUID(), kind, tool, sessionId, agentId, cmdKey, hookKey, cwd, title, created: Date.now(), rows: dim(rows, 40), cols: dim(cols, 120) });
  sized(t); describe(t); terms.set(t.id, t);
  const p = spawn('python3', ['-I', HELPER, file(t, '.sock'), cwd, String(t.rows), String(t.cols), ...argv], { env: childEnv(env), stdio: 'ignore', detached: true });
  p.on('error', e => { output(t, Buffer.from('The terminal did not start: ' + e.message + '\r\n')); ended(t, 1); });
  p.unref(); connect(t, 80);
  emit({ type: 'term', term: info(t) }); hooks.changed();
  return info(t);
}
// after a restart: take over the terminals that kept running
export async function adopt() {
  const jobs = [];
  for (const f of fs.readdirSync(RUN).filter(f => f.endsWith('.json'))) {
    let t; try { t = fresh(JSON.parse(fs.readFileSync(path.join(RUN, f), 'utf8'))); if (!/^[0-9a-f-]{36}$/.test(t.id)) throw 0; } catch { fs.rmSync(path.join(RUN, f), { force: true }); continue; }
    t.adopted = true; try { t.cwd = fs.realpathSync(t.cwd); } catch {}
    // one that was opened just before the stop may not listen yet; forgotten, its program would go on unseen
    jobs.push(new Promise(ok => connect(t, Date.now() - t.created < 20000 ? 50 : 0, ok)).then(alive => { if (alive) terms.set(t.id, t); else forget(t); }));
  }
  await Promise.race([Promise.all(jobs), new Promise(ok => setTimeout(ok, 8000))]);
  return terms.size;
}
export const need = id => { const t = terms.get(id); if (!t) throw new Bad('The terminal no longer exists.'); return t; };
const send = (t, type, s) => { if (t.exit !== null && type !== 'K') return; const f = frame(type, Buffer.from(s)); t.sock ? t.sock.write(f) : t.queue.push(f); };
export const input = (t, s) => { t.lastIn = Date.now(); if (answers(s)) t.answered = t.lastIn; send(t, 'D', s); };
export const resize = (t, rows, cols) => { t.lastIn = Date.now(); t.rows = dim(rows, 40); t.cols = dim(cols, 120); sized(t); send(t, 'R', t.rows + ' ' + t.cols); };
export function closeTerm(t) {
  send(t, 'K', ''); terms.delete(t.id); fs.rmSync(file(t, '.json'), { force: true }); emit({ type: 'closed', id: t.id }); hooks.changed();
}
export const running = () => [...terms.values()].filter(t => t.exit === null);
