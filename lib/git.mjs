// Git through the command line. Does not run external diff tools from the settings of the repository.
import fs from 'node:fs';
import path from 'node:path';
import { Bad, run, needDir } from './util.mjs';

const ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', LC_ALL: 'C' };
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-c', 'log.showSignature=false', '-c', 'safe.bareRepository=explicit'];
// A folder from someone else may bring its own .git/config, and git runs the filter programs named there even for a plain
// status. Only looking must not run them, so filters set in the repository itself are switched off; global ones (Git LFS) stay.
export async function quiet(dir) {
  const z = (await run('git', [...SAFE, '-C', dir, 'config', '--includes', '--show-scope', '--name-only', '-z', '--get-regexp', '^filter\\.'], { env: ENV }).catch(() => '')).split('\0'), names = new Set(), set = [];
  for (let i = 0; i + 1 < z.length; i += 2) if (/^(local|worktree)$/.test(z[i])) names.add(z[i + 1].slice(7, z[i + 1].lastIndexOf('.')));
  for (const n of names) for (const [k, v] of [['clean', ''], ['smudge', ''], ['process', ''], ['required', 'false']]) set.push(['filter.' + n + '.' + k, v]);
  return { ...ENV, GIT_CONFIG_COUNT: String(set.length), ...Object.fromEntries(set.flatMap(([k, v], i) => [['GIT_CONFIG_KEY_' + i, k], ['GIT_CONFIG_VALUE_' + i, v]])) };
}
export const statusText = async dir => run('git', [...SAFE, '-C', dir, 'status', '--short', '--branch', '--ignore-submodules=dirty'], { env: await quiet(dir), timeout: 8000 });
// own: an action the user asked for (commit, switch, merge), which works with the repository as it is set up
export async function git(dir, args, { own = false, ...opt } = {}) {
  try { return await run('git', [...SAFE, '-C', dir, ...args], { env: own || !/^(status|diff|show|log|stash)$/.test(args[0]) ? ENV : await quiet(dir), ...opt }); }
  catch (e) {
    if (/not a git repository/i.test(e.stderr)) throw new Bad('This folder is not a git repository.');
    throw new Bad('Git: ' + ((e.stderr || e.message).trim().split('\n').slice(0, 6).join('\n') || 'the command failed'));
  }
}
const rel = p => { if (typeof p !== 'string' || !p || path.isAbsolute(p) || p.split('/').includes('..')) throw new Bad('Invalid path.'); return ':(top,literal)' + p; };
const ref = r => { if (typeof r !== 'string' || !/^[\w][\w./@+-]*$/.test(r) || r.includes('..')) throw new Bad('Invalid branch name.'); return r; };
const commit = h => { if (typeof h !== 'string' || !/^[0-9a-f]{7,64}$/.test(h)) throw new Bad('Invalid commit.'); return h; };
const NOEXT = ['--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=dirty'];
export const top = async dir => (await git(needDir(dir), ['rev-parse', '--show-toplevel'])).trim();

