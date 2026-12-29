// Is there a newer version? Asked at most once a day, and only after the user has agreed. It is the one thing that Dispatcher itself
// asks of another computer: git downloads the public branch main from GitHub into a ref of its own, so branches and files stay as they are.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA } from './store.mjs';
import { git } from './git.mjs';

export const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SOURCE = process.env.DISPATCHER_UPDATES || 'https://github.com/gmocelj/dispatcher.git', REF = 'refs/dispatcher/latest', FILE = path.join(DATA, 'update.json');
export const VERSION = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8')).version;
// not in tests and the demo, and not for a copy without git, which npm run update could not update
export const can = fs.existsSync(path.join(DIR, '.git')) && (!!process.env.DISPATCHER_UPDATES || !!process.env.DISPATCHER_SERVICE || !process.env.NO_OPEN);

const parts = v => /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(v)?.slice(1).map(Number);
export function newer(a, b) { const x = parts(a), y = parts(b); if (!x || !y) return false; const i = x.findIndex((n, i) => n !== y[i]); return i >= 0 && x[i] > y[i]; }
// the parts of the changelog about versions after this one; every version is a heading “## 1.2.3”
export const newsSince = (text, version) => text.split(/^(?=## )/m).filter(s => newer(/^## (\S+)/.exec(s)?.[1] || '', version)).join('').trim().slice(0, 20000);

let state = { at: 0, tried: 0, latest: '', news: '', error: '' }, busy = null;
try { state = { ...state, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
export const found = () => newer(state.latest, VERSION) ? { version: state.latest, news: newsSince(state.news, VERSION) } : null; // after an update the old answer no longer counts
export const last = () => ({ at: state.at, error: state.error });
export function check() {
  return busy ||= (async () => {
    state.tried = Date.now();
    try {
      await git(DIR, ['-c', 'credential.helper=', 'fetch', '-q', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', SOURCE, '+refs/heads/main:' + REF], { timeout: 60000 });
      const show = f => git(DIR, ['show', REF + ':' + f]), latest = JSON.parse(await show('package.json')).version; if (!parts(latest)) throw new Error('unknown version');
      Object.assign(state, { at: Date.now(), latest, news: await show('CHANGELOG.md').catch(() => ''), error: '' });
    } catch (e) { state.error = 'GitHub was not reachable.'; console.error('update check:', e.message); }
    fs.writeFileSync(FILE, JSON.stringify(state), { mode: 0o600 });
  })().finally(() => { busy = null; });
}
export const due = (now = Date.now()) => now - state.at > 864e5 && now - state.tried > 4 * 3600e3;
