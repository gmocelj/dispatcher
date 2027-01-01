// Reading and editing files, always inside the chosen folder.
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Bad, needDir, run, inside } from './util.mjs';

const IMG = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon' };
async function resolve(root, rel) {
  const base = await fs.realpath(needDir(root)), p = path.resolve(base, String(rel || '.'));
  const real = await fs.realpath(p).catch(() => { throw new Bad('The file does not exist: ' + rel); });
  if (!inside(real, base)) throw new Bad('The path is outside the project folder.'); // symbolic links too
  if (/^(\.credentials|auth|oauth_creds)\.json$/.test(path.basename(real))) throw new Bad('This file holds a sign-in, so Dispatcher does not open it.');
  return real;
}
export async function list(root, rel) {
  const dir = await resolve(root, rel), out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) if (e.name !== '.git' && e.name !== '.DS_Store') out.push({ name: e.name, dir: e.isDirectory() });
  return out.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name)).slice(0, 3000);
}
export async function names(root) { // for quick search by name
  const dir = needDir(root);
  const o = await run('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-C', dir, 'ls-files', '-co', '--exclude-standard', '-z']).catch(() => '');
  return [...new Set(o.split('\0').filter(Boolean))].slice(0, 30000);
}
// one open file for the check and for the contents, so it cannot be swapped in between; NONBLOCK: a pipe must not hang us
async function opened(p, flags, fn) { const f = await fs.open(p, flags | constants.O_NONBLOCK | constants.O_NOFOLLOW); try { return await fn(f, await f.stat()); } finally { await f.close(); } }
export async function read(root, rel) { const p = await resolve(root, rel); return opened(p, constants.O_RDONLY, (f, st) => contents(p, f, st)); }
async function contents(p, f, st) {
  const ext = path.extname(p).slice(1).toLowerCase(), base = { abs: p, size: st.size, mtime: st.mtimeMs };
  if (!st.isFile()) throw new Bad('This is not a file.');
  if (IMG[ext]) return st.size > 8e6 ? { ...base, kind: 'big' } : { ...base, kind: 'image', data: `data:${IMG[ext]};base64,` + (await f.readFile()).toString('base64') };
  if (ext === 'pdf') return st.size > 25e6 ? { ...base, kind: 'big' } : { ...base, kind: 'pdf', data: (await f.readFile()).toString('base64') };
  if (st.size > 2e6) return { ...base, kind: 'big' };
  const b = await f.readFile();
  try { if (b.includes(0)) throw 0; return { ...base, kind: ext === 'md' || ext === 'markdown' ? 'markdown' : ext === 'html' || ext === 'htm' ? 'html' : 'text', text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b) }; } catch { return { ...base, kind: 'binary' }; }
}
const CHANGED = 'The file has changed in the meantime, probably Claude edited it. Open it again.';
export async function write(root, rel, text, mtime) {
  if (typeof text !== 'string') throw new Bad('The contents are missing.');
  const p = await resolve(root, rel); return opened(p, constants.O_RDWR, async (f, st) => {
    if (!st.isFile()) throw new Bad('This is not a file.');
    if (st.mtimeMs !== mtime) throw new Bad(CHANGED);
    const b = Buffer.from(text), fill = async f => { await f.truncate(0); let at = 0; while (at < b.length) at += (await f.write(b, at, b.length - at, at)).bytesWritten; return f.stat(); };
    // a copy gets the new text and takes the place of the file, so a full disk or a crash cannot leave half of it
    const tmp = path.join(path.dirname(p), '.' + path.basename(p).slice(0, 200) + '.tmp-' + crypto.randomBytes(4).toString('hex')), alone = st.nlink === 1 && st.uid === process.getuid();
    if (!alone || !await fs.copyFile(p, tmp, constants.COPYFILE_EXCL).then(() => true, () => false)) { await fs.rm(tmp, { force: true }).catch(() => {}); return { mtime: (await fill(f)).mtimeMs }; } // another name or owner would be lost, or the folder takes no new files
    try {
      const now = await opened(tmp, constants.O_RDWR, async t => { const s = await fill(t); await t.sync(); return s; });
      if ((await fs.lstat(p)).mtimeMs !== mtime) throw new Bad(CHANGED);
      await fs.rename(tmp, p); return { mtime: now.mtimeMs };
    } catch (e) { await fs.rm(tmp, { force: true }); throw e.code === 'ENOSPC' ? new Bad('The disk is full, so the file was not saved. It is as it was.') : e; }
  });
}