export async function status(dir) {
  const root = await top(dir), z = (await git(root, ['status', '--porcelain=v2', '--branch', '-uall', '--ignore-submodules=dirty', '-z'])).split('\0');
  const o = { root, branch: '', upstream: '', ahead: 0, behind: 0, files: [], add: 0, del: 0 };
  for (let i = 0; i < z.length; i++) {
    const l = z[i]; let m;
    if ((m = /^# branch\.head (.+)/.exec(l))) o.branch = m[1] === '(detached)' ? '' : m[1];
    else if ((m = /^# branch\.upstream (.+)/.exec(l))) o.upstream = m[1];
    else if ((m = /^# branch\.ab \+(\d+) -(\d+)/.exec(l))) { o.ahead = +m[1]; o.behind = +m[2]; }
    else if (l[0] === '1') o.files.push({ path: l.split(' ').slice(8).join(' '), x: l[2], y: l[3] });
    else if (l[0] === '2') { o.files.push({ path: l.split(' ').slice(9).join(' '), x: l[2], y: l[3], from: z[++i] }); }
    else if (l[0] === 'u') o.files.push({ path: l.split(' ').slice(10).join(' '), x: 'U', y: 'U' });
    else if (l[0] === '?') o.files.push({ path: l.slice(2), x: '.', y: '?' });
  }
  const gd = path.resolve(root, (await git(root, ['rev-parse', '--git-dir'])).trim()), has = f => fs.existsSync(path.join(gd, f));
  o.tree = path.basename(path.dirname(gd)) === 'worktrees'; // a separate worktree, not the main folder
  o.doing = has('rebase-merge') || has('rebase-apply') ? 'rebase' : has('MERGE_HEAD') ? 'merge' : has('CHERRY_PICK_HEAD') ? 'cherry-pick' : has('REVERT_HEAD') ? 'revert' : '';
  o.stashes = (await git(root, ['stash', 'list', '--format=%H%x1f%gs%x1f%ct'])).split('\n').filter(Boolean).map(l => { const [hash, name, at] = l.split('\x1f'); return { hash, name, at: at * 1000 }; });
  const by = new Map(o.files.map(f => [f.path, f]));
  const base = await git(root, ['rev-parse', '--verify', '-q', 'HEAD']).then(() => 'HEAD', () => null);
  if (base) for (const l of (await git(root, ['diff', ...NOEXT, '--numstat', '--no-renames', '-z', base])).split('\0')) {
    const [a, d, p] = l.split('\t'); if (!p) continue;
    const f = by.get(p); if (f) { f.add = +a || 0; f.del = +d || 0; } o.add += +a || 0; o.del += +d || 0;
  }
  // a file that is staged only in part has its own numbers on each side
  if (base && o.files.some(f => f.x !== '.' && f.x !== 'U' && f.y !== '.')) for (const [k, side] of [['staged', ['--cached']], ['work', []]])
    for (const l of (await git(root, ['diff', ...NOEXT, ...side, '--numstat', '--no-renames', '-z'])).split('\0')) { const [a, d, p] = l.split('\t'), f = p && by.get(p); if (f) f[k] = { add: +a || 0, del: +d || 0 }; }
  return o;
}
const MAX = 1_500_000, cut = s => s.length > MAX ? s.slice(0, MAX) + '\n[shortened]' : s;
export async function diff(dir, p, side) {
  const root = await top(dir); rel(p);
  if (side === 'new') return cut(await git(root, ['diff', ...NOEXT, '--no-index', '--', '/dev/null', p], { okCodes: [1] }));
  return cut(await git(root, ['diff', ...NOEXT, '-M', ...(side === 'staged' ? ['--cached'] : []), '--', rel(p)]));
}
const look = git;
export async function act(dir, b) {
  const git = (d, args, opt) => look(d, args, { own: true, ...opt }), root = await top(dir);
  const has = () => git(root, ['rev-parse', '--verify', '-q', 'HEAD']).then(() => true, () => false);
  const paths = () => { if (!Array.isArray(b.paths) || !b.paths.length) throw new Bad('No files are selected.'); return b.paths.map(rel); };
  // a conflict is a normal outcome here: the panel shows the files and offers to continue or abort
  const step = args => git(root, args, { timeout: 180000 }).catch(async e => { if (!(await status(root)).files.some(f => f.x === 'U')) throw e; });
  switch (b.op) {
    case 'stage':
      // for git a staged file is a resolved one; marks: the user was asked about this file and knows
      if (!b.marks) for (const f of new Set((await git(root, ['ls-files', '-u', '-z', '--', ...paths()])).split('\0').filter(Boolean).map(l => l.slice(l.indexOf('\t') + 1)))) if (/^<{7}( |\r?$)[^]*^>{7}( |\r?$)/m.test(await fs.promises.readFile(path.join(root, f), 'utf8').catch(() => ''))) throw new Bad(f + ' still has the marks of a conflict (<<<<<<< and >>>>>>>). Resolve it first, then stage it.');
      await git(root, ['add', '-A', '--', ...paths()]); break;
    case 'unstage': await has() ? await git(root, ['restore', '--staged', '--', ...paths()]) : await git(root, ['rm', '--cached', '-q', '-r', '--', ...paths()]); break;
    case 'discard': await git(root, ['restore', '--', ...paths()]); break; // only tracked files, new ones are never deleted
    case 'commit': { const m = String(b.message || '').trim(); if (!m) throw new Bad('Write a commit message.'); await git(root, ['commit', '-m', m], { timeout: 180000 }); break; }
    case 'amend': { const m = String(b.message || '').trim(); await git(root, ['commit', '--amend', ...(m ? ['-m', m] : ['--no-edit'])], { timeout: 180000 }); break; }
    case 'merge': await step(['merge', '--no-edit', ref(b.branch)]); break;
    case 'rebase': await step(['rebase', ref(b.branch)]); break;
    case 'cherry-pick': case 'revert': await step([b.op, ...(b.op === 'revert' ? ['--no-edit'] : []), commit(b.hash)]); break;
    case 'continue': case 'abort': { const { doing } = await status(root); if (!doing) throw new Bad('Nothing is in progress.'); await step([doing, '--' + b.op]); break; }
    case 'branchAt': await git(root, ['branch', ref(b.branch), commit(b.hash)]); break;
    case 'branchDelete': await git(root, ['branch', '-d', ref(b.branch)]); break; // refuses unmerged branches
    case 'stash': await git(root, ['stash', 'push', '-u', ...(String(b.message || '').trim() ? ['-m', String(b.message).trim()] : [])]); break;
    // stash entries are addressed by hash: their numbers shift when another session adds one
    case 'stashPop': case 'stashDrop': { const n = (await status(root)).stashes.findIndex(s => s.hash === b.hash); if (n < 0) throw new Bad('The stashed changes no longer exist.'); await step(['stash', b.op === 'stashPop' ? 'pop' : 'drop', 'stash@{' + n + '}']); break; }
    case 'switch': await git(root, b.create ? ['switch', '-c', ref(b.branch)] : ['switch', ref(b.branch)]); break;
    default: throw new Bad('Unknown action.');
  }
  return status(root);
}
export async function log(dir, limit = 300) {
  const root = await top(dir);
  if (!await git(root, ['rev-parse', '--verify', '-q', 'HEAD']).then(() => true, () => false)) return { commits: [], branches: [] };
  const out = await git(root, ['log', '--branches', '--remotes', '--tags', 'HEAD', '--topo-order', '-n', String(Math.min(2000, +limit || 300)), '--format=%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1e']);
  const commits = out.split('\x1e').map(s => s.replace(/^\n/, '')).filter(Boolean).map(s => { const [hash, parents, author, at, refs, subject] = s.split('\x1f'); return { hash, parents: parents.split(' ').filter(Boolean), author, at: at * 1000, refs: refs.split(', ').filter(Boolean), subject }; });
  const branches = (await git(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)%09%(HEAD)', 'refs/heads'])).split('\n').filter(Boolean).map(l => { const [name, h] = l.split('\t'); return { name, current: h === '*' }; });
  return { commits, branches };
}
// commits made between two moments on any local branch, and how many files are not committed now
export async function between(dir, from, to) {
  const root = await top(dir), common = path.resolve(root, (await git(root, ['rev-parse', '--git-common-dir'])).trim()), me = (await git(root, ['config', 'user.email']).catch(() => '')).trim();
  // no --since: it stops at the first older commit, even when newer ones come after it
  const out = await git(root, ['log', '--branches', 'HEAD', '-n', '3000', '--format=%H%x1f%ct%x1f%an%x1f%ae%x1f%s']).catch(() => ''); // a new repository has no commits yet
  const commits = out.split('\n').filter(Boolean).map(l => { const [hash, at, author, mail, subject] = l.split('\x1f'); return { hash, at: at * 1000, author: mail === me ? '' : author, subject }; }).filter(c => c.at >= from && c.at < to);
  const changes = await status(root).then(s => s.files.length, () => null);
  return { root, common, commits, changes };
}
export async function show(dir, hash) { if (!/^[0-9a-f]{7,64}$/.test(hash)) throw new Bad('Invalid commit.'); return cut(await git(needDir(dir), ['show', ...NOEXT, '-M', '--format=%H%n%an, %ad%n%n%B', '--date=iso', hash])); }

export async function worktrees(dir) {
  const root = await top(dir), out = [];
  for (const block of (await git(root, ['worktree', 'list', '--porcelain'])).split('\n\n')) {
    const w = {}; for (const l of block.split('\n')) { const i = l.indexOf(' '); w[i < 0 ? l : l.slice(0, i)] = i < 0 ? true : l.slice(i + 1); }
    if (!w.worktree) continue;
    const missing = !fs.existsSync(w.worktree);
    const s = missing || w.bare ? null : await status(w.worktree).catch(() => null);
    out.push({ path: w.worktree, main: !out.length, branch: (w.branch || '').replace('refs/heads/', ''), locked: !!w.locked, lock: typeof w.locked === 'string' ? w.locked : '', missing, changes: s?.files.length || 0, ahead: s?.ahead || 0, behind: s?.behind || 0 });
  }
  return { root, worktrees: out, suggest: path.join(path.dirname(out[0].path), path.basename(out[0].path) + '.worktrees') };
}
export async function worktreeAdd(dir, b) {
  const { root, suggest } = await worktrees(dir), branch = ref(b.branch), p = path.join(suggest, branch.replace(/[/@+]/g, '-'));
  if (fs.existsSync(p)) throw new Bad('The folder already exists: ' + p);
  const exists = await git(root, ['show-ref', '--verify', '--quiet', 'refs/heads/' + branch]).then(() => true, () => false);
  await git(root, exists ? ['worktree', 'add', p, branch] : ['worktree', 'add', '-b', branch, p], { timeout: 180000 });
  const copied = [];
  if (b.copyEnv) for (const f of fs.readdirSync(root)) if (/^\.env(\.|$)/.test(f) && fs.lstatSync(path.join(root, f)).isFile()) try { fs.copyFileSync(path.join(root, f), path.join(p, f), fs.constants.COPYFILE_EXCL); copied.push(f); } catch (e) { if (e.code !== 'EEXIST') throw e; } // EXCL also refuses a link that leads nowhere
  return { path: p, copied };
}
export async function worktreeRemove(dir, b) {
  const { root, worktrees: all } = await worktrees(dir), w = all.find(w => w.path === b.path && !w.main);
  if (!w) throw new Bad('Worktree not found.');
  if (w.missing) await git(root, ['worktree', 'prune']);
  else await git(root, ['worktree', 'remove', ...(b.force ? ['--force'] : []), w.path]);
  return {};
}
// short totals for the strips of active sessions, refreshed in the background
const brief = new Map();
export function summary(dir) {
  const c = brief.get(dir) || { at: 0, v: null }; brief.set(dir, c);
  if (!c.busy && Date.now() - c.at > 8000) { c.busy = true; status(dir).then(s => { c.v = { files: s.files.length, add: s.add, del: s.del, branch: s.branch, root: s.root, tree: s.tree }; }, () => { c.v = null; }).finally(() => { c.busy = false; c.at = Date.now(); }); }
  return c.v;
}
