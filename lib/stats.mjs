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
async function scan(file) { // { day: { model: [output, input, messages] } }
  const out = {}, seen = new Set();
  for await (const l of lines(file)) {
    if (!l.includes('"usage"') || !l.includes('"assistant"')) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    const m = o.message, u = m?.usage, d = day(o.timestamp);
    if (o.type !== 'assistant' || !u || !d || m.model === '<synthetic>' || seen.has(m.id)) continue; // one answer spans several lines
    if (m.id) seen.add(m.id);
    const c = (out[d] ||= {})[m.model || '?'] ||= [0, 0, 0];
    c[0] += u.output_tokens || 0; c[1] += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0); c[2]++;
  }
  return out;
}
export function stats() { return job ||= build().finally(() => { job = null; }); }
async function build() {
  if (!cache) try { cache = JSON.parse(await fs.readFile(FILE, 'utf8')); } catch { cache = {}; }
  const hist = [...(await getHistory()).values(), ...helpers()].filter(h => h.tool === 'claude' || LINE[h.tool]?.usage), next = {}, days = {}, models = {}, folders = {}, agents = {}; let dirty = false;
  for (const h of hist) {
    const st = await fs.stat(h.file).catch(() => null); if (!st) continue;
    const key = st.mtimeMs + ':' + st.size, old = cache[h.file];
    const e = next[h.file] = old?.key === key ? old : (dirty = true, { key, d: await (h.tool === 'claude' ? scan(h.file) : scanOther(h.file, LINE[h.tool].usage)).catch(() => ({})) });
    for (const [d, ms] of Object.entries(e.d)) for (const [m, v] of Object.entries(ms)) {
      const D = days[d] ||= { out: 0, in: 0, msgs: 0, s: new Set() }; D.out += v[0]; D.in += v[1]; D.msgs += v[2]; D.s.add(h.sessionId);
      for (const [o, k] of [[models, m], [folders, h.cwd], [agents, h.tool]]) { const x = (o[k] ||= {})[d] ||= [0, 0, 0]; v.forEach((n, i) => { x[i] += n; }); }
    }
  }
  if (dirty) { cache = next; const tmp = FILE + '.tmp'; fss.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 }); fss.renameSync(tmp, FILE); }
  return { days: Object.fromEntries(Object.entries(days).map(([d, v]) => [d, { ...v, s: v.s.size }])), models, folders, agents };
}
