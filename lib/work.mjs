// What Claude sessions are doing in the background: dynamic workflows and subagents. Read only.
// <session>/subagents/workflows/<run>/  journal + one file per agent, while it runs
// <session>/workflows/<run>.json        written when the workflow ends
// <session>/subagents/agent-*.meta.json finished: true when a subagent ends
import fs from 'node:fs/promises';
import path from 'node:path';

const QUIET = 45 * 60e3; // no writes for this long: the program was closed in the middle
const ls = d => fs.readdir(d).catch(() => []);
const stat = f => fs.stat(f).catch(() => null);
const json = async f => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };

// output tokens and the last tool of an agent; only the new part of the file is read
const seen = new Map();
async function progress(file) {
  const st = await stat(file); if (!st) return null;
  let c = seen.get(file); if (!c || st.size < c.at) seen.set(file, c = { at: 0, rest: Buffer.alloc(0), ids: new Map(), tokens: 0, tool: '', model: '' });
  if (st.size > c.at) {
    const fh = await fs.open(file, 'r'); try { while (c.at < st.size) {
      const b = Buffer.alloc(Math.min(4 << 20, st.size - c.at)), { bytesRead } = await fh.read(b, 0, b.length, c.at); if (!bytesRead) break; c.at += bytesRead;
      const all = Buffer.concat([c.rest, b.subarray(0, bytesRead)]), end = all.lastIndexOf(10); c.rest = Buffer.from(all.subarray(end + 1));
      for (const l of all.subarray(0, Math.max(0, end)).toString().split('\n')) { if (!l.includes('"assistant"')) continue; let o; try { o = JSON.parse(l); } catch { continue; } const m = o.message; if (o.type !== 'assistant' || !m) continue;
        const n = m.usage?.output_tokens || 0, id = m.id || o.uuid; c.tokens += n - (c.ids.get(id) || 0); c.ids.set(id, n); c.model = m.model || c.model; for (const x of Array.isArray(m.content) ? m.content : []) if (x.type === 'tool_use') c.tool = x.name; }
    } } finally { await fh.close(); }
  }
  return { tokens: c.tokens, tool: c.tool, model: c.model, updated: st.mtimeMs, started: st.birthtimeMs };
}

// the start record of a workflow sits in the session's own file; searched once, from the end
const names = new Map();
async function origin(file, run) {
  if (names.has(run)) return names.get(run); let v = null; const st = await stat(file), CH = 8 << 20; if (!st) return null; const fh = await fs.open(file, 'r');
  try { let tail = ''; for (let end = st.size; end > 0 && !v; end -= CH) { const from = Math.max(0, end - CH), b = Buffer.alloc(end - from); await fh.read(b, 0, b.length, from); const L = (b.toString() + tail).split('\n'); tail = from ? L.shift() : ''; if (tail.length > 64e6) tail = '';
    for (const l of L.reverse()) { if (!l.includes(run) || !l.includes('workflowName')) continue; try { const r = JSON.parse(l).toolUseResult; if (r?.runId === run) { v = { name: r.workflowName || '', summary: r.summary || '', script: r.scriptPath || '' }; break; } } catch {} } } } finally { await fh.close(); }
  if (v) { const s = v.script && await fs.readFile(v.script, 'utf8').catch(() => ''), i = s ? s.indexOf('phases') : -1; v.phases = i < 0 ? [] : [...s.slice(i, s.indexOf(']', i)).matchAll(/title\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/g)].map(m => m[2]); names.set(run, v); }
  return v;
}
async function workflow(file, dir, run) {
  const files = await ls(dir), jl = (await fs.readFile(path.join(dir, 'journal.jsonl'), 'utf8').catch(() => '')).split('\n'), agents = new Map(); let updated = 0;
  for (const l of jl) { let o; try { o = JSON.parse(l); } catch { continue; } if (!o.agentId) continue; const a = agents.get(o.agentId) || {}; if (o.label) a.label = o.label; if (o.phase) a.phase = o.phase; if ('result' in o || o.type === 'result') a.done = true; if (o.type === 'error' || o.type === 'failed') a.done = a.failed = true; agents.set(o.agentId, a); }
  const list = [];
  for (const f of files.filter(f => /^agent-[\w-]+\.jsonl$/.test(f))) { const id = f.slice(6, -6), p = await progress(path.join(dir, f)), a = agents.get(id) || {}; if (!p) continue; updated = Math.max(updated, p.updated); const m = a.label ? null : await json(path.join(dir, `agent-${id}.meta.json`)); list.push({ id, label: a.label || m?.description || id, phase: a.phase || m?.workflowPhase || '', done: !!a.done, failed: !!a.failed, ...p }); }
  const o = await origin(file, run) || { name: '', summary: '', phases: [] }, st = await stat(path.join(dir, 'journal.jsonl')) || await stat(dir); updated = Math.max(updated, st?.mtimeMs || 0);
  list.sort((a, b) => a.started - b.started); const open = list.filter(a => !a.done), now = (open.at(-1) || list.at(-1))?.phase || '';
  return { run, name: o.name || run, summary: o.summary, phases: o.phases, phase: now, step: Math.max(0, o.phases.indexOf(now)) + 1, agents: list, done: list.filter(a => a.done).length, tokens: list.reduce((n, a) => n + a.tokens, 0), started: st?.birthtimeMs || 0, updated };
}

