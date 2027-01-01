// Entry point for launchd. A service starts with an almost empty environment, so the login shell is asked
// for the real one (PATH and the rest), then the normal server starts. Nothing from it is written to disk.
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

// started through Dispatcher.app: the input closes when that is gone, and a second server must not start next to this one
if (process.env.DISPATCHER_APP) { delete process.env.DISPATCHER_APP; process.stdin.on('end', () => process.kill(process.pid, 'SIGTERM')).on('error', () => {}).resume(); }

const MARK = '__dispatcher_env__';
function shellEnv() {
  return new Promise(ok => {
    const p = spawn(process.env.SHELL || '/bin/zsh', ['-ilc', `printf %s ${MARK}; /usr/bin/env -0; printf %s ${MARK}`], { stdio: ['ignore', 'pipe', 'ignore'], detached: true, env: { ...process.env, DISABLE_AUTO_UPDATE: 'true' } });
    const out = [], stop = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch {} ok({}); }, 10000);
    p.stdout.on('data', d => out.push(d)); p.on('error', () => { clearTimeout(stop); ok({}); });
    p.on('close', () => { clearTimeout(stop); const part = Buffer.concat(out).toString().split(MARK)[1] || ''; ok(Object.fromEntries(part.split('\0').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))); });
  });
}
const keep = ['PORT', 'DISPATCHER_DATA', 'DISPATCHER_SERVICE'], own = Object.fromEntries(keep.map(k => [k, process.env[k]]).filter(x => x[1]));
const env = await shellEnv(); for (const k of ['PWD', 'OLDPWD', 'SHLVL', '_', 'DISABLE_AUTO_UPDATE', ...keep]) delete env[k];
Object.assign(process.env, env, own);
const have = (process.env.PATH || '').split(':');
process.env.PATH = [...have, ...[path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].filter(p => !have.includes(p))].filter(Boolean).join(':');
if (!env.PATH) console.error('Shell environment is not available, using the default PATH.');
await import('../server.mjs');
