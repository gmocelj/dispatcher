// Review of file edits before Claude writes them. A PermissionRequest hook runs only when Claude
// would ask anyway; it waits here for the user's decision. Nothing is ever approved automatically.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Bad, run } from './util.mjs';
import { terms, emit } from './terminals.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'hook.mjs');
const MATCH = 'Edit|MultiEdit|Write|NotebookEdit', MAX = 2e6;
const pending = new Map(), partly = new Map(); // partly: what the user left out, told to Claude right after the write

export const newKey = () => crypto.randomBytes(24).toString('hex');
export const hookEnv = key => ({ DISPATCHER_HOOK_KEY: key, DISPATCHER_HOOK_PORT: String(Number(process.env.PORT) || 4777) });
// line: status line for this session (limits.mjs); both go into one --settings, because a second one would replace the first
export function hookArgs(line = null, on = true) {
  const h = (mode, more) => ({ type: 'command', command: process.execPath, args: [HOOK, mode], ...more });
  if (!on && !line) return [];
  return ['--settings', JSON.stringify({ ...(line ? { statusLine: line } : {}), ...(on ? { hooks: {
    PermissionRequest: [{ matcher: MATCH, hooks: [h('review', { timeout: 86400 })] }],
    PostToolUse: [{ matcher: MATCH, hooks: [h('done', { timeout: 10 })] }],
  } } : {}) })];
}

