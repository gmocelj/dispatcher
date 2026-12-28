// Every test file runs in its own process with an invented HOME, so real conversations and keys are never touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// short path: a unix socket name may have about 100 characters
export const HOME = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : os.tmpdir(), 'dsp-')));
process.on('exit', () => fs.rmSync(HOME, { recursive: true, force: true }));
export const BIN = path.join(HOME, 'bin'), DATA = path.join(HOME, 'data');
fs.mkdirSync(BIN); for (const f of fs.readdirSync(path.join(ROOT, 'test/bin'))) { fs.writeFileSync(path.join(BIN, f), `#!/bin/sh\nexec "${process.execPath}" "${path.join(ROOT, 'test/bin', f)}" "$@"\n`, { mode: 0o755 }); }
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'COPILOT_HOME', 'DISPATCHER_SERVICE', 'DISPATCHER_HOOK_KEY', 'DISPATCHER_HOOK_PORT']) delete process.env[k];
Object.assign(process.env, { HOME, DISPATCHER_DATA: DATA, NO_OPEN: '1', PATH: BIN + ':' + process.env.PATH, SHELL: '/bin/sh', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

export const sleep = ms => new Promise(ok => setTimeout(ok, ms));
export async function until(f, what, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error('Timed out: ' + what); await sleep(100); } }
export const uuid = () => crypto.randomUUID();
export const folder = name => { const d = path.join(HOME, name); fs.mkdirSync(d, { recursive: true }); return d; };
export const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Array.isArray(text) ? text.map(o => JSON.stringify(o)).join('\n') + '\n' : text); return file; };
export const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
export function repo(name) { const d = folder(name); git(d, 'init', '-q', '-b', 'main'); put(path.join(d, 'a.txt'), 'one\ntwo\nthree\n'); git(d, 'add', '.'); git(d, 'commit', '-qm', 'first'); return d; }
export const slug = p => p.replace(/[^a-zA-Z0-9]/g, '-');

// a Claude conversation; items: [role, text or content blocks, extra fields]
export function claudeSession(cwd, items, id = uuid()) {
  let parentUuid = null; const L = items.map(([type, content, more], i) => { const o = { parentUuid, isSidechain: false, cwd, sessionId: id, type, uuid: uuid(), timestamp: new Date(Date.now() - 1e6 + i * 1000).toISOString(), message: { role: type, content }, ...more }; parentUuid = o.uuid; return o; });
  return { id, lines: L, file: put(path.join(HOME, '.claude/projects', slug(cwd), id + '.jsonl'), L) };
}

export async function server() {
  // a port that is free on both addresses; another program may listen on a random one; only our server knows the answer to /hello
  const free = (port, host) => new Promise(ok => { const x = net.createServer(); x.on('error', e => ok(e.code === 'EADDRINUSE' ? 0 : -1)); // -1: this computer has no such address
    x.listen(port, host, () => { const p = x.address().port; x.close(() => ok(p)); }); });
  let port = 0; while (!port) { port = await free(0, '127.0.0.1'); if (port && !await free(port, '::1')) port = 0; }
  const start = () => spawn(process.execPath, [path.join(ROOT, 'server.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  const s = { port, log: '' }, watch = () => { for (const o of [s.proc.stdout, s.proc.stderr]) o.on('data', d => { s.log += d; }); };
  s.raw = (method, url, { headers = {}, body } = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, path: url, method, headers }, res => { let t = ''; res.setEncoding('utf8'); res.on('data', d => { t += d; }); res.on('end', () => ok({ code: res.statusCode, headers: res.headers, text: t })); }); r.on('error', no); r.end(body); });
  s.key = () => fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim();
  s.api = async (name, body = {}) => { const r = await s.raw('POST', '/api/' + name, { headers: { 'x-token': s.key() }, body: JSON.stringify(body) }), o = JSON.parse(r.text); if (r.code !== 200) throw Object.assign(new Error(o.error), { code: r.code }); return o; };
  s.up = async () => { s.proc = start(); watch(); const n = 'ab'.repeat(24); await until(() => s.raw('GET', '/hello?n=' + n).then(r => r.text === crypto.createHmac('sha256', s.key()).update('hello ' + n).digest('hex'), () => false), 'server start: ' + s.log); };
  s.kill = sig => new Promise(ok => { s.proc.once('exit', ok); s.proc.kill(sig); });
  s.screen = id => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, path: '/api/stream', method: 'POST', headers: { 'x-token': s.key() } }, res => { let t = ''; const D = []; res.setEncoding('utf8'); res.on('data', d => { t += d; const L = t.split('\n'); t = L.pop(); for (const l of L) { const m = JSON.parse(l); if (m.type === 'data' && m.id === id) D.push(Buffer.from(m.d, 'base64')); if (m.type === 'ready') { r.destroy(); ok(Buffer.concat(D).toString()); } } }); }); r.on('error', no); r.end('{}'); });
  await s.up(); return s;
}
