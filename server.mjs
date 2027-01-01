#!/usr/bin/env node
// Dispatcher: all coding agent sessions in one window.
// Does not read the Keychain or .credentials.json, and sends nothing out of this computer.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';
import { Bad, openPage } from './lib/util.mjs';
import { DATA } from './lib/store.mjs';
import { terms, clients, info, adopt, replay } from './lib/terminals.mjs';
import { API, reopen, onClick } from './lib/api.mjs';
import { openWindow } from './lib/clicks.mjs';
import { request as review } from './lib/review.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8')).version;
const PORT = Number(process.env.PORT) || 4777;

// Token: without it other programs and web sites cannot open terminals.
const TOKEN_FILE = path.join(DATA, 'token');
let TOKEN = '';
try { TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch {}
if (!/^[0-9a-f]{64}$/.test(TOKEN)) {
  TOKEN = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(TOKEN_FILE, TOKEN, { mode: 0o600 });
}
const tokenOk = t => typeof t === 'string' && t.length === 64 && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(TOKEN));

const STATIC = {
  '/': ['public/index.html', 'text/html'], '/style.css': ['public/style.css', 'text/css'],
  '/manifest.webmanifest': ['public/manifest.webmanifest', 'application/manifest+json'], '/icon.svg': ['public/icon.svg', 'image/svg+xml'],
  ...Object.fromEntries(['icon-192.png', 'icon-512.png', 'apple-touch-icon.png'].map(f => ['/' + f, ['public/' + f, 'image/png']])),
  ...Object.fromEntries(fs.readdirSync(path.join(DIR, 'public')).filter(f => f.endsWith('.js')).map(f => ['/' + f, ['public/' + f, 'text/javascript']])),
  '/xterm.js': ['node_modules/@xterm/xterm/lib/xterm.js', 'text/javascript'], '/xterm.css': ['node_modules/@xterm/xterm/css/xterm.css', 'text/css'],
  '/fit.js': ['node_modules/@xterm/addon-fit/lib/addon-fit.js', 'text/javascript'],
};
for (const [f] of Object.values(STATIC)) if (!fs.existsSync(path.join(DIR, f))) {
  console.error(`Missing ${f}. Run this first: npm ci --ignore-scripts`); process.exit(1);
}

const HEADERS = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
  // the browser itself forbids the page to talk to anything except this server
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src 'self' data:; manifest-src 'self'; frame-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];

