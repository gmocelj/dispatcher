// Pregled i izmena fajlova, uvek unutar izabranog foldera.
import fs from 'node:fs/promises';
import path from 'node:path';
import { Bad, needDir, run, inside } from './util.mjs';

const IMG = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon' };
async function resolve(root, rel) {
  const base = await fs.realpath(needDir(root)), p = path.resolve(base, String(rel || '.'));
  const real = await fs.realpath(p).catch(() => { throw new Bad('Fajl ne postoji: ' + rel); });
  if (!inside(real, base)) throw new Bad('Putanja je van foldera projekta.'); // i simbolicki linkovi
  if (/^(\.credentials|auth|oauth_creds)\.json$/.test(path.basename(real))) throw new Bad('Ovaj fajl čuva prijavu, pa ga Dispečer ne otvara.');
  return real;
}
export async function list(root, rel) {
  const dir = await resolve(root, rel), out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) if (e.name !== '.git' && e.name !== '.DS_Store') out.push({ name: e.name, dir: e.isDirectory() });
  return out.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name)).slice(0, 3000);
}
export async function names(root) { // za brzu pretragu po imenu
  const dir = needDir(root);
  const o = await run('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-C', dir, 'ls-files', '-co', '--exclude-standard', '-z']).catch(() => '');
  return [...new Set(o.split('\0').filter(Boolean))].slice(0, 30000);
}
export async function read(root, rel) {
  const p = await resolve(root, rel), st = await fs.stat(p), ext = path.extname(p).slice(1).toLowerCase(), base = { abs: p, size: st.size, mtime: st.mtimeMs };
  if (!st.isFile()) throw new Bad('Ovo nije fajl.');
  if (IMG[ext]) return st.size > 8e6 ? { ...base, kind: 'big' } : { ...base, kind: 'image', data: `data:${IMG[ext]};base64,` + (await fs.readFile(p)).toString('base64') };
  if (ext === 'pdf') return st.size > 25e6 ? { ...base, kind: 'big' } : { ...base, kind: 'pdf', data: (await fs.readFile(p)).toString('base64') };
  if (st.size > 2e6) return { ...base, kind: 'big' };
  const b = await fs.readFile(p);
  try { if (b.includes(0)) throw 0; return { ...base, kind: ext === 'md' || ext === 'markdown' ? 'markdown' : ext === 'html' || ext === 'htm' ? 'html' : 'text', text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b) }; } catch { return { ...base, kind: 'binary' }; }
}
export async function write(root, rel, text, mtime) {
  const p = await resolve(root, rel), st = await fs.stat(p);
  if (typeof text !== 'string') throw new Bad('Nedostaje sadržaj.');
  if (st.mtimeMs !== mtime) throw new Bad('Fajl je u međuvremenu promenjen, verovatno ga je izmenio Claude. Otvori ga ponovo.');
  await fs.writeFile(p, text); return { mtime: (await fs.stat(p)).mtimeMs };
}
