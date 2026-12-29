// Notifications while no window is open.
import { HOME } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process';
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
