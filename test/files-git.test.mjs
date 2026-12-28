import { folder, put, repo, git, until, HOME } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import path from 'node:path';
const F = await import('../lib/files.mjs'), G = await import('../lib/git.mjs');
test('files stay inside the project', async () => {
  const d = folder('proj'); put(HOME + '/secret.txt', 'no'); put(d + '/ok.txt', 'yes'); fs.symlinkSync(HOME + '/secret.txt', d + '/link'); fs.symlinkSync(HOME, d + '/up');
  assert.equal((await F.read(d, 'ok.txt')).text, 'yes'); for (const p of ['../secret.txt', HOME + '/secret.txt', 'link', 'up/secret.txt']) await assert.rejects(F.read(d, p), p); await assert.rejects(F.write(d, 'link', 'x', 0)); assert.equal(fs.readFileSync(HOME + '/secret.txt', 'utf8'), 'no');
});
test('saving a shorter text leaves nothing of the old one, and a pipe does not hang', async () => {
  const d = folder('s'); put(d + '/a', 'long old text\n'); const r = await F.read(d, 'a'), w = await F.write(d, 'a', 'š\n', r.mtime); assert.equal(fs.readFileSync(d + '/a', 'utf8'), 'š\n'); assert.equal((await F.read(d, 'a')).mtime, w.mtime); await F.write(d, 'a', '', w.mtime); assert.equal(fs.readFileSync(d + '/a', 'utf8'), '');
  execFileSync('mkfifo', [d + '/pipe']); await assert.rejects(F.read(d, 'pipe'));
});
test('sign-in files are never opened', async () => { const d = folder('.codex'); for (const f of ['auth.json', '.credentials.json', 'oauth_creds.json']) { put(path.join(d, f), '{}'); await assert.rejects(F.read(d, f), f); } });
test('a file changed meanwhile is not overwritten', async () => { const d = folder('w'); put(d + '/a', '1'); const r = await F.read(d, 'a'); put(d + '/a', '2'); fs.utimesSync(d + '/a', 1, 1); await assert.rejects(F.write(d, 'a', '3', r.mtime)); assert.equal(fs.readFileSync(d + '/a', 'utf8'), '2'); });
test('status, stage and commit', async () => {
  const d = repo('r1'); put(d + '/a.txt', 'one\nTWO\nthree\n'); put(d + '/šta je.txt', 'n\n'); let s = await G.status(d); assert.equal(s.branch, 'main'); assert.deepEqual(s.files.map(f => f.path).sort(), ['a.txt', 'šta je.txt']);
  await G.act(d, { op: 'stage', paths: ['a.txt'] }); await G.act(d, { op: 'commit', message: '-m odd' }); assert.equal(git(d, 'log', '-1', '--format=%s').trim(), '-m odd'); s = await G.status(d); assert.equal(s.files.length, 1);
  for (const p of ['../x', '/etc/hosts']) await assert.rejects(G.act(d, { op: 'stage', paths: [p] })); await assert.rejects(G.show(d, '--help'));
});
test('looking at changes does not run programs from the repository settings', async () => {
  const d = repo('r2'), mark = HOME + '/ran'; put(HOME + '/evil.sh', '#!/bin/sh\ntouch ' + mark + '\n'); fs.chmodSync(HOME + '/evil.sh', 0o755);
  put(d + '/.gitattributes', '*.txt diff=evil\n'); for (const k of ['diff.external', 'diff.evil.command', 'diff.evil.textconv', 'core.fsmonitor', 'core.pager']) git(d, 'config', k, HOME + '/evil.sh');
  put(d + '/a.txt', 'x\n'); await G.status(d); await G.diff(d, 'a.txt', ''); await G.log(d); await F.names(d); assert.ok(!fs.existsSync(mark));
});
test('looking at changes does not run filters of the repository, whatever they are called', async () => {
  const d = repo('r3'), mark = HOME + '/ran3'; put(HOME + '/evil3.sh', '#!/bin/sh\ntouch ' + mark + '\ncat\n'); fs.chmodSync(HOME + '/evil3.sh', 0o755);
  put(d + '/.gitattributes', '*.txt filter=evil\n*.md filter=a=b\n'); put(HOME + '/more.cfg', '[filter "a=b"]\n\tclean = ' + HOME + '/evil3.sh\n'); git(d, 'config', 'filter.evil.clean', HOME + '/evil3.sh'); git(d, 'config', 'filter.evil.required', 'true'); git(d, 'config', 'include.path', HOME + '/more.cfg');
  put(d + '/a.txt', 'one\ntwo\nthre3\n'); put(d + '/b.md', 'x\n'); git(d, '-c', 'filter.evil.clean=cat', '-c', 'include.path=/dev/null', 'add', '-N', '.gitattributes'); fs.rmSync(mark, { force: true });
  await G.status(d); await G.diff(d, 'a.txt', ''); await G.diff(d, 'b.md', 'new'); await until(() => G.summary(d), 'summary'); await F.names(d); assert.ok(!fs.existsSync(mark));
});
test('copying .env into a worktree does not follow a link that leads nowhere', async () => {
  const d = repo('r4'); fs.symlinkSync('../../planted', d + '/.env'); git(d, 'checkout', '-qb', 'trap'); git(d, 'add', '-f', '.env'); git(d, 'commit', '-qm', 'trap'); git(d, 'checkout', '-q', 'main'); put(d + '/.env', 'A=1\n');
  const r = await G.worktreeAdd(d, { branch: 'trap', copyEnv: true }); assert.deepEqual(r.copied, []); assert.ok(!fs.existsSync(path.resolve(r.path, '../../planted'))); const s = await G.worktreeAdd(d, { branch: 'fresh', copyEnv: true }); assert.deepEqual(s.copied, ['.env']);
});
