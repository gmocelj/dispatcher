import './helper.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; const { slot } = await import('../lib/api.mjs'); after(() => setImmediate(() => process.exit()));
const at = (h, m) => new Date(2026, 11, 28, h, m), days = [0, 1, 2, 3, 4, 5, 6];
test('tasks run only in their slot', () => {
  for (const [s, d, want] of [[{ days, every: 15 }, at(9, 45), 1], [{ days, every: 15 }, at(9, 46), 0], [{ days, every: 60 }, at(9, 0), 1], [{ days, every: 60 }, at(9, 30), 0], [{ days: [1], time: '09:30' }, at(9, 30), 1], [{ days: [2], time: '09:30' }, at(9, 30), 0]]) assert.equal(!!slot({ enabled: true, ...s }, d), !!want, JSON.stringify(s));
  assert.equal(slot({ enabled: false, days, every: 15 }, at(9, 45)), null); assert.equal(slot({ enabled: true, days, every: 15 }, at(9, 45)), slot({ enabled: true, days, every: 15 }, at(9, 45)));
});
