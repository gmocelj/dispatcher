// What the hunt of 2026-12-31 only suspected, each with its proof.
import { server, folder, repo, git, put, until, sleep, claudeSession, BIN, HOME } from './helper.mjs'; import { browser } from './dom.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const s = await server(), made = new Set(), UI = await browser(s), { S, bus, PAGES } = UI; after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const panelAt = async (cwd, re) => { S.view = { type: 'project', id: 'x' }; S.projects = [{ id: 'x', folders: [cwd] }]; UI.openTab('changes'); await until(() => re.test(UI.pbody.textContent), 'changes'); };
const both = name => { const r = repo(name), set = t => { put(r + '/a.txt', t); git(r, 'commit', '-qam', t.trim()); }; git(r, 'switch', '-qc', 'side'); set('side\n'); git(r, 'switch', '-q', 'main'); set('main\n'); return r; };

test('a terminal that was only starting when the server stopped is found again', async () => {
  const real = execFileSync('/bin/sh', ['-c', 'command -v python3'], { encoding: 'utf8' }).trim(), slow = path.join(BIN, 'python3'); fs.writeFileSync(slow, `#!/bin/sh\nsleep 1.5\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const { id } = await s.api('open', { mode: 'shell', cwd: folder('early'), rows: 30, cols: 100 }); made.add(id); await s.kill('SIGKILL'); await s.up(); fs.rmSync(slow);
  await s.api('input', { id, d: 'echo here-$((40+2))\n' }); await until(async () => /here-42/.test(await s.screen(id)), 'the terminal answers');
});

test('“Stage all and commit” does not commit the marks of a conflict', async () => {
  const r = both('clash'); await s.api('gitAct', { cwd: r, op: 'merge', branch: 'side' }); assert.match(fs.readFileSync(r + '/a.txt', 'utf8'), /^<{7} /m); await panelAt(r, /conflict/); const t = UI.pbody.querySelector('textarea'); t.value = 'Merge'; t.oninput();
  await UI.click(UI.pbody, 'Stage all and commit'); await sleep(300); assert.doesNotMatch(git(r, 'show', 'HEAD:a.txt'), /<{7}/); await assert.rejects(s.api('gitAct', { cwd: r, op: 'stage', paths: ['a.txt'] }), /a\.txt.*conflict/);
  put(r + '/a.txt', 'both\n'); await s.api('gitAct', { cwd: r, op: 'stage', paths: ['a.txt'] }); await s.api('gitAct', { cwd: r, op: 'commit', message: 'Merge' }); assert.equal(git(r, 'show', 'HEAD:a.txt'), 'both\n');
  const m = both('marks'); await s.api('gitAct', { cwd: m, op: 'merge', branch: 'side' }); assert.ok(await s.api('gitAct', { cwd: m, op: 'stage', paths: ['a.txt'], marks: true }), 'text that only looks like it, after a question');
});

test('a file is saved whole or not at all', async () => {
  const { write, read } = await import('../lib/files.mjs'), d = folder('save'), f = put(d + '/run.sh', 'old\n'); fs.chmodSync(f, 0o750); fs.symlinkSync(f, d + '/link'); const { mtime } = await read(d, 'run.sh'), probe = await fs.promises.open(f, 'r'), P = Object.getPrototypeOf(probe), orig = P.write; await probe.close();
  P.write = async () => { throw Object.assign(new Error('ENOSPC: no space left'), { code: 'ENOSPC' }); }; try { await assert.rejects(write(d, 'run.sh', 'new\n', mtime)); } finally { P.write = orig; }
  assert.equal(fs.readFileSync(f, 'utf8'), 'old\n'); assert.deepEqual(fs.readdirSync(d).sort(), ['link', 'run.sh'], 'nothing is left behind');
  const o = await write(d, 'link', 'new\n', mtime); assert.equal(fs.readFileSync(f, 'utf8'), 'new\n'); assert.equal(fs.statSync(f).mode & 0o777, 0o750); assert.ok(fs.lstatSync(d + '/link').isSymbolicLink()); assert.equal(o.mtime, fs.statSync(f).mtimeMs); await assert.rejects(write(d, 'run.sh', 'x', mtime), /changed in the meantime/);
  fs.linkSync(f, d + '/twin'); await write(d, 'run.sh', 'again\n', o.mtime); assert.equal(fs.readFileSync(d + '/twin', 'utf8'), 'again\n', 'both names still lead to one file');
});

test('a long conversation says that only its end is shown', async () => {
  const cwd = folder('talk'), say = n => Array.from({ length: n }, (_, i) => [i % 2 ? 'assistant' : 'user', i % 2 ? [{ type: 'text', text: 'Answer ' + i }] : 'Question ' + i]), long = claudeSession(cwd, say(160)), short = claudeSession(cwd, say(4)); await bus.refresh();
  const text = async h => (await PAGES.session({ type: 'session', key: S.sessions.find(x => x.sessionId === h.id).key })).textContent; assert.match(await text(long), /newest 150 messages/); assert.doesNotMatch(await text(short), /newest/);
});

test('two windows change different settings, and both stay', async () => {
  await bus.refresh(); const page = PAGES.settings({ type: 'settings' }), pick = (label, v) => { const x = page.querySelectorAll('select').find(x => x.id === 'set-' + label); x.value = v; return x.onchange(); };
  await s.api('settings', { launch: { model: 'opus' }, review: false, off: ['agy'] }); await pick('Effort', 'high'); await until(async () => (await s.api('overview')).settings.launch.effort === 'high', 'saved');
  const o = (await s.api('overview')).settings; assert.deepEqual([o.launch.model, o.review, o.off], ['opus', false, ['agy']]); await assert.rejects(s.api('settingSet', { key: 'updates', value: true }), /Unknown/); await s.api('settings', { launch: {} });
});

test('a click on a notification opens its session, or none when that is not known', async () => {
  const { about } = await import('../lib/clicks.mjs'), T = (key, at) => ({ key, at }), none = () => false;
  assert.deepEqual(about([T('a', 0), T('b', 9e5)], 9e5 + 4000, none), { key: 'b' }, 'the banner is still on the screen'); assert.deepEqual(about([T('a', 0), T('a', 1000)], 9e5, none), { key: 'a' });
  assert.deepEqual(about([T('a', 0), T('b', 1000)], 9e5, none), { key: null, many: true }); assert.deepEqual(about([T('a', 0), T('b', 1000)], 9e5, k => k === 'a'), { key: 'a' }, 'the only one that still waits'); assert.deepEqual(about([], 5, none), { key: null });
});