const over = new Set(), past = new Map(); // finished ones never change
export async function workOf(file) {
  const base = file.replace(/\.jsonl$/, ''), sub = path.join(base, 'subagents'), out = { workflows: [], agents: [], recent: [] }, now = Date.now();
  for (const f of await ls(sub)) {
    const id = /^agent-([\w-]+)\.meta\.json$/.exec(f)?.[1], full = path.join(sub, f); if (!id || over.has(full)) continue;
    const st = await stat(path.join(sub, `agent-${id}.jsonl`)); if (!st) continue; if (now - st.mtimeMs > QUIET) { continue; }
    const m = await json(full); if (!m) continue; if (m.finished) { over.add(full); continue; }
    if (now - st.mtimeMs > 15 * 60e3) continue; const p = await progress(path.join(sub, `agent-${id}.jsonl`)); out.agents.push({ id, label: m.description || m.agentType || id, type: m.agentType || '', ...p });
  }
  const runs = path.join(sub, 'workflows'), ended = new Set((await ls(path.join(base, 'workflows'))).filter(f => /^wf_[\w-]+\.json$/.test(f)).map(f => f.slice(0, -5)));
  for (const r of await ls(runs)) { if (!/^wf_[\w-]+$/.test(r) || ended.has(r)) continue; const dir = path.join(runs, r), j = await stat(path.join(dir, 'journal.jsonl')) || await stat(dir); if (!j || now - j.mtimeMs > 12 * 3600e3) continue; const w = await workflow(file, dir, r); if (now - w.updated < QUIET) out.workflows.push(w); }
  for (const r of ended) { const f = path.join(base, 'workflows', r + '.json'), st = await stat(f); if (!st || now - st.mtimeMs > 86400e3) continue; let v = past.get(f); if (v?.at !== st.mtimeMs) { const o = await json(f); if (!o) continue; past.set(f, v = { at: st.mtimeMs, run: r, name: o.workflowName || r, status: o.status || '', agents: o.agentCount || 0, ms: o.durationMs || 0, tokens: o.totalTokens || (o.workflowProgress || []).reduce((n, x) => n + (x.tokens || 0), 0) }); } out.recent.push(v); }
  out.recent.sort((a, b) => b.at - a.at); out.agents.sort((a, b) => a.started - b.started); out.workflows.sort((a, b) => a.started - b.started); return out;
}
// refreshed in the background, so a slow disk never holds up the list of sessions
const known = new Map();
export function work(file) { const c = known.get(file) || { at: 0, v: null }; known.set(file, c); if (!c.busy && Date.now() - c.at > 2500) { c.busy = true; workOf(file).then(v => { c.v = v; }, e => console.error('work', e.message)).finally(() => { c.busy = false; c.at = Date.now(); }); } return c.v; }
export async function agentFile(file, id, run) {
  if (!/^[\w-]{4,60}$/.test(id) || (run && !/^wf_[\w-]+$/.test(run))) return null; const f = path.join(file.replace(/\.jsonl$/, ''), 'subagents', ...(run ? ['workflows', run] : []), `agent-${id}.jsonl`); return await stat(f) ? f : null;
}
