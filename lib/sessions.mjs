// Reading sessions. Read only: `claude agents --json --all` and ~/.claude/projects/*.jsonl
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { LINE, DOC } from './agents.mjs';
import { db, DATA } from './store.mjs';
import { gone } from './util.mjs';

export const ROOT = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const HEAD = 128 * 1024, TAIL = 256 * 1024;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- what is running now ----------
// When Claude does not answer, the last list stays, without sessions whose process is gone: an empty one would say that nothing is open.
// unsure: it exists but has not answered since the start, so there is no list to go by.
let live = { list: [], error: null, unsure: false }, liveAt = 0, pending = null, known = false;
export function getLive(now = false) {
  if (pending) return pending;
  if (!now && Date.now() - liveAt < 1500) return Promise.resolve(live);
  return pending = new Promise(res => execFile('claude', ['agents', '--json', '--all'],
    { timeout: 15000, maxBuffer: 16e6, cwd: os.homedir() }, (err, out) => {
      try {
        if (err) throw err;
        const list = JSON.parse(out);
        if (!Array.isArray(list)) throw new Error('unexpected format');
        live = { list, error: null, unsure: false }; known = true;
      } catch (e) {
        live = { list: live.list.filter(a => !a.pid || !gone(a.pid)), unsure: !known && e.code !== 'ENOENT', error: e.code === 'ENOENT' ? 'The command "claude" was not found in PATH.'
          : 'The status of sessions is not available. Try "claude update". (' + String(e.message).split('\n')[0].slice(0, 160) + ')' };
      }
      liveAt = Date.now(); pending = null; res(live);
    }));
}

// ---------- history ----------
async function readPart(file, start, len) {
  const fh = await fs.open(file, 'r');
  try {
    const b = Buffer.alloc(len), { bytesRead } = await fh.read(b, 0, len, start);
    return b.toString('utf8', 0, bytesRead);
  } finally { await fh.close(); }
}
const parseLine = l => { try { const o = JSON.parse(l); return o && typeof o === 'object' ? o : null; } catch { return null; } };
const src = new Map(); // file -> agent
const lineOf = f => LINE[src.get(f)];
const norm = (o, f) => o && lineOf(f) ? lineOf(f).norm(o) : o;
const parse = (txt, f) => txt.split('\n').map(l => norm(parseLine(l), f)).filter(Boolean);

export function textOf(o, side = false) {
  if ((o.type !== 'user' && o.type !== 'assistant') || o.isMeta || (o.isSidechain && !side)) return '';
  const c = o.message?.content;
  const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(x => x?.type === 'text').map(x => x.text).join('\n') : '';
  // slash commands and internal reminders are not conversation
  return /^\s*<(command-|local-command|system-reminder|ide_|task-notification)/.test(t) ? '' : t.trim();
}
export const slug = p => p.replace(/[^a-zA-Z0-9]/g, '-'); // how Claude Code names the folder of a project
const flat = (s, n) => s.replace(/\s+/g, ' ').slice(0, n);

