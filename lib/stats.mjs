// Usage from local conversations. The result per file is kept, so only changed files are read.
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { getHistory, helpers, lines } from './sessions.mjs';
import { LINE } from './agents.mjs';
import { DATA } from './store.mjs';

const FILE = path.join(DATA, 'stats-cache.json');
let cache = null, job = null;
const day = t => { const d = new Date(t); return isNaN(d) ? null : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

async function scanOther(file, usage) {
  const out = {}, seen = new Set();
  for await (const l of lines(file)) { if (!/usage|tokens/i.test(l)) continue; let o; try { o = JSON.parse(l); } catch { continue; } const u = usage(o), d = u && day(u.at); if (!d || (u.id && seen.has(u.id))) continue; if (u.id) seen.add(u.id); const c = (out[d] ||= {})[u.model || '?'] ||= [0, 0, 0]; c[0] += u.out || 0; c[1] += Math.max(0, u.in || 0); c[2]++; }
  return out;
}
// { day: { model: [output, input, messages] } }, and answers with an ID apart, { day: { model: { id: [output, input] } } }:
// a copy of a conversation repeats them in another file, and there they must not count again
async function scan(file) {
  const out = {}, ids = {}, seen = new Map();
  for await (const l of lines(file)) {
    if (!l.includes('"usage"') || !l.includes('"assistant"')) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    const m = o.message, u = m?.usage, d = day(o.timestamp);
    if (o.type !== 'assistant' || !u || !d || m.model === '<synthetic>') continue;
    const v = [u.output_tokens || 0, (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0)];
    if (m.id) { const old = seen.get(m.id); if (old) [old[0], old[1]] = v; else { seen.set(m.id, v); ((ids[d] ||= {})[m.model || '?'] ||= {})[m.id] = v; } continue; } // one answer spans several lines, with the same or a growing number
    const c = (out[d] ||= {})[m.model || '?'] ||= [0, 0, 0]; c[0] += v[0]; c[1] += v[1]; c[2]++;
  }
  return { d: out, ids };
}
export function stats() { return job ||= build().finally(() => { job = null; }); }
async function build() {
  if (!cache) try { cache = JSON.parse(await fs.readFile(FILE, 'utf8')); } catch { cache = {}; }
  const hist = [...(await getHistory()).values(), ...helpers()].filter(h => h.tool === 'claude' || LINE[h.tool]?.usage), next = {}, days = {}, models = {}, folders = {}, agents = {}, once = new Set(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone; let dirty = false;
  for (const h of hist) {
    const st = await fs.stat(h.file).catch(() => null); if (!st) continue;
    const key = ['v2', zone, st.mtimeMs, st.size].join(':'), old = cache[h.file];
    const e = next[h.file] = old?.key === key ? old : (dirty = true, { key, ...await (h.tool === 'claude' ? scan(h.file) : scanOther(h.file, LINE[h.tool].usage).then(d => ({ d }))).catch(() => ({ d: {} })) });
    const sums = Object.entries(e.d).flatMap(([d, ms]) => Object.entries(ms).map(([m, v]) => [d, m, v]));
    for (const [d, ms] of Object.entries(e.ids || {})) for (const [m, l] of Object.entries(ms)) { const c = [0, 0, 0]; for (const [id, v] of Object.entries(l)) if (!once.has(id)) { once.add(id); c[0] += v[0]; c[1] += v[1]; c[2]++; } if (c[2]) sums.push([d, m, c]); }
    for (const [d, m, v] of sums) {
      const D = days[d] ||= { out: 0, in: 0, msgs: 0, s: new Set() }; D.out += v[0]; D.in += v[1]; D.msgs += v[2]; D.s.add(h.sessionId);
      for (const [o, k] of [[models, m], [folders, h.cwd], [agents, h.tool]]) { const x = (o[k] ||= {})[d] ||= [0, 0, 0]; v.forEach((n, i) => { x[i] += n; }); }
    }
  }
  if (dirty) { cache = next; const tmp = FILE + '.tmp'; fss.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 }); fss.renameSync(tmp, FILE); }
  return { days: Object.fromEntries(Object.entries(days).map(([d, v]) => [d, { ...v, s: v.s.size }])), models, folders, agents };
}
