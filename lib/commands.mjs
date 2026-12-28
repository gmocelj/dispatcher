// Project commands: .vscode/tasks.json and scripts from package.json
import fs from 'node:fs';
import path from 'node:path';
import { Bad, needDir, HOME } from './util.mjs';

const SHELL = process.env.SHELL || '/bin/sh';
// JSON with comments and trailing commas; quoted text is left alone
export function jsonc(s) {
  const clean = s.replace(/^\uFEFF/, '').replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m[0] === '"' ? m : ' ');
  return JSON.parse(clean.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, m => m[0] === '"' ? m : ''));
}
const load = f => { try { return jsonc(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw new Bad('Cannot read ' + path.basename(f) + ': ' + e.message); } };
const q = s => /^[\w@%+=:,./-]+$/.test(s) ? s : "'" + s.replace(/'/g, `'\\''`) + "'";
const pm = d => fs.existsSync(path.join(d, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(d, 'yarn.lock')) ? 'yarn' : fs.existsSync(path.join(d, 'bun.lock')) || fs.existsSync(path.join(d, 'bun.lockb')) ? 'bun' : 'npm';

export function commands(dir) {
  const d = needDir(dir), out = [], errors = [];
  let tasks = null, pkg = null;
  try { tasks = load(path.join(d, '.vscode/tasks.json')); } catch (e) { errors.push(e.message); }
  try { pkg = load(path.join(d, 'package.json')); } catch (e) { errors.push(e.message); }
  for (const raw of Array.isArray(tasks?.tasks) ? tasks.tasks : []) {
    const t = { ...raw, ...(raw[process.platform === 'darwin' ? 'osx' : 'linux'] || {}) }, label = String(t.label || t.taskName || t.script || t.command || '');
    if (label) out.push({ key: 'task:' + label, label, source: 'tasks.json', detail: typeof t.command === 'string' ? t.command : t.script || '', deps: [].concat(t.dependsOn || []).map(x => 'task:' + (typeof x === 'string' ? x : x?.label || x?.task || '')), t });
  }
  for (const [name, cmd] of Object.entries(pkg?.scripts || {})) out.push({ key: 'npm:' + name, label: name, source: 'package.json', detail: String(cmd), deps: [], script: name });
  return { list: out, errors };
}
export function plan(dir, key, seen = new Set()) { // everything that has to run for one command
  const d = needDir(dir), { list } = commands(d), c = list.find(c => c.key === key);
  if (!c) throw new Bad('The command no longer exists: ' + String(key).replace(/^\w+:/, ''));
  if (seen.has(key)) return []; seen.add(key);
  const sub = s => String(s).replace(/\$\{(workspaceFolder|workspaceRoot|userHome|pathSeparator|workspaceFolderBasename|env:(\w+))\}/g, (_, k, e) => e ? process.env[e] || '' : k === 'userHome' ? HOME : k === 'pathSeparator' ? '/' : k === 'workspaceFolderBasename' ? path.basename(d) : d);
  const out = c.deps.flatMap(k => plan(d, k, seen)), t = c.t;
  if (c.script) out.push({ key, label: c.label, cwd: d, argv: [pm(d), 'run', c.script] });
  else {
    const cwd = needDir(path.resolve(d, sub(t.options?.cwd || d))), env = Object.fromEntries(Object.entries(t.options?.env || {}).map(([k, v]) => [k, sub(v)]));
    const args = (t.args || []).map(a => sub(typeof a === 'string' ? a : a.value));
    if (t.type === 'npm') out.push({ key, label: c.label, cwd: t.path ? needDir(path.resolve(d, sub(t.path))) : cwd, env, argv: t.script === 'install' ? [pm(d), 'install'] : [pm(d), 'run', String(t.script)] });
    else if (t.command) { const cmd = sub(typeof t.command === 'string' ? t.command : t.command.value); if (/\$\{(input|command|file)/.test(cmd + args.join(' '))) throw new Bad('The command needs VS Code variables that Dispatcher does not support.'); out.push({ key, label: c.label, cwd, env, argv: t.type === 'process' ? [cmd, ...args] : [SHELL, '-c', [cmd, ...args.map(q)].join(' ')] }); }
  }
  if (!out.length) throw new Bad('The command has nothing to run.');
  return out;
}
