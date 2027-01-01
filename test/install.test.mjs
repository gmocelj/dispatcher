// The install script, with a local copy instead of GitHub and a stand-in for npm, so nothing is downloaded and launchd is never called.
import { ROOT, HOME, folder, put, git } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const src = folder('source'), bin = folder('fake'), D = path.join(HOME, 'my apps & tools/dispatcher'), calls = path.join(HOME, 'npm.log'), plist = path.join(HOME, 'Library/LaunchAgents/local.dispatcher.plist'), mac = { skip: process.platform !== 'darwin' };
const next = f => { put(path.join(src, f), 'x'); git(src, 'add', '.'); git(src, 'commit', '-qm', f); }; git(src, 'init', '-q', '-b', 'main'); for (const f of ['install.sh', 'package.json']) put(path.join(src, f), fs.readFileSync(path.join(ROOT, f), 'utf8')); next('one.txt'); git(HOME, 'clone', '-q', src, D);
fs.writeFileSync(bin + '/npm', `#!/bin/sh\necho "$PWD: $*" >> '${calls}'\n`, { mode: 0o755 });
const go = (args = ['--no-service'], more = {}) => { fs.rmSync(calls, { force: true }); const r = spawnSync('/bin/sh', [D + '/install.sh', ...args], { cwd: HOME, env: { ...process.env, PATH: bin + ':' + process.env.PATH, ...more }, encoding: 'utf8' }); return { code: r.status, text: r.stdout + r.stderr, npm: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '' }; };

test('sets up the folder it is in, also with a space in the path', () => { const r = go(); assert.equal(r.code, 0, r.text); assert.match(r.text, /is ready/); assert.match(r.npm, /my apps & tools\/dispatcher: ci --ignore-scripts/); assert.doesNotMatch(r.npm, /service/); });
test('update: only forward, and never over own changes or another branch', () => {
  next('two.txt'); put(D + '/one.txt', 'mine'); let r = go(['--update', '--no-service']); assert.equal(r.code, 1); assert.match(r.text, /changes of its own/); assert.equal(r.npm, ''); assert.equal(fs.readFileSync(D + '/one.txt', 'utf8'), 'mine'); git(D, 'checkout', '-q', '--', '.');
  git(D, 'switch', '-qc', 'other'); assert.match(go(['--update', '--no-service']).text, /not on the branch main/); git(D, 'switch', '-q', 'main'); assert.ok(!fs.existsSync(D + '/two.txt'));
  put(src + '/install.sh', '#!/bin/sh\necho REPLACED\n'.repeat(300)); next('three.txt'); r = go(['--update', '--no-service']); assert.equal(r.code, 0, r.text); assert.ok(fs.existsSync(D + '/three.txt')); assert.doesNotMatch(r.text, /REPLACED/, 'a new version of the script does not run halfway'); put(D + '/install.sh', fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8'));
});
test('an old Node is named, and nothing is done', () => { const old = folder('old'); fs.writeFileSync(old + '/node', '#!/bin/sh\n[ "$1" = -v ] && echo v20.1.0 || exit 1\n', { mode: 0o755 }); const r = go(undefined, { PATH: old + ':' + bin + ':' + process.env.PATH }); assert.equal(r.code, 1); assert.match(r.text, /this one is v20\.1\.0/); assert.equal(r.npm, ''); assert.match(go(['--bad']).text, /Unknown option/); });
test('the service of another copy is not taken over', mac, () => {
  let r = go([], { NO_OPEN: '' }); assert.equal(r.code, 0, r.text); assert.match(r.npm, /service:on\n.*open/); assert.doesNotMatch(go([]).npm, /open/);
  put(plist, '<string>/somewhere/else</string>'); r = go([]); assert.equal(r.code, 1); assert.match(r.text, /another folder/); assert.equal(r.npm, ''); put(plist, `<string>${D.replace('&', '&amp;')}</string>`); r = go([]); assert.equal(r.code, 0, r.text); assert.match(r.npm, /service:restart/);
});
