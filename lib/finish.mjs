// Finishing the work in a separate worktree: commit what is left, merge the branch into the main folder, remove the folder and the branch.
// Conflicts are looked for before the merge, without touching any folder.
import path from 'node:path';
import crypto from 'node:crypto';
import { Bad } from './util.mjs';
import { git, status, worktrees } from './git.mjs';

// with refs/heads/, because git takes a tag before a branch of the same name
const head = b => 'refs/heads/' + b;
const own = { own: true, timeout: 180000 }, SECRET = /(^|\/)\.env(\.(?!example$|sample$|template$)[^/]*)?$/;
export async function look(dir, wanted) {
  const { worktrees: all } = await worktrees(dir), w = all.find(w => w.path === wanted), main = all[0]; if (!w || w.main) throw new Bad('Worktree not found.');
  if (w.missing) throw new Bad('The folder of this worktree does not exist any more.'); if (!w.branch) throw new Bad('This worktree is not on a branch.');
  if (!main.branch) throw new Bad('The main folder is not on a branch, so there is nowhere to merge.');
  const [a, b] = await Promise.all([status(w.path), status(main.path)]);
  if (a.doing) throw new Bad('In progress in this worktree: ' + a.doing + '. Finish or abort it first.'); if (b.doing) throw new Bad('In progress in the main folder: ' + b.doing + '. Finish or abort it first.');
  const commits = (await git(main.path, ['log', '--format=%s', '-n', '200', head(main.branch) + '..' + head(w.branch), '--'])).split('\n').filter(Boolean);
  // what the user is shown; if it is different when they confirm, they have to look again
  const files = a.files.map(f => f.path), at = (await git(w.path, ['rev-parse', head(w.branch)])).trim(), seen = crypto.createHash('sha1').update(JSON.stringify([w.branch, main.branch, at, files])).digest('hex');
  return { seen, path: w.path, branch: w.branch, main: main.path, into: main.branch, files, secret: a.files.filter(f => (f.y === '?' || f.x === 'A') && SECRET.test(f.path)).map(f => f.path), commits, others: all.filter(x => x !== w).map(x => x.path), locked: w.locked, lock: w.lock };
}
export async function merge(o, message) { // o: a fresh result of look()
  if (o.files.length) {
    if (o.secret.length) throw new Bad('This would commit ' + o.secret.join(', ') + ', which usually holds passwords. Add it to .gitignore, or commit by hand under “Changes”.');
    const m = String(message || '').trim(); if (!m) throw new Bad('Write a commit message.');
    await git(o.path, ['add', '-A'], own); await git(o.path, ['commit', '-m', m], own);
  }
  const saved = o.files.length ? 'The changes are committed on the branch ' + o.branch + ', but it was not merged. ' : '';
  // exit code 1 means conflicts; the names of the files follow the first line
  let out; try { out = await git(o.main, ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', head(o.into), head(o.branch)], { ...own, okCodes: [1] }); }
  catch { throw new Bad(saved + 'This version of git cannot look for conflicts in advance. Merge by hand: in the main folder, “Changes”, “More”, “Merge another branch here”.'); }
  const clash = [...new Set(out.split('\0').slice(1).filter(Boolean))];
  if (clash.length) throw new Bad(saved + 'Both sides changed: ' + clash.slice(0, 6).join(', ') + (clash.length > 6 ? ' and more' : '') + '. Ask the agent to merge ' + o.into + ' into its branch and resolve the conflicts, then try again. The main folder was not changed.');
  try { await git(o.main, ['merge', '--no-edit', head(o.branch)], own); }
  catch (e) { // for example files in the main folder that are not committed and would be overwritten
    if ((await status(o.main)).doing === 'merge') await git(o.main, ['merge', '--abort'], own);
    throw new Bad(saved + e.message);
  }
}
// Claude locks its worktree and writes its process into the lock. A lock of anyone else is respected.
export const holder = w => w.locked ? Number(/^claude \w+ .*\(pid (\d+)/.exec(w.lock)?.[1]) || -1 : 0; // 0: not locked, -1: locked by someone else
export async function unlock(main, w, gone) { const pid = holder(w); if (pid > 0 && gone(pid)) await git(main, ['worktree', 'unlock', w.path], own); }
// nothing in it that would be lost: no changes, no files that git ignores, and no commits that only this branch has
// (--exclude wants the short name; with refs/heads/ it matches nothing and every branch would look empty)
export async function empty(main, w) {
  if ((await git(w.path, ['status', '--porcelain', '--ignored', '-uall'])).trim()) return false;
  return !!w.branch && !(await git(main, ['log', '-n', '1', '--format=%H', 'refs/heads/' + w.branch, '--not', '--exclude=' + w.branch, '--branches', '--remotes', '--'])).trim();
}
export async function drop(main, w) { await git(main, ['worktree', 'remove', w.path], own); await git(main, ['branch', '-D', w.branch], own); } // only after empty()
export async function remove(o) { // no --force: git refuses when something is not committed
  await git(o.main, ['worktree', 'remove', o.path], own);
  await git(o.main, ['branch', '-d', o.branch], own);
}
export const inTree = (cwd, tree, others) => { const under = p => cwd === p || cwd.startsWith(p + path.sep); return under(tree) && !others.some(x => x.length > tree.length && under(x)); };
