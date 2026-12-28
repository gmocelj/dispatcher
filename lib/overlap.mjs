// Two active sessions that change the same file. Read only, from the agents' own records.
// A conflict: the same real path edited in both within the last hour. An hour, because an agent works from what it read
// earlier in the conversation, and after a longer pause the warning would mostly be about finished work.
// Files changed by shell commands (sed, git checkout, formatters) are not in the records as edits, so they are not seen.
import fs from 'node:fs/promises';
import path from 'node:path';
import { edited } from './carry.mjs';

export const RECENT = 3600e3;
const STEP = 4 << 20, PART = 1 << 20;
const ls = d => fs.readdir(d).catch(() => []);
const stat = f => fs.stat(f).catch(() => null);
const when = o => Date.parse(o?.timestamp) || 0;

// links are followed; of a path that does not exist, the part that does
async function real(p, n = 0) {
  try { return await fs.realpath(p); } catch {}
  const up = path.dirname(p); if (up === p || n > 60) return p;
  const to = await fs.readlink(p).catch(() => null); return to ? real(path.resolve(up, to), n + 1) : path.join(await real(up, n + 1), path.basename(p));
}

// ---------- one record -> edits and failures ----------
const blocks = o => Array.isArray(o.message?.content) ? o.message.content : [];
const READ = {
  claude: {
    may: /"(?:(?:Multi|Notebook)?Edit|Write)"|"is_error"\s*:\s*true/,
    of: o => o.type === 'assistant' ? { edits: blocks(o).filter(x => x?.type === 'tool_use').map(x => [x.id, x.name, x.input]) } : o.type === 'user' ? { failed: blocks(o).filter(x => x?.type === 'tool_result' && x.is_error).map(x => x.tool_use_id) } : null,
  },
  codex: {
    may: /"turn_context"|\*\*\* (?:Update|Add|Delete) File: /,
    of(o) { const p = o.payload || {}; return o.type === 'turn_context' ? { cwd: p.cwd } : o.type === 'response_item' && /^(function|custom_tool|local_shell)_call$/.test(p.type) ? { edits: [[p.call_id, p.name || 'shell', p.arguments ?? p.input ?? p.action]] } : null; },
  },
  copilot: {
    may: /"toolRequests"|"success"\s*:\s*false/,
    of: o => o.type === 'assistant.message' && Array.isArray(o.data?.toolRequests) ? { edits: o.data.toolRequests.map(r => [r?.toolCallId, r?.name, r?.arguments]) } : o.type === 'tool.execution_complete' && o.data?.success === false ? { failed: [o.data.toolCallId] } : null,
  },
};