const server = http.createServer(async (req, res) => {
  const reply = (code, type, body) => { res.writeHead(code, { ...HEADERS, 'content-type': type + '; charset=utf-8' }); res.end(body); };
  const json = (code, o) => reply(code, 'application/json', JSON.stringify(o));
  try {
    if (!HOSTS.includes(req.headers.host)) return reply(403, 'text/plain', 'Forbidden');
    const url = req.url.split('?')[0];
    if (req.method === 'GET') {
      // lets `npm run open` make sure that this is our server before it hands over the key
      if (url === '/hello') { const n = new URLSearchParams(req.url.split('?')[1]).get('n') || ''; return /^[0-9a-f]{32,64}$/.test(n) ? reply(200, 'text/plain', crypto.createHmac('sha256', TOKEN).update('hello ' + n).digest('hex')) : reply(400, 'text/plain', 'Bad request'); }
      if (!Object.hasOwn(STATIC, url)) return reply(404, 'text/plain', 'Not found');
      // Safari gives a Dock app its own empty storage, so the page asks for a manifest whose start address carries the key
      if (url === '/manifest.webmanifest' && tokenOk(new URLSearchParams(req.url.split('?')[1]).get('k'))) return reply(200, STATIC[url][1], JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(DIR, STATIC[url][0]), 'utf8')), start_url: '/#' + TOKEN }));
      return reply(200, STATIC[url][1], fs.readFileSync(path.join(DIR, STATIC[url][0])));
    }
    if (req.method === 'POST' && (url === '/hook/review' || url === '/hook/done')) { // called by Claude Code hooks, own key per terminal
      if (req.headers.origin) return json(403, {});
      let body = '', gone = null, over = false; const dec = new StringDecoder('utf8');
      for await (const c of req) { body += dec.write(c); if (body.length > 30e6) return json(413, {}); }
      res.on('error', () => {}); res.on('close', () => { over = true; gone?.(); });
      const answer = o => { if (!over && !res.headersSent) json(200, o); };
      gone = await review(String(req.headers['x-hook-key'] || ''), url.slice(6), JSON.parse(body), answer);
      if (over) gone?.(); else if (!gone) answer({}); return;
    }
    if (req.method !== 'POST' || !url.startsWith('/api/')) return reply(405, 'text/plain', 'Method not allowed');
    if (!tokenOk(req.headers['x-token']) || (req.headers.origin && !HOSTS.some(h => req.headers.origin === 'http://' + h))) return json(401, { error: 'Invalid key.' });
    if (url === '/api/stream') {
      res.writeHead(200, { ...HEADERS, 'content-type': 'application/x-ndjson' });
      res.on('error', () => {}); res.on('close', () => clients.delete(res));
      for (const t of terms.values()) {
        res.write(JSON.stringify({ type: 'term', term: info(t) }) + '\n');
        for (const m of replay(t)) res.write(JSON.stringify(m) + '\n');
      }
      res.write(JSON.stringify({ type: 'ready', version: VERSION }) + '\n'); clients.add(res); return;
    }
    const name = url.slice(5);
    if (!Object.hasOwn(API, name)) return json(404, { error: 'Unknown.' });
    let body = '', dec = new StringDecoder('utf8');
    for await (const c of req) { body += dec.write(c); if (body.length > 30e6) return json(413, { error: 'Too much data.' }); }
    json(200, await API[name](body ? JSON.parse(body) : {}));
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    if (!res.headersSent) json(e instanceof Bad ? 400 : 500, { error: e instanceof Bad ? e.message : 'Server error.' });
  }
});
server.requestTimeout = 0; // a review may wait for hours
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is taken. Another port: PORT=${PORT + 1} npm start` : e.message); process.exit(1); });

// two servers over the same data would fight for the terminals
const PID = path.join(DATA, 'server.pid'), SERVICE = !!process.env.DISPATCHER_SERVICE;
let other = 0; try { other = Number(fs.readFileSync(PID, 'utf8')); } catch {}
if (other && other !== process.pid) { let cmd = ''; try { cmd = execFileSync('ps', ['-o', 'command=', '-p', String(other)], { encoding: 'utf8' }); } catch {} if (/server\.mjs|service-run\.mjs/.test(cmd)) { console.error('Dispatcher is already running. ' + (process.platform === 'darwin' ? 'Open it: npm run open' : 'Open the link that it printed when it started.')); process.exit(1); } }
fs.writeFileSync(PID, String(process.pid), { mode: 0o600 });
if (SERVICE) try { const f = fs.openSync(path.join(DATA, 'service.log'), 'r+'); try { if (fs.fstatSync(f).size > 1e6) fs.ftruncateSync(f); } finally { fs.closeSync(f); } } catch {}

await adopt();
// `localhost` can also mean ::1; if that address stayed free, another user of this computer could answer there and get the key
await new Promise(ok => {
  const v6 = http.createServer((q, r) => server.emit('request', q, r)); v6.requestTimeout = 0;
  v6.on('error', e => { if (e.code !== 'EADDRINUSE') return ok(); console.error(`Port ${PORT} is taken on the address ::1. Another port: PORT=${PORT + 1} npm start`); process.exit(1); }); v6.listen(PORT, '::1', ok);
});
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}/#${TOKEN}`;
  if (SERVICE) console.log(new Date().toISOString() + ' Dispatcher is running on port ' + PORT); // the key stays out of the log
  else console.log(`\nDispatcher is running.\n${url}\n\nThe link contains your local key, do not share it. Ctrl+C stops only Dispatcher, open sessions keep working.\n`);
  if (process.platform === 'darwin' && !process.env.NO_OPEN) openPage(url);
  onClick(() => openWindow(PORT, TOKEN).catch(e => console.error('open', e.message)));
  setTimeout(() => reopen().catch(console.error), 1500);
});
const bye = () => { try { if (fs.readFileSync(PID, 'utf8') === String(process.pid)) fs.rmSync(PID); } catch {} process.exit(0); };
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, bye);
