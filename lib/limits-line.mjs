// Runs in front of the user's own status line command (see statusLine() in limits.mjs). Passes stdin on byte for byte, then
// keeps only the limit numbers of this session. It never fails: the status line must stay as it was.
import fs from 'node:fs';
import path from 'node:path';

const parts = []; process.stdout.on('error', () => {}); process.stdin.on('error', () => {});
for await (const c of process.stdin) { parts.push(c); process.stdout.write(c); }
process.stdout.end();
try {
  const o = JSON.parse(Buffer.concat(parts)), dir = process.argv[2], id = o.session_id, l = {};
  for (const k of ['five_hour', 'seven_day']) { const w = o.rate_limits?.[k]; if (Number.isFinite(w?.used_percentage) && Number.isFinite(w.resets_at)) l[k] = { used: w.used_percentage, resetsAt: w.resets_at }; }
  if (dir && /^[0-9a-f-]{36}$/i.test(id) && Object.keys(l).length) {
    const file = path.join(dir, id + '.json'), tmp = file + '.' + process.pid + '.tmp';
    // the line is redrawn on a timer too; only time spent on the API since then means that the numbers are fresh
    const api = o.cost?.total_api_duration_ms ?? null; let old = null; try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    // a window that disappears has passed its reset, which is not a new measurement of the other one
    const same = old && old.api === api && Object.entries(l).every(([k, w]) => old.limits?.[k]?.used === w.used && old.limits[k].resetsAt === w.resetsAt);
    if (!same) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(tmp, JSON.stringify({ at: Date.now(), api, limits: l }), { mode: 0o600 }); fs.renameSync(tmp, file); }
  }
} catch {}
