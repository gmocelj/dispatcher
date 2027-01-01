// Continues a conversation in another agent. The original is only read. What is sent is prepared first,
// shown to the user, and then exactly that text is used. Claude gets a session file, Codex its own official import.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { Bad, HOME } from './util.mjs';
import { statusText } from './git.mjs';
import { LINE, DOC } from './agents.mjs';
import { DATA } from './store.mjs';
import { ROOT, slug, lines, textOf } from './sessions.mjs';

const NAMES = { claude: 'Claude Code', codex: 'Codex', copilot: 'GitHub Copilot', copilotchat: 'Copilot Chat', agy: 'Antigravity CLI' };
export const TARGETS = ['claude', 'codex', 'agy'];
const KEEP = path.join(DATA, 'carry'), FILE = 'conversation.md'; // conversations handed over as a file
export const SIZES = { full: 240000, short: 40000 }; // characters; larger conversations are cut from the beginning
const ONE = 12000, one = s => String(s).replace(/\s+/g, ' ').trim();

// ---------- hiding secrets ----------
const HIDE = '[hidden]';
const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDE],
  [/\b(?:sk|pk|rk)[-_](?:[a-z]+[-_])*[A-Za-z0-9_-]{16,}/g, HIDE],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|npm_[A-Za-z0-9]{20,}|xox[a-z]-[\w-]{10,}|AKIA[A-Z0-9]{12,}|ASIA[A-Z0-9]{12,}|AIza[\w-]{30,}|ya29\.[\w-]{20,}|hf_[A-Za-z0-9]{20,})/g, HIDE],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, HIDE],
  [/\b[0-9a-f]{64}\b/gi, HIDE],
  [/(\b(?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]{12,}/g, '$1' + HIDE],
  [/((?:^|\s)--?(?:password|passwd|pass|pwd|token|secret|api-?key)[= ]\s*)(?!\[hidden\])(?:"[^"\n]*"|'[^'\n]*'|[^\s"']+)/gi, '$1' + HIDE],
  [/((?:password|passwd|pwd|passphrase|secret|lozinka|šifra)["'`]?\s*[:=]\s*)(?:"[^"\n]{3,}"|'[^'\n]{3,}')/gi, '$1"' + HIDE + '"'],
  [/(\b(?:AccountKey|SharedAccessKey|Pwd)=)(?!\[hidden\])[^\s;"']{4,}/gi, '$1' + HIDE],
  [/([a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)[^\s@/]+(@)/gi, '$1' + HIDE + '$2'],
  [/((?:[\w-]*(?:password|passwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|access[_-]?token|private[_-]?key|lozinka|sifra|šifra)[\w-]*|\w*_TOKEN|token)["'`]?\s*[:=]\s*["'`]?)(?!\[hidden\])[^\s"'`,;)}\]]{6,}/gi, '$1' + HIDE],
];
export function hide(s) { let n = 0; for (const [re, by] of SECRETS) s = s.replace(re, (m, ...g) => { n++; return by.replace(/\$(\d)/g, (_, i) => g[i - 1] ?? ''); }); return { text: s, n }; }

// ---------- reading ----------
const first = (o, ...k) => { for (const x of k) if (typeof o?.[x] === 'string' && o[x]) return o[x]; return ''; };
const PATCH = /^\*\*\* (?:(?:Update|Add|Delete) File|Move to): (.+)$/gm;
// the same inside program code that calls apply_patch, where new lines may be written as \n
const CODE = /(?:^|\\n|["'`])\*\*\* (?:(?:Update|Add|Delete) File|Move to): (.+?)(?=\\[nr]|["'`]\s*(?:[,\])]|$)|\r?$)/gm;
export function edited(name, input) { // files a tool call changes, as written there; dir: the folder they are relative to
  let i = input; if (typeof i === 'string') { try { i = JSON.parse(i); } catch {} if (typeof i !== 'object' || !i) i = { input }; }
  const cmd = first(i, 'command', 'cmd'), dir = first(i, 'workdir', 'cwd');
  for (const x of [first(i, 'input', 'patch'), ...(Array.isArray(i?.command) ? i.command : []), /\bapply_patch\b/.test(cmd) ? cmd : '']) {
    if (typeof x !== 'string' || !x.includes('*** ')) continue; const l = [...x.matchAll(/^\s*\*\*\* Begin Patch/.test(x) ? PATCH : CODE)].map(m => m[1].trim()); if (l.length) return { i, patch: true, files: l, dir };
  }
  const file = first(i, 'file_path', 'notebook_path', 'path'); return { i, patch: false, files: file && cmd !== 'view' && /^(edit|multiedit|write|notebookedit|create|str_replace)/i.test(name) ? [file] : [], dir };
}
function action(name, input, files) { // one short line per tool call
  const e = edited(name, input), i = e.i; e.files.forEach(f => files.add(f)); if (e.patch) return 'patch ' + e.files.join(', ');
  const file = first(i, 'file_path', 'notebook_path', 'path');
  const cmd = Array.isArray(i?.command) ? i.command.join(' ') : first(i, 'command', 'cmd');
  return one(name + ' ' + (cmd || file || first(i, 'pattern', 'query', 'url', 'description', 'input'))).slice(0, 20000);
}
async function claude(file, files) {
  const all = [], parent = new Map(); let last = null;
  for await (const l of lines(file)) {
    let o; try { o = JSON.parse(l); } catch { continue; } if (!o || o.isSidechain) continue; if (o.isApiErrorMessage) o.type = 'skip'; if (o.uuid) parent.set(o.uuid, o.parentUuid || o.logicalParentUuid || null);
    if (o.type !== 'user' && o.type !== 'assistant') continue; last = o.uuid;
    const c = o.message?.content, t = textOf(o), use = o.type === 'assistant' && Array.isArray(c) ? c.filter(x => x?.type === 'tool_use') : [];
    if (t || use.length) all.push({ uuid: o.uuid, role: o.type, text: t, use: use.map(x => [x.name, x.input]), summary: !!o.isCompactSummary });
  }
  // only the branch that ends in the last message: parts the user went back from are left out
  const keep = new Set(); let u = last, whole = true; while (u && !keep.has(u)) { keep.add(u); if (!parent.has(u)) { whole = false; break; } u = parent.get(u); }
  const list = whole && last ? all.filter(x => keep.has(x.uuid)) : all, at = list.findLastIndex(x => x.summary);
  return list.filter((x, i) => !x.summary || i === at).map(x => ({ ...x, acts: x.use.map(([n, i]) => action(n, i, files)) }));
}
async function codex(file, files) {
  let out = [];
  for await (const l of lines(file)) {
    let o; try { o = JSON.parse(l); } catch { continue; } const p = o?.payload || {};
    if (o?.type === 'compacted') { if (p.message) out = [...out.filter(x => !x.summary), { role: 'user', text: String(p.message), acts: [], summary: true }]; continue; }
    if (o?.type === 'response_item' && /^(function|custom_tool|local_shell)_call$/.test(p.type)) { out.push({ role: 'assistant', text: '', acts: [action(p.name || 'shell', p.arguments ?? p.input ?? p.action, files)] }); continue; }
    const n = o?.type === 'response_item' && p.type === 'message' ? LINE.codex.norm(o) : null, t = n && textOf(n); if (t) out.push({ role: n.type, text: t, acts: [] });
  }
  return out;
}
async function other(h, files) {
  if (h.tool !== 'copilot') return ((await DOC[h.tool].load(h.file).catch(() => null))?.messages || []).flatMap((m, i) => {
    const id = !i && new RegExp('/carry/([0-9a-f-]{36})/' + FILE).exec(m.text)?.[1], one = { role: m.role, text: m.text, acts: m.tools || [] }; if (!id) return [one];
    try { return [...JSON.parse(fs.readFileSync(path.join(KEEP, id, 'conversation.json'), 'utf8')).map(x => ({ ...x, acts: [] })), one]; } catch { return [one]; } // it began from a file: put that part back
  });
  const out = [];
  for await (const l of lines(h.file)) {
    let o; try { o = JSON.parse(l); } catch { continue; } const n = o?.type === 'session.error' ? null : LINE.copilot.norm(o); if (n?.type !== 'user' && n?.type !== 'assistant') continue;
    const t = textOf(n), acts = (o.data?.toolRequests || []).map(r => action(r.name, r.arguments, files)); if (t || acts.length) out.push({ role: n.type, text: t, acts });
  }
  return out;
}

// ---------- preparing ----------
const cut = (s, n = ONE) => s.length <= n ? s : s.slice(0, n * .7) + '\n\n[… shortened …]\n\n' + s.slice(-n * .3);
export function turns(items) { // user and assistant take turns; tool calls become one line in the answer
  const out = [];
  for (const x of items) {
    let t = out.at(-1); if (t?.role !== x.role) out.push(t = { role: x.role, parts: [], acts: [] });
    if (x.text) { if (t.acts.length) { t.parts.push(acts(t.acts)); t.acts = []; } t.parts.push(cut(x.text, x.summary ? 30000 : ONE)); if (x.summary) t.summary = cut(x.text, 30000); } t.acts.push(...x.acts.map(a => a.slice(0, 240)));
  }
  return out.map(t => ({ role: t.role, ...(t.summary ? { summary: t.summary } : {}), text: [...t.parts, ...(t.acts.length ? [acts(t.acts)] : [])].join('\n\n') })).filter(t => t.text);
}
const acts = l => '(Done: ' + (l.length > 14 ? [...l.slice(0, 5), '… more: ' + (l.length - 12) + ' …', ...l.slice(-7)] : l).join('; ') + ')';
export function pick(list, max) { // the newest turns that fit, and always the summary or the first request
  let n = 0, i = list.length; while (i > 0 && n + list[i - 1].text.length <= max) n += list[--i].text.length;
  while (i < list.length && list[i].role !== 'user') i++;
  if (i >= list.length) { i = list.findLastIndex(t => t.role === 'user'); if (i < 0) i = 0; }
  return { list: list.slice(i), left: i, start: i > 0 ? list.slice(0, i).findLast(t => t.summary)?.summary || cut(list.find(t => t.role === 'user')?.text || '', 4000) : '', summary: list.slice(0, i).some(t => t.summary) };
}
const ready = new Map();
export async function prepare(h, to, size) {
  if (!TARGETS.includes(to) || to === h.tool) throw new Bad('This conversation cannot be continued in that agent.');
  if (!NAMES[h.tool]) throw new Bad('This record cannot be carried over.');
  const files = new Set(), found = await (h.tool === 'claude' ? claude(h.file, files) : h.tool === 'codex' ? codex(h.file, files) : other(h, files));
  // hidden before anything is shortened: half of a key would no longer look like one
  const clean = s => hide(s).text, items = found.map(x => ({ ...x, text: clean(x.text), acts: x.acts.map(clean) })), all = turns(items), title = clean(h.title || ''); if (!all.some(t => t.role === 'user')) throw new Bad('This conversation has no messages to carry over.');
  const p = pick(all, SIZES[size] || SIZES.full), git = (await statusText(h.cwd).catch(() => '')).trim().split('\n').filter(Boolean);
  const rel = f => { const r = path.isAbsolute(f) ? path.relative(h.cwd, f) : f; return r.startsWith('..') ? f : r; }, list = [...new Set([...files].map(rel))];
  const head = ['[Dispatcher] This conversation was started in ' + NAMES[h.tool] + ' and continues here, in the same folder: ' + h.cwd,
    'Actions from it are listed briefly, without their results. Read a file again before you change it. Permissions and running processes were not carried over. Keep answering in the language of the conversation.',
    p.left ? 'Earlier messages left out: ' + p.left + '.' : '', list.length ? 'Files changed in the conversation: ' + list.slice(-40).join(', ') + (list.length > 40 ? ', more: ' + (list.length - 40) : '') : '',
    git.length ? 'Git status at that moment:\n' + git.slice(0, 40).join('\n') + (git.length > 40 ? '\n… more: ' + (git.length - 40) : '') : '', p.start ? (p.summary ? 'Summary of the earlier part of the conversation:\n' : 'First request of the conversation:\n') + p.start : ''].filter(Boolean).join('\n\n');
  const msgs = p.list.map(t => ({ role: t.role, text: t.text })); if (msgs[0]?.role === 'user') msgs[0].text = clean(head) + '\n\n---\n\n' + msgs[0].text; else msgs.unshift({ role: 'user', text: clean(head) });
  if (msgs.at(-1).role === 'user') msgs.push({ role: 'assistant', text: '(This message has not been answered yet.)' });
  const hidden = [title, ...msgs.map(m => m.text)].join('\n').split(HIDE).length - 1, chars = msgs.reduce((n, m) => n + m.text.length, 0), id = crypto.randomUUID();
  for (const [k, v] of ready) if (Date.now() - v.at > 1800e3 || ready.size > 8) ready.delete(k);
  ready.set(id, { at: Date.now(), from: h.sessionId, tool: h.tool, to, cwd: h.cwd, title, msgs });
  return { prep: id, title, messages: msgs.length, left: p.left, chars, tokens: Math.round(chars / 3.3), hidden, files: list.length, msgs };
}
export function take(id) { const r = ready.get(id); if (!r) throw new Bad('The preview has expired. Open it again.'); ready.delete(id); return r; }

// ---------- writing ----------
export function transcript(r, sessionId, cwd) { // session file as Claude Code writes it
  let parentUuid = null; const t0 = Date.now() - r.msgs.length * 1000, out = [];
  r.msgs.forEach((m, i) => {
    const uuid = crypto.randomUUID(), message = m.role === 'user' ? { role: 'user', content: m.text } : { id: 'msg_' + crypto.randomBytes(12).toString('hex'), type: 'message', role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text: m.text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } };
    out.push({ parentUuid, isSidechain: false, userType: 'external', cwd, sessionId, version: '2.1.0', type: m.role, message, uuid, timestamp: new Date(t0 + i * 1000).toISOString() }); parentUuid = uuid;
  });
  out.push({ type: 'custom-title', customTitle: r.title, sessionId });
  return out.map(o => JSON.stringify(o)).join('\n') + '\n';
}
export function toClaude(r) {
  const id = crypto.randomUUID(), cwd = fs.realpathSync(r.cwd), dir = path.join(ROOT, slug(cwd));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(dir, id + '.jsonl'), transcript(r, id, cwd), { mode: 0o600, flag: 'wx' }); return id;
}
export async function toCodex(r, bin) { // same request as Codex's own /import, for this one conversation
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dispatcher-'))), id = crypto.randomUUID(), cwd = fs.realpathSync(r.cwd), store = path.join(dir, '.claude/projects', slug(cwd)), file = path.join(store, id + '.jsonl');
  // Codex imports only from the Claude folder in HOME; a temporary HOME keeps the user's Claude history clean
  const env = { ...process.env, HOME: dir, CODEX_HOME: process.env.CODEX_HOME || path.join(HOME, '.codex') }; delete env.CLAUDE_CONFIG_DIR; fs.mkdirSync(store, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, transcript(r, id, cwd), { mode: 0o600 });
  const p = spawn(bin, ['app-server'], { cwd: dir, env, stdio: ['pipe', 'pipe', 'ignore'] }), send = m => p.stdin.write(JSON.stringify(m) + '\n'); p.stdin.on('error', () => {});
  try {
    return await new Promise((ok, no) => {
      const bad = m => no(new Bad('Codex did not accept the conversation: ' + one(m || 'unknown error').slice(0, 300))), timer = setTimeout(() => bad('no answer in time'), 45000); let buf = '';
      p.on('error', e => bad(e.message)); p.on('exit', () => { clearTimeout(timer); bad('the program closed'); }); p.stdout.setEncoding('utf8');
      p.stdout.on('data', d => {
        buf += d; const l = buf.split('\n'); buf = l.pop();
        for (const s of l) {
          let m; try { m = JSON.parse(s); } catch { continue; }
          if (m.error) return bad(/unknown|not found|invalid request/i.test(m.error.message) ? 'this version cannot import conversations, update Codex' : m.error.message);
          if (m.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'externalAgentConfig/import', params: { migrationItems: [{ itemType: 'SESSIONS', description: 'Dispatcher', cwd: null, details: { sessions: [{ cwd, path: file, title: r.title }] } }] } }); }
          if (m.method === 'externalAgentConfig/import/completed') {
            const x = (m.params?.itemTypeResults || []).find(x => x.itemType === 'SESSIONS'), t = x?.successes?.[0]?.target; clearTimeout(timer);
            /^[0-9a-f-]{36}$/i.test(t || '') ? ok(t) : bad(x?.failures?.[0]?.message);
          }
        }
      });
      send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'dispatcher', version: '1' }, capabilities: { experimentalApi: true } } });
    });
  } finally { p.stdin.end(); setTimeout(() => p.kill(), 1500).unref(); fs.rmSync(dir, { recursive: true, force: true }); }
}
export function toFile(r) { // for agents without an import: a private file the new session reads first
  for (const e of fs.existsSync(KEEP) ? fs.readdirSync(KEEP) : []) { const d = path.join(KEEP, e); if (/^[0-9a-f-]{36}$/.test(e) && Date.now() - fs.statSync(d).mtimeMs > 30 * 864e5) fs.rmSync(d, { recursive: true, force: true }); }
  const dir = path.join(KEEP, crypto.randomUUID()); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, FILE); fs.writeFileSync(file, r.msgs.map(m => '## ' + (m.role === 'user' ? 'User' : NAMES[r.tool]) + '\n\n' + m.text).join('\n\n') + '\n', { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'conversation.json'), JSON.stringify(r.msgs), { mode: 0o600 }); return { dir, file };
}
export const firstAsk = (file, ask) => 'We are continuing a conversation started in another tool. Read the whole file ' + file + ' and treat it as our conversation so far. Answer in its language. ' + (ask ? 'Then answer this:\n\n' + ask : 'Do not change anything. Briefly say where we left off and wait for my next message.');
