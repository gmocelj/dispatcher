// How much of each subscription limit is used, only from what the agents leave on this computer. Nothing is requested.
// Codex writes its limits into the conversation. Claude Code gives them only to a status line command, so sessions started here
// get one that notes the numbers and then runs the user's own. Copilot and Antigravity record none, so they are not shown.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME } from './util.mjs';
import { DATA } from './store.mjs';

const DIR = path.join(DATA, 'limits'), LINE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'limits-line.mjs');
const STALE = 30 * 60e3, KEEP = 8 * 864e5; // no known window is longer than a week
const CLAUDE = { five_hour: 300, seven_day: 10080 };

export function windowName(min) {
  const h = Math.round(min / 60), d = Math.round(min / 1440); // some versions write 299 instead of 300
  return d === 7 ? 'week' : h < 1 ? Math.round(min) + ' minutes' : h < 24 ? h + (h === 1 ? ' hour' : ' hours') : d + (d === 1 ? ' day' : ' days');
}
// one measurement, or null when anything about it is not as expected
function measured(minutes, used, resetsAt, at) {
  if (![minutes, used, resetsAt, at].every(Number.isFinite) || minutes <= 0 || used < 0 || at <= 0 || resetsAt <= at || resetsAt - at > minutes * 60e3 * 1.1 + 36e5) return null;
  return { name: windowName(minutes), minutes, used: used >= 100 ? 100 : Math.min(99, Math.round(used)), resetsAt, at };
}
// the newest measurement of every window; those past their reset say nothing any more
export function newest(list, now = Date.now()) {
  const by = new Map();
  for (const m of list) if (m && m.resetsAt > now && m.at <= now + 60e3 && !(by.get(m.name)?.at >= m.at)) by.set(m.name, m);
  return [...by.values()].sort((a, b) => a.minutes - b.minutes).map(({ minutes, ...m }) => ({ ...m, stale: now - m.at > STALE }));
}

// ---------- Codex ----------
export function codexLimits(text) { // the last record that has numbers; some plans write empty ones
  const L = text.split('\n');
  for (let i = L.length - 1; i >= 0; i--) {
    if (!L[i].includes('"token_count"')) continue;
    let o; try { o = JSON.parse(L[i]); } catch { continue; }
    const r = o?.payload?.rate_limits, at = Date.parse(o?.timestamp); if (o?.payload?.type !== 'token_count' || !r || /^codex_/.test(r.limit_id || '')) continue; // codex_…: extra limit of one model
    const out = [r.primary, r.secondary].map(w => w && measured(w.window_minutes, w.used_percent, Number.isFinite(w.resets_at) ? w.resets_at * 1000 : at + w.resets_in_seconds * 1000, at)).filter(Boolean);
    if (out.length) return out;
  }
  return [];
}
async function tail(file, max) {
  const fh = await fsp.open(file, 'r');
  try { const { size } = await fh.stat(), len = Math.min(size, max), b = Buffer.alloc(len), { bytesRead } = await fh.read(b, 0, len, size - len); return b.toString('utf8', 0, bytesRead); } finally { await fh.close(); }
}
let seen = new Map(); // file -> what was read and when it had changed
async function cached(next, file, key, read) { const old = seen.get(file), v = old?.key === key ? old : { key, list: await read().catch(() => []) }; next.set(file, v); return v.list; }

// ---------- Claude ----------
export function claudeLimits(text) {
  let o; try { o = JSON.parse(text); } catch { return []; }
  return Object.entries(CLAUDE).map(([k, min]) => { const w = o?.limits?.[k]; return w && measured(min, w.used, w.resetsAt * 1000, o.at); }).filter(Boolean);
}
async function claudeFiles(next, now) {
  const out = [];
  for (const n of await fsp.readdir(DIR).catch(() => [])) {
    const f = path.join(DIR, n), st = await fsp.stat(f).catch(() => null); if (!st?.isFile()) continue;
    if (now - st.mtimeMs > KEEP || (n.endsWith('.tmp') && now - st.mtimeMs > 60e3)) { await fsp.rm(f, { force: true }).catch(() => {}); continue; }
    if (n.endsWith('.json')) out.push(...await cached(next, f, st.mtimeMs + ':' + st.size, () => fsp.readFile(f, 'utf8').then(claudeLimits)));
  }
  return out;
}

// sessions: everything known from history, subagents included
export async function limits(sessions, now = Date.now()) {
  const next = new Map(), claude = await claudeFiles(next, now), codex = [];
  for (const h of sessions) {
    if (now - h.updated > KEEP) continue;
    if (h.tool === 'codex') codex.push(...await cached(next, h.file, h.updated, () => tail(h.file, 1 << 20).then(codexLimits)));
    // refused because the window is used up; this is seen in every session, wherever it was started
    else if (h.tool === 'claude' && CLAUDE[h.limit?.type]) claude.push(measured(CLAUDE[h.limit.type], 100, h.limit.until, h.limit.at));
  }
  seen = next;
  return [['claude', claude], ['codex', codex]].map(([agent, l]) => ({ agent, windows: newest(l, now) })).filter(a => a.windows.length);
}

// ---------- status line for sessions started here ----------
function readJson(file) { // {} when there is no file, null when it cannot be understood
  let f;
  try { f = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK); const st = fs.fstatSync(f); if (!st.isFile() || st.size > 2e6) return null; const o = JSON.parse(fs.readFileSync(f, 'utf8')); return o && typeof o === 'object' ? o : null; }
  catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? {} : null; } finally { if (f !== undefined) fs.closeSync(f); }
}
const quote = s => "'" + s.replace(/'/g, "'\\''") + "'";
// The user's command stays in the same shell with the same input; if the note taker cannot start, `cat` passes the input on.
// null = leave the status line alone. A project's own command is never copied: it must stay behind Claude's question about trust.
export function statusLine(cwd) {
  const user = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'settings.json'), mine = readJson(user); if (!mine) return null;
  for (let d = cwd; ; d = path.dirname(d)) {
    if (d !== HOME || d === cwd) for (const n of ['settings.json', 'settings.local.json']) { const f = path.join(d, '.claude', n), o = f === user ? {} : readJson(f); if (!o || 'statusLine' in o) return null; }
    if (d === path.dirname(d)) break;
  }
  const own = mine.statusLine, note = quote(process.execPath) + ' ' + quote(LINE) + ' ' + quote(DIR);
  if (own == null) return { type: 'command', command: note + ' >/dev/null 2>&1' };
  if (own.type !== 'command' || typeof own.command !== 'string' || !own.command.trim() || /\\\s*$/.test(own.command)) return null;
  return { ...own, command: '{ ' + note + ' 2>/dev/null || cat; } | {\n' + own.command + '\n}' };
}
