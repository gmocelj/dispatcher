// Notifications while no window is open.
import { HOME, ROOT, until, sleep, put } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const { watcher, news, groups, script, can } = await import('../lib/notify.mjs'), row = (key, group, more) => ({ key, group, title: 'T' + key, cwd: HOME + '/shop', ...more });
test('tests and the demo never notify', () => assert.equal(can, false));
test('only what is new: starts to wait, or finishes', () => {
  const was = groups([row('a', 'busy'), row('b', 'waiting'), row('c', 'idle'), row('d', 'busy'), row('e', 'busy')]);
  assert.deepEqual(news(was, [row('a', 'waiting'), row('b', 'waiting'), row('c', 'idle'), row('d', 'idle'), row('e', 'past'), row('f', 'waiting'), row('g', 'idle')]).map(n => n.title + ' ' + n.body), ['shop: waiting for you Ta', 'shop: done Td', 'shop: waiting for you Tf']);
  assert.match(news(was, [row('a', 'idle', { limit: { until: 1 } })])[0].title, /limit is used up/);
});
test('silent while a window is open, and right after it closes', async () => {
  let t = 0, open = true, on = true, looks = 0, o = { sessions: [row('a', 'busy')] }; const sent = [], step = watcher({ look: async () => (looks++, o), away: () => !open, on: () => on, send: async (a, b) => sent.push(a + ' ' + b), now: () => t });
  const at = async (ms, sessions, more) => { t = ms; o = { sessions, ...more }; await step(); return sent.splice(0); };
  assert.deepEqual(await at(0, [row('a', 'waiting')]), []); assert.equal(looks, 0); open = false;
  assert.deepEqual(await at(1000, [row('a', 'busy')]), []); assert.deepEqual(await at(3000, [row('a', 'waiting')]), [], 'a reload');
  assert.deepEqual(await at(10000, [row('a', 'waiting')]), ['shop: waiting for you Ta']); assert.deepEqual(await at(15000, [row('a', 'waiting')]), [], 'once');
  assert.deepEqual(await at(20000, [], { error: 'no status' }), []); assert.deepEqual(await at(25000, [row('a', 'waiting')]), [], 'a failed look changes nothing');
  assert.deepEqual(await at(30000, [row('a', 'idle')], { notes: [{ id: 1, text: 'moved' }] }), ['Dispatcher moved']);
  assert.equal((await at(35000, 'abcdef'.split('').map(k => row(k, 'waiting')))).length, 4, 'many at once are joined');
  on = false; assert.deepEqual(await at(40000, [row('z', 'waiting')]), []); on = true; assert.deepEqual(await at(45000, [row('z', 'waiting')]), [], 'starts from the state it finds');
});
test('a title cannot become a command', { skip: process.platform !== 'darwin' }, () => {
  const s = script('a" & (do shell script "echo x") & "', 'b\\" \n end "'), text = s.replace('display notification ', 'return ').replace(' with title ', ' & "|" & ');
  assert.equal(execFileSync('/usr/bin/osascript', ['-'], { input: text, encoding: 'utf8' }).trim(), 'b\\"   end "|a" & (do shell script "echo x") & "');
});
const C = await import('../lib/clicks.mjs'), mac = { skip: process.platform !== 'darwin' };
test('the text of a notice stays on its line', () => assert.equal(C.notice('a\nb', 'c\r\n\u2028d', 80), '80\na b\nc d\n'));
test('one click is reported once', async () => {
  let n = 0, t = 0; const d = path.join(HOME, 'clicks'); put(d + '/clicked', ''); const stop = C.listen(() => n++, d, () => t), click = async () => { fs.writeFileSync(d + '/clicked', ''); await until(() => !fs.existsSync(d + '/clicked'), 'taken'); }; assert.ok(!fs.existsSync(d + '/clicked'), 'an old one does not count');
  await sleep(100); await click(); assert.equal(n, 1); t = 2000; await click(); assert.equal(n, 1); t = 9000; await click(); assert.equal(n, 2); stop();
});
test('the helper app is built, signed, and knows neither the key nor the address', mac, async () => { // it is never started here
  await C.build(path.join(ROOT, 'public/icon-512.png')); execFileSync('/usr/bin/codesign', ['--verify', '--strict', C.APP]); const get = k => execFileSync('/usr/bin/plutil', ['-extract', k, 'raw', '-o', '-', C.APP + '/Contents/Info.plist'], { encoding: 'utf8' }).trim();
  assert.deepEqual([get('CFBundleIdentifier'), get('LSUIElement')], [C.ID, 'true']); assert.deepEqual(fs.readdirSync(C.DIR).sort(), ['Dispatcher.app', 'version']); assert.doesNotMatch(C.SOURCE, /token|localhost|http/);
  const at = fs.statSync(C.APP).birthtimeMs; await C.build('missing.png'); assert.equal(fs.statSync(C.APP).birthtimeMs, at, 'built once');
});
test('only a Safari web app of this address is opened', mac, async () => {
  const d = path.join(HOME, 'apps'), app = (n, id, url) => put(`${d}/${n}.app/Contents/Info.plist`, `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>Manifest</key><dict><key>start_url</key><string>${url}</string></dict></dict></plist>`);
  app('a', 'com.example.x', 'http://localhost:4777/'); app('b', 'com.apple.Safari.WebApp.1', 'http://localhost:47770/'); assert.equal(await C.dockApp(4777, d), ''); app('c', 'com.apple.Safari.WebApp.2', 'http://localhost:4777/#k'); assert.equal(await C.dockApp(4777, d), d + '/c.app'); assert.equal(await C.dockApp(4777, d + '/none'), '');
});
test('a scheduled task that did not start is told also when Claude cannot be asked', async () => {
  let t = 0; const out = [], o = { sessions: [], notes: [], error: 'The command "claude" was not found in PATH.' }, step = watcher({ look: async () => o, away: () => true, on: () => true, send: async (title, body) => { out.push(body); }, now: () => t });
  await step(); t = 60e3; o.notes = [{ id: 'n1', at: t, text: 'The scheduled task “Check” did not start: Cannot start claude' }]; for (; t < 600e3; t += 5000) await step(); assert.deepEqual(out, [o.notes[0].text]);
});
