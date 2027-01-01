import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';

export class Bad extends Error {} // an error the user may see
export const HOME = os.homedir();
export function needDir(p) {
  if (typeof p !== 'string' || !p.trim()) throw new Bad('The folder is missing.');
  const d = path.normalize(p.trim().replace(/^~(?=\/|$)/, HOME)).replace(/(.)\/+$/, '$1');
  if (!path.isAbsolute(d) || !fs.statSync(d, { throwIfNoEntry: false })?.isDirectory()) throw new Bad('The folder does not exist: ' + p);
  return fs.realpathSync(d); // agents and git report the real path, so a folder reached through a link must be the same one
}
export const text = (v, max, what) => { const s = typeof v === 'string' ? v.trim().slice(0, max) : ''; if (!s) throw new Bad(what); return s; };
export const run = (cmd, args, opt = {}) => new Promise((ok, no) => execFile(cmd, args, { maxBuffer: 32e6, timeout: 30000, ...opt }, (err, out, stderr) => {
  if (err && !(opt.okCodes || []).includes(err.code)) { err.stderr = String(stderr); no(err); } else ok(out);
}));
// the address carries the key, so it goes through stdin: arguments of a process are visible to other users
export const openPage = url => { const p = spawn('/usr/bin/osascript', ['-'], { stdio: ['pipe', 'ignore', 'ignore'] }); p.on('error', () => {}); p.stdin.on('error', () => {}); p.stdin.end('open location "' + url + '"'); return new Promise(ok => { p.on('close', ok); p.on('error', () => ok(1)); }); };
export const gone = pid => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
export const inside = (p, root) => p === root || p.startsWith(root.endsWith('/') ? root : root + '/');