const read = p => { let f; try { f = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK); const st = fs.fstatSync(f); if (!st.isFile()) return null; if (st.size > MAX) throw new Bad('The file is too large to review.'); return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } finally { if (f !== undefined) fs.closeSync(f); } };
// returns text before and after the edit; partial = only the changed fragment could be compared
export function change(tool, input, load = read) {
  const file = String(input.file_path || input.notebook_path || '');
  if (!path.isAbsolute(file)) throw new Bad('Unknown file.');
  const old = load(file);
  if (tool === 'Write') return { file, before: old ?? '', after: String(input.content ?? ''), created: old === null };
  if (tool === 'NotebookEdit') {
    let cell = null; try { cell = JSON.parse(old).cells.find(c => c.id === input.cell_id); } catch {}
    const src = cell && input.edit_mode !== 'insert' ? [].concat(cell.source).join('') : '';
    return { file, before: src, after: input.edit_mode === 'delete' ? '' : String(input.new_source ?? ''), partial: true };
  }
  const edits = tool === 'MultiEdit' ? input.edits || [] : [input]; let text = old ?? '', ok = true;
  for (const e of edits) {
    const a = String(e.old_string ?? ''), b = String(e.new_string ?? '');
    if (!a) { if (text) ok = false; else text = b; continue; }
    const at = text.indexOf(a); if (at < 0) { ok = false; break; }
    text = e.replace_all ? text.split(a).join(b) : text.slice(0, at) + b + text.slice(at + a.length);
  }
  if (ok) return { file, before: old ?? '', after: text, created: old === null };
  return { file, before: edits.map(e => e.old_string ?? '').join('\n'), after: edits.map(e => e.new_string ?? '').join('\n'), partial: true };
}
export async function unified(before, after) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatcher-')), a = path.join(dir, 'a'), b = path.join(dir, 'b');
  try {
    fs.writeFileSync(a, before, { mode: 0o600 }); fs.writeFileSync(b, after, { mode: 0o600 });
    const out = await run('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '--', a, b], { cwd: dir, okCodes: [1] });
    const at = out.indexOf('\n@@'); return at < 0 ? '' : out.slice(at + 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Hunks of a unified diff; every line keeps its own line ending so files without a final newline survive
export function hunks(diff) {
  const out = []; let h = null, last = '';
  for (const l of diff.split('\n')) {
    const m = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(l);
    if (m) { h = { at: m[2] === '0' ? +m[1] : +m[1] - 1, old: [], new: [] }; out.push(h); continue; }
    if (!h || !l) continue;
    if (l[0] === '\\') { for (const k of last === ' ' ? ['old', 'new'] : last === '-' ? ['old'] : ['new']) h[k][h[k].length - 1] = h[k].at(-1).slice(0, -1); continue; }
    last = l[0]; if (last !== '+') h.old.push(l.slice(1) + '\n'); if (last !== '-') h.new.push(l.slice(1) + '\n');
  }
  return out;
}
export function apply(before, hs, keep) {
  const L = before.match(/[^\n]*\n|[^\n]+$/g) || [], out = []; let at = 0;
  hs.forEach((h, i) => { out.push(...L.slice(at, h.at), ...(keep(i) ? h.new : h.old)); at = h.at + h.old.length; });
  return [...out, ...L.slice(at)].join('');
}

function finish(r, decision) { if (!pending.delete(r.id)) return; r.answer(decision ? { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } } : {}); emit({ type: 'review' }); }
// called by the hook; answer(json) ends the waiting request
export async function request(key, mode, p, answer) {
  const t = [...terms.values()].find(t => t.hookKey && t.hookKey.length === key.length && crypto.timingSafeEqual(Buffer.from(t.hookKey), Buffer.from(key)));
  if (!t) return null;
  const input = p.tool_input || {}, file = input.file_path || input.notebook_path;
  // the edit went through (answered in the terminal), so a review of the same file is stale
  const place = [t.id, p.agent_id || '', file].join('\0'), left = partly.get(place); partly.delete(place);
  if (mode === 'done') { for (const r of [...pending.values()]) if (r.term === t.id && r.file === file && r.agent === (p.agent_id || null)) finish(r); answer(left && Date.now() - left.at < 60000 ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: left.text } } : {}); return null; }
  const r = { id: crypto.randomUUID(), term: t.id, tool: p.tool_name, agent: p.agent_id || null, file: String(file), at: Date.now(), diff: '', add: 0, del: 0, error: null, answer };
  try {
    const c = change(p.tool_name, input); r.created = !!c.created; r.partial = !!c.partial; r.diff = await unified(c.before, c.after);
    // offered only when rebuilding the file from all parts gives exactly what Claude proposed
    const hs = hunks(r.diff); if (!c.partial && hs.length > 1 && ['Edit', 'Write'].includes(p.tool_name) && apply(c.before, hs, () => true) === c.after) Object.assign(r, { hunks: hs, before: c.before, input });
    for (const l of r.diff.split('\n')) { if (l[0] === '+') r.add++; else if (l[0] === '-') r.del++; }
  } catch (e) { r.error = e instanceof Bad ? e.message : 'The difference cannot be shown.'; }
  pending.set(r.id, r); emit({ type: 'review' });
  return () => finish(r); // hook process is gone
}
export const list = () => [...pending.values()].filter(r => terms.has(r.term)).map(({ id, term, file, at, add, del, created }) => ({ id, term, file, at, add, del, created: !!created }));
// Claude went back to its prompt: the question was answered in the terminal
export function settle(termId) { for (const r of [...pending.values()]) if (r.term === termId && Date.now() - r.at > 6000) finish(r); }
const get = id => { const r = pending.get(id); if (!r) throw new Bad('This change has already been answered.'); return r; };
export const show = id => { const { file, diff, add, del, created, partial, error, term, hunks } = get(id); return { id, term, file, diff, add, del, created, partial, error, parts: hunks?.length || 0 }; };
export function decide(b) {
  const r = get(b.id);
  const skip = new Set((Array.isArray(b.skip) ? b.skip : []).map(Number));
  if (b.decision === 'allow' && skip.size) {
    if (!r.hunks) throw new Bad('This change cannot be accepted in parts.');
    if (r.hunks.every((_, i) => skip.has(i))) throw new Bad('All parts are left out. Use “Reject” for that.');
    const text = apply(r.before, r.hunks, i => !skip.has(i));
    const out = r.hunks.filter((_, i) => skip.has(i)).map(h => 'Kept as it was:\n' + h.old.join('') + '\nYour version, not written:\n' + h.new.join('')).join('\n\n');
    partly.set([r.term, r.agent || '', r.file].join('\0'), { at: Date.now(), text: 'The user accepted only a part of this edit in the review. The file on disk differs from what you proposed: ' + skip.size + ' of ' + r.hunks.length + ' parts were left out on purpose. Do not write them again unless asked, and say so if you report the result.\n\n' + out.slice(0, 6000) });
    finish(r, { behavior: 'allow', updatedInput: r.tool === 'Write' ? { ...r.input, content: text } : { ...r.input, old_string: r.before, new_string: text, replace_all: false } });
  } else if (b.decision === 'allow') finish(r, { behavior: 'allow' });
  else if (b.decision === 'session') finish(r, { behavior: 'allow', updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] });
  else if (b.decision === 'deny') { const m = String(b.message || '').trim().slice(0, 4000); finish(r, { behavior: 'deny', message: m ? 'The user rejected this edit and said: ' + m : 'The user rejected this edit. Ask what to change before trying again.' }); }
  else if (b.decision === 'terminal') finish(r);
  else throw new Bad('Unknown action.');
  return {};
}
