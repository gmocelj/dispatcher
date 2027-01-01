// macOS service: node lib/service.mjs on | off | restart | status | open
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { openPage } from './util.mjs';
import { build } from './app.mjs';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT) || 4777, DATA = process.env.DISPATCHER_DATA || path.join(os.homedir(), '.dispatcher');
const LABEL = 'local.dispatcher' + (PORT === 4777 ? '' : '.' + PORT), DOMAIN = 'gui/' + process.getuid();
const PLIST = path.join(os.homedir(), 'Library/LaunchAgents', LABEL + '.plist'), LOG = path.join(DATA, 'service.log');
const ctl = (...a) => spawnSync('/bin/launchctl', a, { encoding: 'utf8' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const loaded = () => ctl('print', DOMAIN + '/' + LABEL).status === 0;
const alive = () => fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(1500) }).then(async r => (await r.text()).includes('<title>Dispatcher</title>'), () => false);
const key = () => fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim();
// only the server that knows the key can answer; another program on the same port cannot
const ours = () => { const n = crypto.randomBytes(24).toString('hex'); return fetch(`http://localhost:${PORT}/hello?n=${n}`, { signal: AbortSignal.timeout(1500) }).then(async r => await r.text() === crypto.createHmac('sha256', key()).update('hello ' + n).digest('hex'), () => false); };
const fail = m => { console.error(m); process.exit(1); };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// a path that survives a Homebrew upgrade of Node, when there is one
const node = () => (process.env.PATH || '').split(':').map(p => path.join(p, 'node')).find(p => { try { return fs.realpathSync(p) === fs.realpathSync(process.execPath); } catch { return false; } }) || process.execPath;
const plist = app => { const str = s => `<string>${esc(s)}</string>`, env = { DISPATCHER_SERVICE: '1', NO_OPEN: '1', PORT, DISPATCHER_DATA: DATA, SHELL: process.env.SHELL || '/bin/zsh', ...(app && { DISPATCHER_APP: '1' }) }; return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${str(LABEL)}
<key>ProgramArguments</key><array>${app ? str(app) : ''}${str(node())}${str(path.join(DIR, 'lib/service-run.mjs'))}</array>
<key>WorkingDirectory</key>${str(DIR)}
<key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k, v]) => `<key>${k}</key>${str(v)}`).join('')}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>10</integer>
<key>AbandonProcessGroup</key><true/>
<key>ProcessType</key><string>Interactive</string>
<key>Umask</key><integer>63</integer>
<key>StandardOutPath</key>${str(LOG)}
<key>StandardErrorPath</key>${str(LOG)}
</dict></plist>
`; };
async function until(want, s = 25) { for (let i = 0; i < s * 4; i++) { if (await alive() === want) return true; await wait(250); } return false; }
async function unload() { if (!loaded()) return; ctl('bootout', DOMAIN + '/' + LABEL); for (let i = 0; i < 40 && loaded(); i++) await wait(250); }
async function load() {
  let r; for (let i = 0; i < 5; i++) { r = ctl('bootstrap', DOMAIN, PLIST); if (r.status === 0) return; await wait(1000); }
  fail('The service was not turned on: ' + r.stderr.trim());
}
// a service made by an older version starts node directly; only that is changed, its other settings stay
async function named() {
  const pl = (...a) => spawnSync('/usr/bin/plutil', [...a, PLIST], { encoding: 'utf8' }), old = fs.readFileSync(PLIST, 'utf8');
  if (old.includes('<key>DISPATCHER_APP</key>')) { await build(DATA); return false; } const app = await build(DATA); if (!app) return false;
  if (pl('-insert', 'ProgramArguments.0', '-string', app).status === 0 && pl('-insert', 'EnvironmentVariables.DISPATCHER_APP', '-string', '1').status === 0) return true;
  fs.writeFileSync(PLIST, old, { mode: 0o600 }); return false;
}

const CMD = {
  async on() {
    if (!loaded() && await alive()) fail('Dispatcher is already running from a terminal. Stop it with Ctrl+C, then try again. Open sessions keep working.');
    fs.mkdirSync(DATA, { recursive: true, mode: 0o700 }); fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    const app = await build(DATA); await unload(); fs.writeFileSync(PLIST, plist(app), { mode: 0o600 }); await load();
    if (!await until(true)) fail('The service is on, but Dispatcher is not responding. See ' + LOG);
    console.log(`The service is on and will start when you log in to the Mac.\nOpen it: npm run open`);
  },
  async off() { await unload(); fs.rmSync(PLIST, { force: true }); console.log('The service is off and removed. Open sessions keep working; you will see them when you start Dispatcher again.'); },
  async restart() { if (!loaded()) fail('The service is not on. Turn it on: npm run service:on'); if (await named()) { await unload(); await load(); } else ctl('kickstart', '-k', DOMAIN + '/' + LABEL); await wait(700); if (!await until(true)) fail('Dispatcher is not responding. See ' + LOG); console.log('Dispatcher was restarted. Sessions were not interrupted.'); },
  async status() { console.log('Service: ' + (loaded() ? 'on' : 'off') + '\nDispatcher: ' + (await alive() ? 'running on http://localhost:' + PORT : 'not responding')); },
  async open() { if (!await alive()) fail('Dispatcher is not running. Start it: npm run service:on'); if (!await ours()) fail('On port ' + PORT + ' another program is answering, not your Dispatcher, so the key was not sent. If you have just updated Dispatcher, run: npm run service:restart'); if (await openPage(`http://localhost:${PORT}/#` + key())) fail('The browser did not open.'); },
  async key() { execFileSync('/usr/bin/pbcopy', { input: key() }); console.log('The key is copied. Paste it into the Dispatcher window. Do not share it with anyone.'); },
  async 'key:new'() { const f = path.join(DATA, 'token'); fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); fs.chmodSync(f, 0o600); if (loaded()) await CMD.restart(); else console.log('The new key is valid from the next start of Dispatcher.'); console.log('The old key no longer works. ' + (process.platform === 'darwin' ? 'Copy the new one with npm run key and paste it into the window.' : 'Start Dispatcher again and open the link it prints.')); },
};
if (process.platform !== 'darwin' && process.argv[2] !== 'key:new') fail(['open', 'key'].includes(process.argv[2]) ? 'This works only on macOS. On Linux open the link that npm start prints; it contains the key.' : 'The service is only for macOS for now. On Linux use npm start.');
const f = Object.hasOwn(CMD, process.argv[2] || '') && CMD[process.argv[2]]; if (!f) fail('Use: on, off, restart, status, open, key or key:new.');
await f();