const cache = new Map();
async function readMeta(file) {
  const st = await fs.stat(file), key = st.mtimeMs + ':' + st.size, hit = cache.get(file);
  if (hit?.key === key) return hit.meta;
  const tool = src.get(file) || 'claude', line = LINE[tool]; let meta;
  if (DOC[tool]) {
    const o = await DOC[tool].load(file).catch(() => null), first = o?.messages.find(m => m.text)?.text || '';
    meta = o && UUID.test(o.meta.sessionId) ? { branch: '', ...o.meta, tool, file, title: flat(o.meta.title || first, 140), last: flat(o.messages.findLast(m => m.text)?.text || '', 220), start: st.birthtimeMs, updated: o.meta.updated || st.mtimeMs } : null;
    dirty = true;
  } else {
    const about = line?.about ? await line.about(file) : {}, head = parse(await readPart(file, 0, Math.min(HEAD, st.size)), file);
    const tail = st.size > HEAD ? parse(await readPart(file, Math.max(0, st.size - TAIL), Math.min(TAIL, st.size)), file) : [];
    let custom = about.title || '', ai = '', first = '', last = '', cwd = about.cwd || '', branch = '', id = line ? line.id(file) : path.basename(file, '.jsonl'), state = '', hidden = false, parent = '', place = about.place || '', limit = null, start = 0;
    let home = false; const dir = path.basename(path.dirname(file));
    for (const o of [...head, ...tail]) {
      if (o.type === 'custom-title') custom = o.customTitle || custom;
      if (o.type === 'ai-title') ai = o.aiTitle || ai;
      if (o.type === 'summary') ai = o.summary || ai;
      if (o.type === 'meta') { start ||= o.start || 0; id = o.id || id; hidden ||= !!o.hidden; parent ||= o.parent || ''; place ||= o.place || ''; }
      if (line && o.state) state = o.state;
      // a session can move to another folder; it resumes only from the one its file is stored under
      if (o.cwd && (!cwd || (!line && !home && slug(o.cwd) === dir))) { cwd = o.cwd; home = slug(cwd) === dir; }
      if (o.gitBranch) branch = o.gitBranch;
      // stopped because the limit is used up, until the agent answers again
      const lim = line ? o.limit : o.isApiErrorMessage && o.error === 'rate_limit' && !o.isSidechain ? { until: (o.quotaLimits?.resetsAt || 0) * 1000, type: o.quotaLimits?.rateLimitType, at: Date.parse(o.timestamp) || 0 } : null;
      if (lim) limit = lim; else if (o.type === 'assistant' && !o.isSidechain && !o.isApiErrorMessage) limit = null;
      const t = textOf(o);
      if (t) { if (!first && o.type === 'user') first = t; last = t; }
    }
    meta = UUID.test(id) && (first || last || custom || ai) ? { sessionId: id, tool, file, cwd, branch, place, state, hidden, parent, limit, start: start || st.birthtimeMs, title: flat(custom || ai || first || last, 140), last: flat(last, 220), updated: st.mtimeMs } : null;
  }
  cache.set(file, { key, meta });
  return meta;
}
// large documents are parsed once; what was found is kept between restarts
const DOCS = path.join(DATA, 'docs-cache.json'); let dirty = false, warm = false;
async function warmUp() { warm = true; try { for (const [f, v] of Object.entries(JSON.parse(await fs.readFile(DOCS, 'utf8')))) if (v?.key) cache.set(f, v); } catch {} }
async function keepDocs() { dirty = false; const o = Object.fromEntries([...cache].filter(([f]) => DOC[src.get(f)])); await fs.writeFile(DOCS + '.tmp', JSON.stringify(o), { mode: 0o600 }).then(() => fs.rename(DOCS + '.tmp', DOCS)).catch(() => {}); }

let index = new Map(), hiddenOnes = [], busyIndex = null;
export const getHistory = () => busyIndex ||= readHistory().finally(() => { busyIndex = null; });
async function readHistory() {
  if (!warm) await warmUp();
  const files = [], off = new Set(db.settings.off || []);
  for (const d of await fs.readdir(ROOT, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory()) continue;
    for (const f of await fs.readdir(path.join(ROOT, d.name)).catch(() => []))
      if (f.endsWith('.jsonl') && UUID.test(f.slice(0, -6))) files.push(path.join(ROOT, d.name, f));
  }
  for (const [tool, a] of Object.entries({ ...LINE, ...DOC })) if (!off.has(tool)) for (const f of await a.files().catch(() => [])) { src.set(f, tool); files.push(f); }
  const next = new Map(), hid = [];
  for (let i = 0; i < files.length; i += 32)
    for (const m of await Promise.all(files.slice(i, i + 32).map(f => readMeta(f).catch(() => null))))
      if (m?.hidden) hid.push(m); else if (m && !(next.get(m.sessionId)?.updated > m.updated)) next.set(m.sessionId, m);
  if (dirty) await keepDocs();
  hiddenOnes = hid; return index = next;
}
export const helpers = () => hiddenOnes; // conversations of subagents, counted only in statistics
// the file path always comes from the index, never from the request
export async function find(id) { return index.get(id) || (await getHistory()).get(id) || null; }

