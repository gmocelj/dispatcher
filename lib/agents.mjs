// Other agents' conversations, read only. Line sources translate each record into the shape used for Claude;
// document sources load a whole conversation. Sign-in files are never opened.
import fs from 'node:fs/promises';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME } from './util.mjs';

const ls = d => fs.readdir(d, { withFileTypes: true }).catch(() => []);
const text = p => fs.readFile(p, 'utf8').catch(() => '');
const say = (type, content, more) => ({ type, message: { content }, ...more });
const tools = names => names.map(name => ({ type: 'tool_use', name }));
const local = u => { try { return fileURLToPath(u); } catch { return ''; } };
const GEM = path.join(HOME, '.gemini'), COP = path.join(process.env.COPILOT_HOME || path.join(HOME, '.copilot'), 'session-state');
const CODEX = path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'sessions');

export const LINE = {
  codex: {
    async files() { const out = [], walk = async (d, n) => { for (const e of await ls(d)) { const p = path.join(d, e.name); if (e.isDirectory() && n < 4) await walk(p, n + 1); else if (/^rollout-.*\.jsonl$/.test(e.name)) out.push(p); } }; await walk(CODEX, 0); return out; },
    id: f => /([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/i.exec(f)?.[1] || '',
    norm(o) {
      const p = o.payload || {};
      if (o.type === 'session_meta') return { type: 'meta', start: Date.parse(p.timestamp) || 0, id: p.id, cwd: p.cwd, gitBranch: p.git?.branch, hidden: typeof p.source === 'object' && !!p.source?.subagent, parent: p.parent_thread_id || p.source?.subagent?.thread_spawn?.parent_thread_id, place: /vscode/.test(p.originator || '') ? 'VS Code' : '' };
      const err = o.type === 'event_msg' && (p.type === 'error' ? p : p.type === 'task_complete' && p.error); // newer versions report it when the turn ends
      if (err) return { state: 'idle', limit: /usage_limit/.test(JSON.stringify(err.codex_error_info || '')) ? { until: 0 } : null };
      if (o.type === 'event_msg') return p.type === 'task_started' ? { state: 'busy' } : p.type === 'task_complete' || p.type === 'turn_aborted' ? { state: 'idle' } : null;
      if (o.type !== 'response_item') return null;
      if (p.type === 'message' && (p.role === 'user' || p.role === 'assistant')) { const t = (p.content || []).map(c => c.text || '').join('\n'); return p.role === 'user' && /^\s*(<|# AGENTS\.md)/.test(t) ? null : say(p.role, t); }
      return /_call$/.test(p.type || '') ? say('assistant', tools([p.name || p.type])) : null;
    },
    usage: o => o.type === 'token_usage_record' && o.payload?.usage ? { at: o.timestamp, id: o.payload.response_id, model: o.payload.model, out: o.payload.usage.output_tokens, in: (o.payload.usage.input_tokens || 0) - (o.payload.usage.cached_input_tokens || 0) } : null,
  },
  copilot: {
    async files() { return (await ls(COP)).filter(e => e.isDirectory()).map(e => path.join(COP, e.name, 'events.jsonl')).filter(f => fss.existsSync(f)); },
    id: f => path.basename(path.dirname(f)),
    async about(f) { const y = await text(path.join(path.dirname(f), 'workspace.yaml')), g = k => { const v = new RegExp('^' + k + ': *(.+)$', 'm').exec(y)?.[1].trim() || ''; try { return v[0] === '"' ? JSON.parse(v) : v[0] === "'" ? v.slice(1, -1).replace(/''/g, "'") : v; } catch { return v; } }; return { cwd: g('cwd'), title: /^[|>]/.test(g('name')) ? '' : g('name'), place: /vscode/.test(g('client_name')) ? 'VS Code' : '' }; },
    norm(o) {
      const d = o.data || {};
      switch (o.type) {
        case 'user.message': return /^agent-/.test(d.source || '') ? null : say('user', String(d.content || ''), { state: 'busy' });
        case 'assistant.message': return d.parentToolCallId ? null : say('assistant', [...(d.content ? [{ type: 'text', text: d.content }] : []), ...tools((d.toolRequests || []).map(t => t.name))]);
        case 'session.error': return say('assistant', 'Error: ' + String(d.message || 'unknown').replace(/ \(Request ID: [^)]*\)/, ''), { state: 'idle', limit: d.errorType === 'quota' ? { until: 0 } : null }); // for example a used-up limit
        case 'assistant.turn_start': case 'permission.completed': return { state: 'busy' };
        case 'permission.requested': return { state: 'waiting' };
        case 'assistant.turn_end': case 'session.shutdown': case 'abort': return { state: 'idle' };
        default: return null;
      }
    },
    usage: o => o.type === 'session.usage_record' && o.data?.usage ? { at: o.timestamp, id: o.id, model: o.data.usage.model, out: o.data.usage.outputTokens, in: (o.data.usage.inputTokens || 0) - (o.data.usage.cacheReadTokens || 0) } : null,
  },
};

// ---------- whole documents ----------
const CODE = process.platform === 'darwin' ? path.join(HOME, 'Library/Application Support/Code/User') : path.join(HOME, '.config/Code/User');
export function patch(lines) { // VS Code appends changes: 0 whole value, 1 set, 2 add to a list, 3 delete
  let v = null;
  for (const l of lines) {
    let o; try { o = JSON.parse(l); } catch { continue; } if (o.kind === 0) { v = o.v; continue; } if (!v || !Array.isArray(o.k) || !o.k.length) continue;
    let t = v; for (const k of o.k.slice(0, -1)) { t = t?.[k]; if (t == null) break; } if (t == null) continue; const k = o.k.at(-1); if (k === '__proto__') continue;
    if (o.kind === 1) t[k] = o.v; else if (o.kind === 3) delete t[k]; else if (o.kind === 2) { const a = Array.isArray(t[k]) ? t[k] : (t[k] = []); if (Number.isInteger(o.i)) a.length = Math.min(a.length, o.i); if (Array.isArray(o.v)) a.push(...o.v); }
  }
  return v;
}
function proto(b, depth = 0) { // minimal protobuf reader: [field, bytes] for every length-delimited value
  const out = []; let i = 0; const vi = () => { let r = 0, m = 1; for (;;) { if (i >= b.length) throw 0; const c = b[i++]; r += (c & 127) * m; m *= 128; if (c < 128) return r; if (m > 2 ** 63) throw 0; } };
  while (i < b.length) { const t = vi(), f = Math.floor(t / 8), w = t & 7; if (!f) throw 0; if (w === 0) vi(); else if (w === 1) i += 8; else if (w === 5) i += 4; else if (w === 2) { const n = vi(); if (i + n > b.length) throw 0; out.push([f, b.subarray(i, i + n)]); i += n; } else throw 0; }
  return out;
}
export const field = (b, ...p) => { let c = [b]; for (const f of p) c = c.flatMap(x => { try { return proto(x).filter(y => y[0] === f).map(y => y[1]); } catch { return []; } }); return c; };
let sqlite; const db = async () => sqlite === undefined ? (sqlite = await import('node:sqlite').catch(() => null)) : sqlite;
export async function withDb(file, fn) { // works on a private copy, so another program's database is never locked or changed
  const lib = await db(); if (!lib) return null; const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dispatcher-'));
  try { await fs.copyFile(file, dir + '/c.db'); await fs.copyFile(file + '-wal', dir + '/c.db-wal').catch(() => {}); const d = new lib.DatabaseSync(dir + '/c.db'); try { return fn(d); } finally { d.close(); } } catch { return null; } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
const push = (msgs, role, t, names = []) => { const p = msgs.at(-1); if (t) msgs.push({ role, text: t.slice(0, 20000), tools: names }); else if (names.length) { if (p?.role === 'assistant') p.tools.push(...names); else msgs.push({ role: 'assistant', text: '', tools: names }); } };

export const DOC = {
  copilotchat: {
    async files() { const out = [], add = async d => { for (const f of await ls(d)) if (/\.jsonl?$/.test(f.name)) out.push(path.join(d, f.name)); }; for (const w of await ls(path.join(CODE, 'workspaceStorage'))) await add(path.join(CODE, 'workspaceStorage', w.name, 'chatSessions')); await add(path.join(CODE, 'globalStorage/emptyWindowChatSessions')); return out; },
    raw: true,
    async load(f) {
      const src = await fs.readFile(f, 'utf8'); let o = null; try { o = f.endsWith('l') ? patch(src.split('\n')) : JSON.parse(src); } catch {} if (!o?.requests?.length) return null;
      const messages = []; for (const r of o.requests) { push(messages, 'user', r?.message?.text || ''); let t = ''; const names = []; for (const x of r?.response || []) { if (x?.kind == null && typeof x?.value === 'string') t += x.value; else if (x?.kind === 'inlineReference') t += '`' + (x.name || path.basename(x.inlineReference?.path || x.inlineReference?.uri?.path || '')) + '`'; else if (x?.kind === 'toolInvocationSerialized') names.push(x.toolId || 'tool'); } push(messages, 'assistant', t.trim(), names); }
      let ws = {}; try { ws = JSON.parse(await text(path.join(path.dirname(f), '../workspace.json'))); } catch {} const u = ws.folder || ws.workspace || '';
      return { messages, meta: { sessionId: o.sessionId || path.basename(f).replace(/\.jsonl?$/, ''), title: o.customTitle || '', cwd: u ? ws.folder ? local(u) : path.dirname(local(u)) : '', place: 'VS Code' } };
    },
  },
  agy: {
    async files() { const d = path.join(GEM, 'antigravity-cli/conversations'); return (await ls(d)).filter(f => f.name.endsWith('.db')).map(f => path.join(d, f.name)); },
    load: f => withDb(f, d => {
      const messages = []; for (const s of d.prepare('select step_type t, step_payload p from steps where step_type in (14, 15) order by idx').all()) { if (!s.p) continue; const b = Buffer.from(s.p); if (s.t === 14) push(messages, 'user', field(b, 19, 2).map(String).join('\n').trim()); else push(messages, 'assistant', (field(b, 20, 1)[0] || '').toString().trim(), field(b, 20, 7, 2).map(String)); }
      const m = d.prepare('select data from trajectory_metadata_blob limit 1').get(), u = m ? String(field(Buffer.from(m.data), 1, 1)[0] || field(Buffer.from(m.data), 7)[0] || '') : '';
      return messages.length ? { messages, meta: { sessionId: path.basename(f, '.db'), title: '', cwd: local(u), place: '' } } : null;
    }),
  },
  antigravity: { // conversations of the app are encrypted; only its plans and notes can be shown
    async files() { const d = path.join(GEM, 'antigravity/brain'), out = []; for (const e of await ls(d)) if (e.isDirectory() && (await ls(path.join(d, e.name))).some(f => f.name.endsWith('.md'))) out.push(path.join(d, e.name)); return out; },
    async load(dir) {
      const messages = []; let title = '', at = 0; const rank = ['implementation_plan.md', 'task.md', 'walkthrough.md'];
      for (const f of (await ls(dir)).map(e => e.name).filter(n => n.endsWith('.md')).sort((a, b) => rank.indexOf(a) - rank.indexOf(b))) { const t = await text(path.join(dir, f)); at = Math.max(at, (await fs.stat(path.join(dir, f))).mtimeMs); title ||= /^#+\s+(.+)$/m.exec(t)?.[1] || ''; if (t.trim()) messages.push({ role: 'assistant', text: t.slice(0, 20000), tools: [] }); }
      return messages.length ? { messages, meta: { sessionId: path.basename(dir), title, cwd: '', place: 'app', updated: at, notes: true } } : null;
    },
  },
};

// ---------- installed commands ----------
const newest = l => l.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
function bundledCodex() { const d = path.join(HOME, '.vscode/extensions'); try { const e = newest(fss.readdirSync(d).filter(n => n.startsWith('openai.chatgpt-'))); for (const p of fss.readdirSync(path.join(d, e, 'bin'))) { const f = path.join(d, e, 'bin', p, 'codex'); if (fss.existsSync(f)) return f; } } catch {} return null; }
const which = n => (process.env.PATH || '').split(':').map(p => path.join(p, n)).find(p => { try { fss.accessSync(p, fss.constants.X_OK); return fss.statSync(p).isFile(); } catch { return false; } }) || null;
let bins = null, binsAt = 0;
export function commands() { if (!bins || Date.now() - binsAt > 30000) { binsAt = Date.now(); bins = { claude: which('claude'), codex: which('codex') || bundledCodex(), copilot: which('copilot'), agy: which('agy') }; } return bins; }
