// Finishing the work in a separate worktree.
import { server, repo, git, put, until, sleep, HOME } from './helper.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
const s = await server(), made = []; after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const tree = (r, name) => { const d = path.join(HOME, path.basename(r) + '-' + name); git(r, 'worktree', 'add', '-q', '-b', name, d); return d; }, names = r => git(r, 'worktree', 'list').trim().split('\n').length;
const look = (cwd, p) => s.api('finishLook', { cwd, path: p }), done = (cwd, p, b) => s.api('finish', { cwd, path: p, files: 0, remove: true, ...b });

test('commit, merge, close the session, remove the folder and the branch', async () => {
  const r = repo('one'), o = await s.api('open', { mode: 'new', tool: 'codex', cwd: r, worktree: true, prompt: 'Add b', rows: 30, cols: 100 }); made.push(o.id); put(o.cwd + '/b.txt', 'b\n'); put(o.cwd + '/a.txt', 'one\ntwo\nTHREE\n'); put(r + '/mine.txt', 'not committed\n');
  await until(async () => (await s.screen(o.id)).includes('ARGS'), 'the agent has started'); // its output counts as work for a moment
  await until(async () => (await s.api('overview')).sessions.find(x => x.term === o.id)?.git?.tree, 'the session is known to be in a worktree'); await until(async () => !(await look(r, o.cwd)).block, 'idle');
  const l = await look(o.cwd, o.cwd); assert.deepEqual([l.into, l.files.sort(), l.commits, l.sessions, l.block], ['main', ['a.txt', 'b.txt'], [], ['Add b'], '']);
  await assert.rejects(done(r, o.cwd, { files: 2 }), /commit message/); await assert.rejects(done(r, o.cwd, { files: 1, message: 'x' }), /changed in the meantime/); assert.equal(names(r), 2);
  const f = await done(r, o.cwd, { files: 2, message: 'Add b' }); assert.equal(f.removed, true, f.text); assert.equal(fs.readFileSync(r + '/a.txt', 'utf8'), 'one\ntwo\nTHREE\n'); assert.ok(fs.existsSync(r + '/b.txt') && fs.existsSync(r + '/mine.txt'));
  assert.ok(!fs.existsSync(o.cwd)); assert.equal(names(r), 1); assert.equal(git(r, 'branch', '--format=%(refname:short)').trim(), 'main'); assert.ok(!(await s.api('overview')).sessions.some(x => x.term === o.id));
});
test('conflicts: nothing is merged and the main folder is not touched', async () => {
  const r = repo('two'), w = tree(r, 'side'); put(w + '/a.txt', 'side\n'); put(r + '/a.txt', 'main\n'); git(r, 'commit', '-qam', 'main side'); put(r + '/a.txt', 'main, more\n'); const head = git(r, 'rev-parse', 'HEAD');
  await assert.rejects(done(r, w, { files: 1, message: 'side' }), /committed on the branch side, but it was not merged.*a\.txt/); assert.equal(git(r, 'rev-parse', 'HEAD'), head); assert.equal(fs.readFileSync(r + '/a.txt', 'utf8'), 'main, more\n'); assert.equal(git(w, 'log', '-1', '--format=%s').trim(), 'side'); assert.equal(git(w, 'status', '--porcelain'), '');
  assert.ok(!fs.existsSync(r + '/.git/MERGE_HEAD')); assert.ok(fs.existsSync(w));
});
test('changes in the main folder that are not committed are not overwritten', async () => {
  const r = repo('three'), w = tree(r, 'side'); put(w + '/a.txt', 'side\n'); git(w, 'commit', '-qam', 'side'); put(r + '/a.txt', 'mine\n');
  await assert.rejects(done(r, w), /overwritten/); assert.equal(fs.readFileSync(r + '/a.txt', 'utf8'), 'mine\n'); assert.ok(fs.existsSync(w));
});
test('passwords are not committed by accident', async () => {
  const r = repo('four'), w = tree(r, 'side'); put(w + '/.env.local', 'KEY=1\n'); await assert.rejects(done(r, w, { files: 1, message: 'x' }), /\.env\.local/); assert.equal(git(w, 'log', '--oneline').trim().split('\n').length, 1);
  fs.rmSync(w + '/.env.local'); put(w + '/.env.example', 'KEY=\n'); assert.equal((await done(r, w, { files: 1, message: 'x' })).removed, true);
});
test('a folder in use stays, and it can be merged without removing it', async () => {
  const r = repo('five'), w = tree(r, 'side'), t = await s.api('open', { mode: 'shell', cwd: w, rows: 30, cols: 100 }); made.push(t.id); put(w + '/c.txt', 'c\n'); git(w, 'add', '.'); git(w, 'commit', '-qm', 'c');
  assert.match((await look(r, w)).block, /still running/); await assert.rejects(done(r, w), /still running/); assert.ok(!fs.existsSync(r + '/c.txt'));
  assert.match((await done(r, w, { remove: false })).text, /Merged/); assert.ok(fs.existsSync(r + '/c.txt') && fs.existsSync(w)); await assert.rejects(look(r, r), /not found/);
});
test('empty means that nothing would be lost', async () => {
  const { empty } = await import('../lib/finish.mjs'), r = repo('six'), w = tree(r, 'topic/side'), is = () => empty(r, { path: w, branch: 'topic/side' }); assert.equal(await is(), true);
  put(w + '/n.txt', 'n\n'); assert.equal(await is(), false, 'a new file'); git(w, 'add', '.'); assert.equal(await is(), false, 'staged'); git(w, 'commit', '-qm', 'n'); assert.equal(await is(), false, 'a commit only here');
  git(r, 'branch', 'copy', 'topic/side'); assert.equal(await is(), true, 'another branch has it too'); put(r + '/.git/info/exclude', 'out/\n'); put(w + '/out/x', 'x\n'); assert.equal(await is(), false, 'an ignored file');
});