const newest = (m, cut = false) => Object.assign(m.slice(-150), { cut: cut || m.length > 150 }); // cut: there are older ones
export async function getMessages(id, sideFile = null) { // sideFile: conversation of one subagent
  const h = sideFile ? { tool: 'claude', file: sideFile } : await find(id);
  if (!h) return [];
  if (DOC[h.tool]) return newest((await DOC[h.tool].load(h.file).catch(() => null))?.messages || []);
  const st = await fs.stat(h.file), len = Math.min(st.size, 4 * 1024 * 1024), msgs = [];
  for (const o of parse(await readPart(h.file, st.size - len, len), h.file)) {
    if (o.isSidechain && !sideFile) continue;
    if (o.uuid && msgs.length && o.type === 'user' && !textOf(o)) msgs.at(-1).uuid = o.uuid; // tool results belong to the answer
    const text = textOf(o, !!sideFile), prev = msgs[msgs.length - 1];
    const tools = o.type === 'assistant' && Array.isArray(o.message?.content)
      ? o.message.content.filter(x => x?.type === 'tool_use').map(x => x.name) : [];
    if (text) msgs.push({ role: o.type, text: text.slice(0, 20000), tools, uuid: o.uuid });
    else if (tools.length) {
      if (prev?.role === 'assistant') { prev.tools.push(...tools); prev.uuid = o.uuid; }
      else msgs.push({ role: 'assistant', text: '', tools, uuid: o.uuid });
    }
  }
  return newest(msgs, st.size > len);
}

// line by line, so huge conversations do not fill the memory; TextDecoder keeps letters whole at block borders
export async function* lines(file) {
  const dec = new TextDecoder(); let parts = [];
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) {
    const seg = dec.decode(chunk, { stream: true }).split('\n');
    if (seg.length === 1) { parts.push(seg[0]); continue; }
    yield parts.join('') + seg[0]; parts = [seg.pop()];
    for (let i = 1; i < seg.length; i++) yield seg[i];
  }
  if (parts.length) yield parts.join('');
}

// search through the whole text of conversations, newest first
export async function search(q, cancelled) {
  const needle = q.toLowerCase(), out = [];
  // the same text as it looks inside JSON (quotes, slashes)
  const raw = JSON.stringify(needle).slice(1, -1);
  const files = [...(await getHistory()).values()].sort((a, b) => b.updated - a.updated);
  for (const h of files) {
    if (cancelled() || out.length >= 100) break;
    try {
      if (DOC[h.tool]) {
        await new Promise(r => setImmediate(r)); if (DOC[h.tool].raw && !(await fs.readFile(h.file, 'utf8')).toLowerCase().includes(raw)) continue;
        const t = (await DOC[h.tool].load(h.file))?.messages.map(m => m.text).find(t => t.toLowerCase().includes(needle)); if (!t) continue; const at = t.toLowerCase().indexOf(needle);
        out.push({ sessionId: h.sessionId, snippet: (at > 50 ? '…' : '') + flat(t.slice(Math.max(0, at - 50), at + 160), 200) }); continue;
      }
      for await (const line of lines(h.file)) {
        if (cancelled()) break;
        if (!line.toLowerCase().includes(raw)) continue;
        const o = norm(parseLine(line), h.file), t = o ? textOf(o) : '', at = t.toLowerCase().indexOf(needle);
        if (at < 0) continue;
        out.push({ sessionId: h.sessionId, snippet: (at > 50 ? '…' : '') + flat(t.slice(Math.max(0, at - 50), at + 160), 200) });
        break;
      }
    } catch {} // the file was deleted in the meantime
  }
  return out;
}

// Copy of a Claude conversation up to one answer: a new file, the original is only read.
export async function copyUntil(id, uuid, newId) {
  const h = await find(id); if (!h || h.tool !== 'claude') return null;
  const to = path.join(path.dirname(h.file), newId + '.jsonl'), out = []; let hit = false;
  for await (const l of lines(h.file)) {
    const o = parseLine(l); if (!o) continue;
    if (hit && o.type === 'user' && !o.isMeta && textOf(o)) break; // the next question starts here
    if (o.type === 'custom-title' || o.type === 'ai-title' || o.type === 'agent-name') continue;
    if (hit && o.type !== 'assistant' && o.type !== 'user') continue;
    if (o.sessionId) o.sessionId = newId; out.push(JSON.stringify(o)); if (o.uuid === uuid) hit = true;
  }
  if (!hit) return null;
  await fs.writeFile(to, out.join('\n') + '\n', { mode: 0o600, flag: 'wx' }); return h;
}
