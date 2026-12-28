// macOS service: node lib/service.mjs on | off | restart | status | open
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { openPage } from './util.mjs';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT) || 4777, DATA = process.env.DISPECER_DATA || path.join(os.homedir(), '.dispecer');
const LABEL = 'local.dispecer' + (PORT === 4777 ? '' : '.' + PORT), DOMAIN = 'gui/' + process.getuid();
const PLIST = path.join(os.homedir(), 'Library/LaunchAgents', LABEL + '.plist'), LOG = path.join(DATA, 'service.log');
const ctl = (...a) => spawnSync('/bin/launchctl', a, { encoding: 'utf8' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const loaded = () => ctl('print', DOMAIN + '/' + LABEL).status === 0;
const alive = () => fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(1500) }).then(async r => (await r.text()).includes('<title>Dispečer</title>'), () => false);
const key = () => fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim();
// only the server that knows the key can answer; another program on the same port cannot
const ours = () => { const n = crypto.randomBytes(24).toString('hex'); return fetch(`http://localhost:${PORT}/hello?n=${n}`, { signal: AbortSignal.timeout(1500) }).then(async r => await r.text() === crypto.createHmac('sha256', key()).update('hello ' + n).digest('hex'), () => false); };
const fail = m => { console.error(m); process.exit(1); };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// a path that survives a Homebrew upgrade of Node, when there is one
const node = () => (process.env.PATH || '').split(':').map(p => path.join(p, 'node')).find(p => { try { return fs.realpathSync(p) === fs.realpathSync(process.execPath); } catch { return false; } }) || process.execPath;
const plist = () => { const str = s => `<string>${esc(s)}</string>`, env = { DISPECER_SERVICE: '1', NO_OPEN: '1', PORT, DISPECER_DATA: DATA, SHELL: process.env.SHELL || '/bin/zsh' }; return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${str(LABEL)}
<key>ProgramArguments</key><array>${str(node())}${str(path.join(DIR, 'lib/service-run.mjs'))}</array>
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

const CMD = {
  async on() {
    if (!loaded() && await alive()) fail('Dispečer već radi iz terminala. Ugasi ga sa Ctrl+C, pa ponovi. Otvorene sesije nastavljaju da rade.');
    fs.mkdirSync(DATA, { recursive: true, mode: 0o700 }); fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    await unload(); fs.writeFileSync(PLIST, plist(), { mode: 0o600 });
    let r; for (let i = 0; i < 5; i++) { r = ctl('bootstrap', DOMAIN, PLIST); if (r.status === 0) break; await wait(1000); }
    if (r.status) fail('Servis nije uključen: ' + r.stderr.trim());
    if (!await until(true)) fail('Servis je uključen, ali Dispečer ne odgovara. Pogledaj ' + LOG);
    console.log(`Servis je uključen i pokretaće se pri prijavi na Mac.\nOtvori ga: npm run open`);
  },
  async off() { await unload(); fs.rmSync(PLIST, { force: true }); console.log('Servis je isključen i uklonjen. Otvorene sesije nastavljaju da rade; vidiš ih kad ponovo pokreneš Dispečer.'); },
  async restart() { if (!loaded()) fail('Servis nije uključen. Uključi ga: npm run service:on'); ctl('kickstart', '-k', DOMAIN + '/' + LABEL); await wait(700); if (!await until(true)) fail('Dispečer ne odgovara. Pogledaj ' + LOG); console.log('Dispečer je ponovo pokrenut. Sesije nisu prekidane.'); },
  async status() { console.log('Servis: ' + (loaded() ? 'uključen' : 'isključen') + '\nDispečer: ' + (await alive() ? 'radi na http://localhost:' + PORT : 'ne odgovara')); },
  async open() { if (!await alive()) fail('Dispečer ne radi. Pokreni ga: npm run service:on'); if (!await ours()) fail('Na portu ' + PORT + ' ne odgovara tvoj Dispečer nego neki drugi program, pa ključ nije poslat. Ako si upravo ažurirao Dispečer, pokreni: npm run service:restart'); if (await openPage(`http://localhost:${PORT}/#` + key())) fail('Pregledač nije otvoren.'); },
  async key() { execFileSync('/usr/bin/pbcopy', { input: key() }); console.log('Ključ je kopiran. Nalepi ga u prozor Dispečera. Ne deli ga ni sa kim.'); },
  async 'key:new'() { const f = path.join(DATA, 'token'); fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); fs.chmodSync(f, 0o600); if (loaded()) await CMD.restart(); else console.log('Novi ključ važi od sledećeg pokretanja Dispečera.'); console.log('Stari ključ više ne važi. Kopiraj novi sa npm run key i nalepi ga u prozor.'); },
};
if (process.platform !== 'darwin') fail('Servis je za sada samo za macOS. Na Linux-u koristi npm start.');
const f = Object.hasOwn(CMD, process.argv[2] || '') && CMD[process.argv[2]]; if (!f) fail('Koristi: on, off, restart, status, open, key ili key:new.');
await f();
