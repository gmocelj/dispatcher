#!/usr/bin/env node
// Dispatcher with invented data, to look around: node scripts/demo.mjs. With --pictures it also prepares new pictures for docs/images.
// Everything lives in a temporary folder that is removed at the end. The real HOME is never read: the server and all
// programs under it get a new environment with an invented HOME, and stand-ins take the place of the agents.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from './demo/data.mjs';
import { squeeze } from './demo/png.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url)), SERVER = path.join(DIR, '../server.mjs'), AGENT = path.join(DIR, 'demo/agent.mjs');
const TOP = fs.realpathSync(fs.mkdtempSync('/tmp/dispatcher-demo-')), at = n => path.join(TOP, n), [HOME, DATA, BIN, TMP] = ['home', 'data', 'bin', 'tmp'].map(at); // short: a socket name may have about 100 characters
for (const d of [HOME, DATA, BIN, TMP]) fs.mkdirSync(d, { mode: 0o700 });

// built from nothing, not from process.env, so no setting can lead to the real files
const env = { HOME, DISPATCHER_DATA: DATA, TMPDIR: TMP, PATH: BIN + ':/usr/bin:/bin:/usr/sbin:/sbin', SHELL: '/bin/sh', LANG: 'en_US.UTF-8', TERM: 'xterm-256color', NO_OPEN: '1', USER: 'demo', LOGNAME: 'demo', GIT_CONFIG_NOSYSTEM: '1', PYTHONDONTWRITEBYTECODE: '1' };
const program = (name, line) => fs.writeFileSync(path.join(BIN, name), `#!/bin/sh\nexec ${line} "$@"\n`, { mode: 0o755 }), quote = s => `'${s.replace(/'/g, `'\\''`)}'`;
for (const name of ['claude', 'codex', 'copilot', 'npm']) program(name, `${quote(process.execPath)} ${quote(AGENT)} ${name}`);
for (const name of ['git', 'python3']) { // the first one that works without the real HOME
  const f = (process.env.PATH || '').split(':').filter(d => path.isAbsolute(d)).map(d => path.join(d, name)).find(f => fs.existsSync(f) && spawnSync(f, ['--version'], { env, cwd: HOME, stdio: 'ignore' }).status === 0);
  if (!f) { fs.rmSync(TOP, { recursive: true, force: true }); console.error(name + ' is needed and was not found.'); process.exit(1); } program(name, quote(f));
}

const PICTURES = process.argv.includes('--pictures'), IMAGES = path.join(DIR, '../docs/images');
let server = null, ending = false;
const sleep = ms => new Promise(ok => setTimeout(ok, ms)), RUN = path.join(DATA, 'run'), socks = () => { try { return fs.readdirSync(RUN).filter(f => f.endsWith('.sock')); } catch { return []; } };
async function end(code = 0) {
  if (ending) return; ending = true; if (server?.exitCode === null && server.signalCode === null) { const gone = new Promise(ok => server.once('exit', ok)); server.kill('SIGTERM'); await Promise.race([gone, sleep(4000)]); }
  const born = () => { try { return fs.readdirSync(RUN).filter(f => f.endsWith('.json')).every(f => fs.existsSync(path.join(RUN, f.replace('.json', '.sock')))); } catch { return true; } };
  for (let i = 0; i < 50 && !born(); i++) await sleep(100); // a terminal that is only starting has no socket yet
  for (const f of socks()) { const c = net.connect(path.join(RUN, f), () => c.end(Buffer.from([75, 0, 0, 0, 0]))); c.on('error', () => {}); c.resume(); } // K: close this terminal
  for (let i = 0; i < 80 && socks().length; i++) await sleep(100);
  if (PICTURES && !code) for (const f of fs.readdirSync(IMAGES)) if (f.endsWith('.png')) squeeze(path.join(IMAGES, f));
  fs.rmSync(TOP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit(code);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => end());
process.on('uncaughtException', e => { console.error(e); end(1); });

const demo = build({ HOME, DATA, env });
const port = await new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
server = spawn(process.execPath, [SERVER], { env: { ...env, PORT: String(port) }, cwd: HOME, stdio: ['ignore', 'ignore', 'inherit'], detached: true }); // detached: Ctrl+C reaches only this script, which then ends all in order
server.on('exit', () => end(1));
const key = () => fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim();
const api = (name, body = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, path: '/api/' + name, method: 'POST', headers: { 'x-token': key() } }, res => { let t = ''; res.setEncoding('utf8'); res.on('data', d => { t += d; }); res.on('end', () => { const o = JSON.parse(t); res.statusCode === 200 ? ok(o) : no(new Error(name + ': ' + o.error)); }); }); r.on('error', no); r.end(JSON.stringify(body)); });
for (let i = 0; ; i++) try { await api('overview'); break; } catch (e) { if (i > 150) throw e; await sleep(100); }
for (const id of demo.open) { await api('open', { mode: 'resume', id, rows: 45, cols: 130 }); await sleep(120); } // one after another: the order gives the numbers
for (let i = 0; i < 100 && !(await api('overview')).reviews.length; i++) await sleep(100);
// what is still going on must keep being written, otherwise it counts as interrupted
setInterval(() => { const now = new Date(); for (const f of demo.alive) try { fs.utimesSync(f, now, now); } catch {} }, 120e3);
console.log(`\nDispatcher demo with invented data. No agent runs and nothing real is read.\nhttp://localhost:${port}/#${key()}\n\nCtrl+C stops it and removes the data.\n`);
if (PICTURES) { const f = at('pictures.js'); fs.writeFileSync(f, fs.readFileSync(path.join(DIR, 'demo/pictures.js'), 'utf8').replace('%LINK%', `http://localhost:${port}/#${key()}`).replace('%OUT%', IMAGES)); console.log('To take the pictures again, run this file with Playwright: ' + f + '\n'); }
