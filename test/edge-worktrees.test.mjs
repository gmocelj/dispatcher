// Finish and Remove: nothing that is in use, or that the user has not seen, is touched.
import { server, repo, git, put, sleep, claudeSession, HOME } from './helper.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
const s = await server(), made = []; after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const tree = (r, name) => { const d = path.join(HOME, path.basename(r) + '-' + name); git(r, 'worktree', 'add', '-q', '-b', name, d); return d; }, look = (cwd, p) => s.api('finishLook', { cwd, path: p }), done = async (cwd, p, b) => s.api('finish', { cwd, path: p, seen: (await look(cwd, p)).seen, remove: true, ...b });

test('Finish does not commit a file that was not in the list the user saw', async () => {
  const r = repo('count'), w = tree(r, 'side'); put(w + '/wanted.txt', 'x\n'); const l = await look(r, w); assert.deepEqual(l.files, ['wanted.txt']);
  fs.rmSync(w + '/wanted.txt'); put(w + '/debug-dump.txt', 'x\n'); await assert.rejects(done(r, w, { seen: l.seen, message: 'Add wanted' }), /changed in the meantime/); assert.ok(!fs.existsSync(r + '/debug-dump.txt'));
});

test('Finish does not remove the folder of a session in another terminal while the state is unknown', async () => {
  const r = repo('busy'), w = tree(r, 'side'), h = claudeSession(w, [['user', 'Hello'], ['assistant', [{ type: 'text', text: 'ok' }]]]); put(HOME + '/agents.json', JSON.stringify([{ sessionId: h.id, pid: process.pid, status: 'busy', cwd: w, kind: 'interactive', startedAt: Date.now() }]));
  await sleep(1600); await assert.rejects(done(r, w), /still working/); put(HOME + '/agents.json', 'not JSON'); await sleep(1600); await done(r, w).catch(() => {}); fs.rmSync(HOME + '/agents.json'); assert.ok(fs.existsSync(w), 'the folder was deleted under a working session');
});

test('Finish merges the branch, not a tag with the same name', async () => {
  const r = repo('tagged'); git(r, 'tag', 'v2'); const w = tree(r, 'v2'); put(w + '/new.txt', 'x\n'); const o = await done(r, w, { message: 'Add new' }); assert.ok(fs.existsSync(r + '/new.txt'), 'nothing was merged, but it says: ' + o.text);
});

test('Finish sees a terminal that was opened through a link', async () => {
  const r = repo('linked'), w = tree(r, 'side'); fs.symlinkSync(w, HOME + '/short'); const t = await s.api('open', { mode: 'shell', cwd: HOME + '/short', rows: 30, cols: 100 }); made.push(t.id);
  assert.match((await look(r, w)).block, /still running/);
});

test('Finish does not merge a commit made after the user looked', async () => {
  const r = repo('later'), w = tree(r, 'side'); put(w + '/one.txt', 'x\n'); git(w, 'add', '.'); git(w, 'commit', '-qm', 'one'); const { seen } = await look(r, w); put(w + '/two.txt', 'x\n'); git(w, 'add', '.'); git(w, 'commit', '-qm', 'two');
  await assert.rejects(done(r, w, { seen }), /changed in the meantime/); assert.ok(!fs.existsSync(r + '/one.txt')); assert.equal((await done(r, w)).removed, true); assert.ok(fs.existsSync(r + '/two.txt'));
});

test('Remove does not delete the folder of a session in another terminal while the state is unknown', async () => {
  const r = repo('wiped'), w = tree(r, 'side'), h = claudeSession(w, [['user', 'Hello'], ['assistant', [{ type: 'text', text: 'ok' }]]]), remove = () => s.api('worktreeRemove', { cwd: r, path: w, force: true }); put(w + '/unsaved.txt', 'x\n');
  put(HOME + '/agents.json', JSON.stringify([{ sessionId: h.id, pid: process.pid, status: 'busy', cwd: w, kind: 'interactive', startedAt: Date.now() }])); await sleep(1600); await assert.rejects(remove(), /open in this worktree/);
  put(HOME + '/agents.json', 'not JSON'); await sleep(1600); await assert.rejects(remove(), /open in this worktree/); assert.ok(fs.existsSync(w + '/unsaved.txt'));
  await s.kill('SIGTERM'); await s.up(); await assert.rejects(remove(), /does not say which sessions are open/, 'after a restart there is no earlier list'); await assert.rejects(done(r, w, { message: 'x' }), /does not say/); assert.ok(fs.existsSync(w + '/unsaved.txt'));
  fs.rmSync(HOME + '/agents.json'); await sleep(1600); await remove(); assert.ok(!fs.existsSync(w));
});
