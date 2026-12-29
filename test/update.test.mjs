// The check for a new version, with a local repository instead of GitHub.
import { ROOT, HOME, folder, put, git } from './helper.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const src = folder('hub'), copy = path.join(HOME, 'copy'), V = JSON.parse(fs.readFileSync(ROOT + '/package.json', 'utf8')).version, publish = (version, log) => { put(src + '/package.json', JSON.stringify({ version })); put(src + '/CHANGELOG.md', log); git(src, 'add', '.'); git(src, 'commit', '-qm', version); };
git(src, 'init', '-q', '-b', 'main'); publish(V, '# Changelog\n\n## ' + V + '\n\n- now\n'); git(HOME, 'clone', '-q', src, copy); fs.cpSync(ROOT + '/lib', copy + '/lib', { recursive: true }); git(copy, 'add', '.'); git(copy, 'commit', '-qm', 'own');
process.env.DISPATCHER_UPDATES = 'file://' + src; const U = await import(copy + '/lib/update.mjs'); after(() => setImmediate(() => process.exit()));

test('versions are compared as numbers', () => { for (const [a, b, want] of [['3.10.0', '3.9.9', true], ['3.2.2', '3.2.2', false], ['3.2.1', '3.2.2', false], ['4.0.0', '3.9.9', true], ['x', '1.0.0', false], ['1.0.0-beta', '0.1.0', false]]) assert.equal(U.newer(a, b), want, a + ' ' + b); });
test('only news about later versions', () => assert.equal(U.newsSince('# Log\n\n## 3.10.0\n\n- c\n\n## 3.9.0\n\n- b\n\n## 3.8.0\n\n- a\n', '3.8.0'), '## 3.10.0\n\n- c\n\n## 3.9.0\n\n- b'));
test('finds a new version, and leaves branches and files alone', async () => {
  const state = () => execFileSync('git', ['-C', copy, 'for-each-ref', 'refs/heads', 'refs/remotes', 'refs/tags'], { encoding: 'utf8' }) + git(copy, 'status', '--porcelain'), was = state(); assert.equal(U.due(), true);
  await U.check(); assert.equal(U.found(), null); assert.equal(U.last().error, ''); assert.equal(U.due(), false); assert.equal(U.due(Date.now() + 25 * 3600e3), true);
  publish('99.1.0', '# Changelog\n\n## 99.1.0\n\n- later\n\n## ' + V + '\n\n- now\n'); git(src, 'tag', 'v99.1.0'); await U.check(); assert.deepEqual(U.found(), { version: '99.1.0', news: '## 99.1.0\n\n- later' }); assert.equal(state(), was);
});
test('without a connection the last answer stays', async () => { fs.renameSync(src, src + '2'); await U.check(); assert.match(U.last().error, /not reachable/); assert.equal(U.found().version, '99.1.0'); assert.equal(U.due(Date.now() + 25 * 3600e3), true); });
test('the changelog knows this version', () => assert.match(fs.readFileSync(ROOT + '/CHANGELOG.md', 'utf8'), new RegExp('^## ' + V.replace(/\./g, '\\.') + '$', 'm')));
test('nothing is asked before the user agrees', async () => {
  const s = fs.readFileSync(ROOT + '/lib/api.mjs', 'utf8'), calls = s.split('\n').filter(l => l.includes('update.check()')); assert.equal(calls.length, 2); assert.ok(calls.every(l => /if \(b\.on\)|db\.settings\.updates && /.test(l)), calls.join('\n'));
});