// ---------- reading ----------
// where to begin in a large file: found from the end, by the time of the records
async function begin(fh, size, from) {
  for (let at = size - STEP; at > 0; at -= STEP) {
    const b = Buffer.alloc(PART), { bytesRead } = await fh.read(b, 0, PART, at);
    for (const l of b.subarray(0, bytesRead).toString().split('\n').slice(1, -1)) { let t = 0; try { t = when(JSON.parse(l)); } catch {} if (!t) continue; if (t < from) return at; break; }
  }
  return 0;
}
const seen = new Map(); // file -> { at, rest, ino, cwd, used, calls: call ID -> { at, paths } }
async function readNew(tool, { file, cwd }, now) {
  const st = await stat(file); let c = seen.get(file); if (c) c.used = now; if (!st || (!c && now - st.mtimeMs > RECENT)) return;
  if (c && (st.size < c.at || st.ino !== c.ino)) c = null; if (c?.at === st.size) return;
  const { may, of } = READ[tool], fh = await fs.open(file, 'r');
  try {
    if (!c) seen.set(file, c = { at: await begin(fh, st.size, now - RECENT), rest: Buffer.alloc(0), ino: st.ino, cwd, used: now, calls: new Map() });
    while (c.at < st.size) {
      const b = Buffer.alloc(Math.min(PART, st.size - c.at)), { bytesRead } = await fh.read(b, 0, b.length, c.at); if (!bytesRead) break; c.at += bytesRead;
      const all = Buffer.concat([c.rest, b.subarray(0, bytesRead)]), end = all.lastIndexOf(10); c.rest = Buffer.from(all.subarray(end + 1)); if (end < 0) continue;
      for (const l of all.subarray(0, end).toString().split('\n')) {
        if (!may.test(l)) continue; let o, r; try { o = JSON.parse(l); r = o && of(o); } catch { continue; } if (!r) continue;
        if (typeof r.cwd === 'string' && r.cwd) c.cwd = r.cwd;
        for (const id of r.failed || []) c.calls.delete(id); // refused or did not succeed: nothing was written
        const at = Math.min(when(o) || st.mtimeMs, now); if (now - at > RECENT) continue;
        for (const [id, name, input] of r.edits || []) {
          const e = edited(String(name || ''), input); if (!e.files.length) continue; const dir = path.resolve(c.cwd || cwd || '/', e.dir), paths = new Set();
          for (const f of e.files) paths.add(await real(path.resolve(dir, f))); c.calls.set(id || at + ' ' + [...paths], { at, paths: [...paths] });
        }
      }
    }
  } finally { await fh.close(); }
}
async function claudeFiles(file) { // subagents write into their own files, those of workflows one folder deeper
  const sub = path.join(file.replace(/\.jsonl$/, ''), 'subagents'), runs = path.join(sub, 'workflows'), out = [];
  for (const d of [sub, ...(await ls(runs)).filter(r => /^wf_[\w-]+$/.test(r)).map(r => path.join(runs, r))]) for (const f of await ls(d)) if (/^agent-[\w-]+\.jsonl$/.test(f)) out.push(path.join(d, f));
  return out;
}

// session: { id, tool, file, cwd, more: [{ file, cwd }] }; more = records of its subagents, when the agent lists them separately
const parts = new Map(); // session -> its files
export async function read(list, now = Date.now()) {
  for (const s of list) {
    if (!READ[s.tool]) continue; const own = [{ file: s.file, cwd: s.cwd }, ...(s.more || []), ...(s.tool === 'claude' ? (await claudeFiles(s.file)).map(file => ({ file, cwd: s.cwd })) : [])];
    for (const f of own) await readNew(s.tool, f, now).catch(e => console.error('overlap', e.message)); parts.set(s.id, own.map(f => f.file));
  }
  for (const [f, c] of seen) { if (now - c.used > RECENT) { seen.delete(f); continue; } for (const [id, e] of c.calls) if (now - e.at > RECENT) c.calls.delete(id); }
  const ids = new Set(list.map(s => s.id)); for (const id of parts.keys()) if (!ids.has(id)) parts.delete(id);
}

// ---------- comparing ----------
export function compare(list, now = Date.now()) { // from what was already read: session -> [{ file, with, at }]
  const by = new Map(), out = new Map();
  for (const { id } of list) for (const f of parts.get(id) || []) for (const [call, e] of seen.get(f)?.calls || []) if (now - e.at <= RECENT) for (const p of e.paths) {
    const m = by.get(p) || by.set(p, new Map()).get(p), x = m.get(id) || m.set(id, { calls: new Set(), at: 0 }).get(id); x.calls.add(call); x.at = Math.max(x.at, e.at);
  }
  for (const [file, m] of by) if (m.size > 1) for (const [id, a] of m) {
    // a copy of a session repeats its old edits with the same call IDs; only an edit made after that counts
    const w = [...m].filter(([other, b]) => other !== id && (a.calls.size !== b.calls.size || [...a.calls].some(c => !b.calls.has(c)))); if (!w.length) continue;
    const o = { file, with: w.map(x => x[0]).sort(), at: Math.max(a.at, ...w.map(x => x[1].at)) }; out.has(id) ? out.get(id).push(o) : out.set(id, [o]);
  }
  for (const l of out.values()) l.sort((a, b) => b.at - a.at || a.file.localeCompare(b.file)); return out;
}
// the overview gets what is known now; reading goes on in the background, one pass at a time
let busy = false, last = 0;
export function overlaps(list) {
  if (!busy && Date.now() - last > 3000) { busy = true; read(list).catch(e => console.error('overlap', e.message)).finally(() => { busy = false; last = Date.now(); }); }
  return compare(list);
}
