// One day at a glance, only from records on this computer: what was worked on, what finished, what stopped and why, what needs the user.
// Records only grow, so for each file the result per day is kept together with the place where reading stopped.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Bad, HOME } from './util.mjs';
import { DATA } from './store.mjs';
import { LINE, DOC, patch, field, withDb } from './agents.mjs';
import { getHistory, helpers, textOf } from './sessions.mjs';
import { edited, hide } from './carry.mjs';
import { between } from './git.mjs';

const FILE = path.join(DATA, 'today-cache.json'), VERSION = 1, BACK = 30;
const two = n => String(n).padStart(2, '0');
export const dayOf = t => { const d = new Date(t); return isNaN(d) ? '' : d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); };
const shift = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + n); };
export const bounds = day => [+shift(day, 0), +shift(day, 1)]; // a day may have 23 or 25 hours

// ---------- what one file says about each day ----------
export const plain = (s, n = 240) => {
  const t = hide(String(s)).text.replace(/(```|~~~)[\s\S]*?(\1|$)/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\|?[\s:|-]+\|[\s:|-]*$)/gm, '').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).replace(/[\uD800-\uDBFF]$/, '') + '…' : t;
};
const fresh = () => ({ off: 0, days: {}, pend: {}, ids: {} });
function at(s, t) { // the record of that day; null when there is no usable time
  const ms = typeof t === 'number' ? t : Date.parse(t), k = ms > 0 ? dayOf(ms) : ''; if (!k) return null;
  const d = s.days[k] ||= { a: ms, b: ms, n: 0, o: null, f: {}, last: '', end: null }; if (ms < d.a) d.a = ms; if (ms > d.b) d.b = ms; return d;
}
const end = (d, k, more) => { d.end = { k, ...more }; };
const add = (s, d, files) => { for (const f of files) if (f && (path.isAbsolute(f) || s.cwd)) d.f[path.resolve(s.cwd || '/', f)] = 1; };
const calls = (s, id, name, input, ask) => { const e = edited(name, input), files = new Set(e.files.map(f => e.dir ? path.resolve(s.cwd || '/', e.dir, f) : f)); if (id && (files.size || ask)) s.pend[id] = { f: [...files], ...(ask ? { ask: 1 } : {}) }; };
function result(s, d, id, ok) { const p = s.pend[id]; if (!p) return; delete s.pend[id]; if (ok) add(s, d, p.f); }
const asked = s => Object.values(s.pend).some(p => p.ask);
function spent(s, d, id, n) { // one answer spans several lines, with the same or a growing number
  if (typeof n !== 'number') return; d.o = (d.o || 0) + n - (s.ids[id] || 0); if (!id) return;
  s.ids[id] = n; const k = Object.keys(s.ids); if (k.length > 400) for (const x of k.slice(0, 200)) delete s.ids[x];
}
const TAG = /^\s*<(command-|local-command|system-reminder|ide_|task-notification|teammate-message|bash-)/;
const READ = {
  claude(s, o) {
    if (o.type !== 'user' && o.type !== 'assistant') return; if (o.forkedFrom && o.forkedFrom.sessionId !== s.id) return; // copied from another conversation
    if (s.copied && Date.parse(o.timestamp) < s.copied) return; // the same for a copy that Dispatcher made
    const c = o.message?.content, list = Array.isArray(c) ? c.filter(Boolean) : typeof c === 'string' ? [{ type: 'text', text: c }] : [], side = !!o.isSidechain || s.side; if (o.cwd) s.cwd ||= o.cwd;
    if (s.carried && !o.entrypoint) return; // the part that Dispatcher itself wrote when it carried the conversation over
    if (o.type === 'user') {
      const res = list.filter(x => x.type === 'tool_result'), text = list.filter(x => x.type === 'text').map(x => String(x.text || ''));
      if (res.length) {
        const d = at(s, o.timestamp); if (!d) return; for (const x of res) result(s, d, x.tool_use_id, !x.is_error);
        // edits made by a command; a build or a checkout touches many files, and that is not an edit
        const b = o.toolUseResult?.bashEditDiff; if (b && !b.shared && !b.moreFiles && Array.isArray(b.changedFiles)) add(s, d, b.changedFiles.filter(f => typeof f === 'string')); if (!side) end(d, 'open');
      }
      if (side || o.isMeta || o.isCompactSummary) return;
      if (text.some(t => t.startsWith('[Request interrupted by user'))) { const d = at(s, o.timestamp); if (d) { s.pend = {}; end(d, 'interrupted'); } return; }
      if (res.length || (o.origin?.kind && o.origin.kind !== 'human')) return;
      if (!text.some(t => t.trim() && (!TAG.test(t) || (o.origin && /^\s*<command-/.test(t)))) && !list.some(x => x.type === 'image')) return;
      const d = at(s, o.timestamp); if (d) { d.n++; end(d, 'open'); } return;
    }
    if (o.isApiErrorMessage) { if (side) return; const d = at(s, o.timestamp); if (d) o.error === 'rate_limit' ? end(d, 'limit', { until: (o.quotaLimits?.resetsAt || 0) * 1000 }) : end(d, 'error', { text: plain(textOf(o), 160) }); return; }
    if (o.message?.model === '<synthetic>') return;
    const d = at(s, o.timestamp); if (!d) return; const use = list.filter(x => x.type === 'tool_use'), t = textOf(o);
    for (const x of use) calls(s, x.id, String(x.name), x.input, /^(AskUserQuestion|ExitPlanMode)$/.test(x.name)); if (side) return;
    spent(s, d, o.message?.id || o.uuid, o.message?.usage?.output_tokens); if (t) d.last = plain(t);
    end(d, asked(s) ? 'asked' : use.length || o.message?.stop_reason === 'tool_use' ? 'open' : t || o.message?.stop_reason ? 'done' : 'open');
  },
  codex(s, o) {
    const p = o.payload || {}; if (o.type === 'session_meta') { if (s.start) return; s.start = Date.parse(p.timestamp) || 1; s.cwd = p.cwd || ''; s.parent = p.parent_thread_id || p.source?.subagent?.thread_spawn?.parent_thread_id || ''; return; }
    const t = Date.parse(o.timestamp); if (!t || t < (s.start || 0) - 1000) return; // a copy starts with the history of the original
    if (p.type === 'token_count') { const r = [p.rate_limits?.primary, p.rate_limits?.secondary].filter(x => x?.used_percent >= 100 && x.resets_at).map(x => x.resets_at * 1000); s.reset = r.length ? Math.max(...r) : 0; return; }
    if (o.type === 'turn_context' && p.cwd) { s.cwd = p.cwd; return; }
    const usage = LINE.codex.usage(o); if (usage) { const d = at(s, t); spent(s, d, usage.id, usage.out); return; }
    const fail = e => { const d = at(s, t); /usage_limit/.test(JSON.stringify(e.codex_error_info || '')) ? end(d, 'limit', { until: s.reset || 0 }) : end(d, 'error', { text: plain(e.message || '', 160) }); };
    if (o.type === 'event_msg') {
      const changes = p.item?.type === 'FileChange' && !/fail|declin/.test(p.item.status) ? p.item.changes : p.type === 'patch_apply_end' && p.success !== false ? p.changes : null; if (changes && typeof changes === 'object' && !Array.isArray(changes)) add(s, at(s, t), Object.entries(changes).flatMap(([f, c]) => [f, c?.move_path]));
      if (p.type === 'task_started') { const d = at(s, t), early = Object.values(s.days).filter(x => x.pre); if (early.reduce((n, x) => n + x.pre, 0) === 1) early[0].n++; for (const x of early) delete x.pre; s.started = true; end(d, 'open'); } // several messages before the first turn were imported
      else if (p.type === 'error') fail(p); else if (p.type === 'turn_aborted') { const d = at(s, t); s.pend = {}; if (!p.reason || p.reason === 'interrupted') end(d, 'interrupted'); }
      else if (p.type === 'task_complete') { if (p.error) return fail(p.error); const d = at(s, t); if (d.end?.k !== 'limit' && d.end?.k !== 'error') end(d, 'done'); } return;
    }
    if (o.type !== 'response_item') return;
    if (/_call$/.test(p.type || '')) { const d = at(s, t); calls(s, p.call_id || p.id, p.name || 'shell', p.arguments ?? p.input ?? p.action, p.name === 'request_user_input'); if (asked(s)) end(d, 'asked'); return; }
    if (/_call_output$/.test(p.type || '')) { const d = at(s, t), x = s.pend[p.call_id]; result(s, d, p.call_id, !x || !/"exit_code":\s*[1-9]|exit code:? [1-9]|verification failed/i.test(JSON.stringify(p.output || '').replace(/\\"/g, '"').slice(0, 4000))); if (x?.ask) end(d, 'open'); return; }
    const n = LINE.codex.norm(o), text = n && textOf(n); if (!text) return; const d = at(s, t);
    if (n.type === 'assistant') d.last = plain(text); else if (s.started) d.n++; else d.pre = (d.pre || 0) + 1;
  },
  copilot(s, o) {
    const p = o.data || {}, d = () => at(s, o.timestamp) || { f: {} }, usage = LINE.copilot.usage(o); if (o.type === 'session.start' || o.type === 'session.resume') { s.cwd = p.context?.cwd || s.cwd; return; }
    if (usage) return spent(s, d(), usage.id, usage.out);
    switch (o.type) {
      case 'user.message': { if (p.source || p.isAutopilotContinuation) return; const x = d(); x.n++; end(x, 'open'); return; }
      case 'assistant.message': { const x = d(); for (const r of p.toolRequests || []) calls(s, r.toolCallId, String(r.name), r.arguments, r.name === 'ask_user' && !p.parentToolCallId); if (p.parentToolCallId) return; if (p.content) x.last = plain(p.content); if (asked(s)) end(x, 'asked'); return; }
      case 'tool.execution_complete': { const x = d(), ask = s.pend[p.toolCallId]?.ask; result(s, x, p.toolCallId, p.success !== false); if (ask) end(x, 'open'); return; }
      case 'permission.requested': return end(d(), 'asked'); case 'permission.completed': case 'assistant.turn_start': return end(d(), 'open');
      case 'assistant.turn_end': { const x = d(); if (!['limit', 'error', 'interrupted', 'asked'].includes(x.end?.k)) end(x, 'done'); return; }
      case 'session.error': return p.errorType === 'quota' ? end(d(), 'limit', { until: 0 }) : end(d(), 'error', { text: plain(p.message || '', 160) });
      case 'abort': s.pend = {}; return end(d(), 'interrupted');
    }
  },
};
READ.helper = READ.codex;

// ---------- whole documents ----------
function stamp(b) { // Timestamp in protobuf: field 1 holds the seconds
  let n = 0, m = 1; if (b?.[0] !== 8) return 0; for (let i = 1; i < b.length; i++) { n += (b[i] & 127) * m; m *= 128; if (b[i] < 128) return n > 1e9 && n < 1e10 ? n * 1000 : 0; } return 0;
}
const WHOLE = {
  async copilotchat(h, s) {
    const src = await fs.readFile(h.file, 'utf8'); let o = null; try { o = h.file.endsWith('l') ? patch(src.split('\n')) : JSON.parse(src); } catch {}
    for (const r of Array.isArray(o?.requests) ? o.requests : []) {
      let d = at(s, r?.timestamp); if (!d) continue; d.n++; end(d, 'open'); const done = r.modelState?.completedAt; if (done) d = at(s, done) || d;
      const parts = Array.isArray(r.response) ? r.response : [], text = parts.filter(x => x?.kind == null && typeof x?.value === 'string').map(x => x.value).join(''), e = r.result?.errorDetails; if (text.trim()) d.last = plain(text);
      add(s, d, parts.filter(x => x?.kind === 'textEditGroup' && x.done !== false).map(x => x.uri?.fsPath || x.uri?.path).filter(f => typeof f === 'string'));
      if (e?.isQuotaExceeded || e?.isRateLimited) end(d, 'limit', { until: 0 }); else if (r.isCanceled || r.modelState?.value === 2) end(d, 'interrupted'); else if (e) end(d, 'error', { text: plain(e.message || '', 160) }); else if (r.result || done) end(d, 'done');
    }
  },
  agy: (h, s) => withDb(h.file, db => {
    const queue = []; // results come in the order of the calls
    for (const r of db.prepare('select step_type t, status s, metadata m, step_payload p from steps where step_type in (14, 15, 132) order by idx').all()) {
      const m = r.m ? Buffer.from(r.m) : null, first = m && stamp(field(m, 1)[0]); if (!first) continue; let d = at(s, first); const last = Math.max(...[6, 7, 8].map(f => stamp(field(m, f)[0]))); if (last > first) d = at(s, last);
      if (r.t === 132) { const f = queue.shift(); if (f && r.s !== 7) add(s, d, f); if (r.s !== 7) end(d, 'open'); continue; }
      const b = r.p ? Buffer.from(r.p) : Buffer.alloc(0); if (r.t === 14) { if (field(b, 19, 2).some(x => String(x).trim())) { s.days[dayOf(first)].n++; end(d, 'open'); } continue; }
      if (r.s === 7) { end(d, 'error', { text: '' }); continue; }
      const text = String(field(b, 20, 1)[0] || '').trim(), use = field(b, 20, 7); if (text) d.last = plain(text);
      for (const c of use) { let i = {}; try { i = JSON.parse(String(field(c, 3)[0])) || {}; } catch {} queue.push(edited(String(field(c, 2)[0] || ''), { path: i.Path }).files); } end(d, use.length ? 'open' : 'done');
    }
  }),
};
const stat = f => fs.stat(f).catch(() => null);

// ---------- reading, only what is new ----------
let cache = null, dirty = false, saving = null; const jobs = new Map(), zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
async function warm() { let o = null; try { o = JSON.parse(await fs.readFile(FILE, 'utf8')); } catch {} cache ||= { v: VERSION, tz: zone(), files: o?.v === VERSION && o.tz === zone() && o.files && typeof o.files === 'object' ? o.files : {} }; if (cache.tz !== zone()) cache = { v: VERSION, tz: zone(), files: {} }; }
async function keep() {
  dirty = false; const old = Date.now() - (BACK + 10) * 864e5; for (const [f, e] of Object.entries(cache.files)) if (e.mtime < old) delete cache.files[f];
  await fs.writeFile(FILE + '.tmp', JSON.stringify(cache), { mode: 0o600 }).then(() => fs.rename(FILE + '.tmp', FILE)).catch(e => console.error('today', e.message));
}
const mark = b => crypto.createHash('sha1').update(b).digest('base64');
async function grow(file, tool, st, s) { // whole lines only; one that is still being written waits for the next time
  const fh = await fs.open(file, 'r'), read = READ[tool];
  try {
    if (s.off) { const n = Math.min(64, s.off), b = Buffer.alloc(n); await fh.read(b, 0, n, s.off - n); if (mark(b) !== s.mark) s = { ...fresh(), id: s.id, side: s.side, carried: s.carried, copied: s.copied }; } // it was written anew
    let pos = s.off, parts = []; const line = b => { const l = b.toString(); let o; if (!l.trim() || (tool === 'claude' && !/"type"\s*:\s*"(user|assistant)"/.test(l))) return true; try { o = JSON.parse(l); } catch { return false; } if (o && typeof o === 'object') try { read(s, o); } catch {} return true; };
    while (pos < st.size) {
      const b = Buffer.allocUnsafe(Math.min(1 << 20, st.size - pos)), { bytesRead: n } = await fh.read(b, 0, b.length, pos); if (!n) break; pos += n; let from = 0;
      for (let i; (i = b.indexOf(10, from)) >= 0 && i < n; from = i + 1) { const seg = b.subarray(from, i), l = parts.length ? Buffer.concat([...parts, seg]) : seg; parts = []; line(l); s.off += l.length + 1; }
      if (from < n) parts.push(b.subarray(from, n));
    }
    if (parts.length) { const l = Buffer.concat(parts); let whole = false; try { JSON.parse(l.toString()); whole = true; } catch {} if (whole) { line(l); s.off += l.length; } }
    const n = Math.min(64, s.off), b = Buffer.alloc(n); await fh.read(b, 0, n, s.off - n); s.mark = mark(b); return s;
  } finally { await fh.close(); }
}
async function scan(h, tool, since, more = {}) { // null when nothing was written since then
  if (tool === 'antigravity') { const s = fresh(); for (const f of await fs.readdir(h.file).catch(() => [])) if (f.endsWith('.md')) { const st = await stat(path.join(h.file, f)); if (st) at(s, st.mtimeMs); } for (const d of Object.values(s.days)) { d.a = 0; d.n = null; } return s; } // only the last change of each note is known
  const st = await stat(h.file), wal = tool === 'agy' ? await stat(h.file + '-wal') : null; if (!st || Math.max(st.mtimeMs, wal?.mtimeMs || 0) < since) return null;
  const key = [st.ino, st.size, st.mtimeMs, wal?.size, wal?.mtimeMs].join(':'), old = cache.files[h.file]; if (old?.key === key) return old.s; if (jobs.has(h.file)) return jobs.get(h.file);
  const job = (async () => {
    const same = old && READ[tool] && old.ino === st.ino && old.s.off <= st.size, s = same ? structuredClone(old.s) : { ...fresh(), id: h.sessionId, cwd: tool === 'claude' ? '' : h.cwd || '', ...more }; let out = s;
    if (READ[tool]) out = await grow(h.file, tool, st, s); else await WHOLE[tool](h, s);
    cache.files[h.file] = { key, ino: st.ino, mtime: Math.max(st.mtimeMs, wal?.mtimeMs || 0), s: out }; dirty = true; return out;
  })().catch(() => null).finally(() => jobs.delete(h.file)); jobs.set(h.file, job); return job;
}
async function each(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }
async function sides(file) { // conversations of Claude subagents, also those inside workflows
  const out = [], walk = async (d, n) => { for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) { if (e.isDirectory()) { if (n < 2) await walk(path.join(d, e.name), n + 1); } else if (/^agent-[\w-]+\.jsonl$/.test(e.name)) out.push(path.join(d, e.name)); } };
  await walk(path.join(file.replace(/\.jsonl$/, ''), 'subagents'), 0); return out;
}

// ---------- the page ----------
const clock = t => two(new Date(t).getHours()) + ':' + two(new Date(t).getMinutes()), date = k => shift(k, 0).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const when = (t, now) => (dayOf(t) === dayOf(now) ? '' : date(dayOf(t)) + ' at ') + clock(t), NEEDS = ['waiting', 'limit', 'error', 'asked', 'cut'], count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
function judge(row, D, later, sure, now) { // [status, words]; nothing is claimed that the records do not say
  const g = row.group, e = D?.end || {}, open = g === 'past' ? 'closed' : 'open and idle';
  if (later) return ['later', 'Continued on ' + date(later) + ', now ' + ({ waiting: 'waiting for you', busy: 'working' }[g] || open)];
  if (g === 'waiting') return ['waiting', 'Waiting for you' + (row.waitingFor ? ': ' + (row.waitingFor === 'review' ? 'review the change' : row.waitingFor) : '')];
  if (g === 'busy') return ['working', 'Working'];
  if (e.k === 'limit') return ['limit', 'Stopped: limit used up' + (e.until ? e.until > now ? ', resets ' + when(e.until, now) : ', it was reset ' + when(e.until, now) : '') + ', ' + open];
  if (e.k === 'error') return ['error', 'Stopped by an error' + (e.text ? ': ' + e.text : '') + ' (' + open + ')'];
  if (e.k === 'interrupted') return ['interrupted', 'Interrupted by you, ' + open];
  if (e.k === 'done') return ['finished', 'Finished, ' + open];
  if (g === 'past' && sure && e.k === 'asked') return ['asked', 'Closed while it waited for your answer'];
  if (g === 'past' && sure && e.k === 'open') return ['cut', 'Closed before it finished'];
  return ['other', open[0].toUpperCase() + open.slice(1)];
}
export async function today(day, rows, projects, { error = null, now = Date.now() } = {}) {
  const current = dayOf(now), first = dayOf(shift(current, -BACK)); day ||= current;
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day) || dayOf(shift(day, 0)) !== day || day > current || day < first) throw new Bad('Choose a day in the last ' + BACK + ' days.');
  if (!cache || cache.tz !== zone()) await warm(); const [from, to] = bounds(day), hist = await getHistory(), found = [];
  await each(rows, 4, async row => {
    const h = row.sessionId && hist.get(row.sessionId), s = h && await scan(h, h.tool, from, { carried: !!row.from, copied: row.copied || 0 }), D = s?.days[day]; if (!D && !(day === current && (row.group === 'waiting' || row.group === 'busy'))) return;
    const later = s ? Object.keys(s.days).filter(d => d > day).sort().at(-1) : '';
    found.push({ row, D, later, files: new Set(Object.keys(D?.f || {})), claude: D && h.tool === 'claude' ? h.file : '' });
  });
  // subagents: their files belong to the session that started them
  const by = new Map(found.map(x => [x.row.sessionId, x])), kids = [], up = new Map();
  await each(helpers().filter(h => h.tool === 'codex'), 4, async h => { const s = await scan(h, 'helper', from); if (!s) return; up.set(h.sessionId, s.parent); if (s.days[day]) kids.push([h.sessionId, Object.keys(s.days[day].f)]); });
  for (const [id, files] of kids) { let p = up.get(id), n = 0; while (p && !by.has(p) && n++ < 9) p = up.get(p); for (const f of files) by.get(p)?.files.add(f); }
  await each(found.filter(x => x.claude), 2, async x => { for (const f of await sides(x.claude)) { const s = await scan({ file: f, sessionId: '' }, 'claude', from, { side: true }); for (const p of Object.keys(s?.days[day]?.f || {})) x.files.add(p); } });
  if (dirty) await (saving ||= keep().finally(() => { saving = null; }));

  const groups = new Map(), group = (k, v) => { if (!groups.has(k)) groups.set(k, { ...v, sessions: [], repos: [], dirs: new Set() }); return groups.get(k); };
  for (const { row, D, later, files } of found) {
    const p = projects.find(p => p.id === row.project), g = p ? group('p' + p.id, { project: p.id, name: p.name, folder: '' }) : group('f' + (row.cwd || ''), { project: null, name: path.basename(row.cwd || '') || 'No folder', folder: row.cwd || '' });
    if (row.cwd) g.dirs.add(row.cwd); for (const f of p?.folders || []) g.dirs.add(f);
    const [status, words] = judge(row, D, later, !error && (row.tool === 'claude' || now - (D?.b || 0) > 3600e3) && row.tool !== 'agy', now);
    g.sessions.push({ key: row.key, title: plain(row.title, 140), tool: row.tool, place: row.place || '', status, words, needs: NEEDS.includes(status), from: D?.a || 0, to: D?.b || 0, requests: D ? D.n === null ? null : D.n + (D.pre || 0) : null, tokens: D?.o ?? null, files: [...files].sort(), last: D?.last || '' });
  }
  for (const p of projects) if (!p.done && p.folders.length && !groups.has('p' + p.id)) for (const f of p.folders) group('p' + p.id, { project: p.id, name: p.name, folder: '' }).dirs.add(f); // work without an agent
  const seen = new Map(), look = [...new Set([...groups.values()].flatMap(g => [...g.dirs]))]; await each(look, 6, async d => { const r = await between(d, from, to).catch(() => null); if (r) seen.set(d, r); });
  const told = new Set();
  for (const [k, g] of groups) {
    for (const d of g.dirs) { const r = seen.get(d); if (!r || g.repos.some(x => x.root === r.root)) continue; const commits = r.commits.filter(c => !told.has(r.common + c.hash)); for (const c of commits) told.add(r.common + c.hash); g.repos.push({ root: r.root, name: path.basename(r.root), changes: r.changes, commits: commits.map(c => ({ ...c, subject: plain(c.subject, 160) })).sort((a, b) => a.at - b.at) }); }
    if (!g.sessions.length && !g.repos.some(r => r.commits.length)) groups.delete(k); delete g.dirs;
    g.repos = g.repos.filter(r => r.commits.length || r.changes); g.sessions.sort((a, b) => rank(a) - rank(b) || b.to - a.to);
  }
  const list = [...groups.values()].sort((a, b) => top(a) - top(b) || Math.max(0, ...b.sessions.map(s => s.to)) - Math.max(0, ...a.sessions.map(s => s.to))), all = list.flatMap(g => g.sessions), is = f => all.filter(f).length;
  const total = { sessions: all.length, needs: is(s => s.needs), working: is(s => s.status === 'working'), finished: is(s => s.status === 'finished'), other: is(s => rank(s) === 3), files: new Set(all.flatMap(s => s.files)).size, commits: list.flatMap(g => g.repos).reduce((n, r) => n + r.commits.length, 0) };
  const o = { day, today: current, prev: day > first ? dayOf(shift(day, -1)) : null, next: day < current ? dayOf(shift(day, 1)) : null, title: shift(day, 0).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), error, total, summary: summary(total), groups: list };
  return { ...o, text: markdown(o) };
}
const rank = s => s.needs ? 0 : s.status === 'working' ? 1 : s.status === 'finished' ? 2 : 3, top = g => Math.min(4, ...g.sessions.map(rank));
export function summary(t) {
  const parts = [t.needs && count(t.needs, 'needs you', 'need you'), t.working && t.working + ' working', t.finished && t.finished + ' finished', t.other && t.other + ' other'].filter(Boolean);
  return [t.sessions ? count(t.sessions, 'session') + ': ' + parts.join(', ') : 'No sessions', t.files && count(t.files, 'file') + ' changed', t.commits && count(t.commits, 'commit')].filter(Boolean).join('. ') + '.';
}
const NAMES = { claude: 'Claude', codex: 'Codex', copilot: 'Copilot', copilotchat: 'Copilot Chat', agy: 'Antigravity CLI', antigravity: 'Antigravity' }, home = p => p === HOME ? '~' : p.startsWith(HOME + '/') ? '~' + p.slice(HOME.length) : p;
export function markdown(o) { // without answers: a note for other people should not quote a conversation
  const out = ['# ' + o.title, '', o.summary];
  for (const g of o.groups) {
    out.push('', '## ' + (g.project ? g.name : g.folder ? home(g.folder) : g.name), '');
    for (const s of g.sessions) out.push('- ' + s.title + ' (' + (NAMES[s.tool] || s.tool) + '): ' + s.words + (s.files.length ? '; ' + count(s.files.length, 'file') + ' changed' : ''));
    for (const r of g.repos) { for (const c of r.commits) out.push('- Commit ' + c.hash.slice(0, 7) + (g.repos.length > 1 ? ' in ' + r.name : '') + ': ' + c.subject + (c.author ? ' (' + c.author + ')' : '')); if (r.changes) out.push('- Not committed now' + (g.repos.length > 1 ? ' in ' + r.name : '') + ': ' + count(r.changes, 'file')); }
  }
  return out.join('\n') + '\n';
}
