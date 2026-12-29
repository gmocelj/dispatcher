// After a reload the page draws the history again, every piece at the size of the terminal at that time.
import { server, folder, until } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http';
const { asksTrust } = await import('../lib/asks.mjs'), { replay, history } = await import('../lib/terminals.mjs'), s = await server(); test.after(() => s.kill('SIGTERM'));
const stream = id => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: s.port, path: '/api/stream', method: 'POST', headers: { 'x-token': s.key() } }, res => { let t = ''; const out = []; res.setEncoding('utf8'); res.on('data', d => { t += d; const L = t.split('\n'); t = L.pop(); for (const m of L.map(l => JSON.parse(l))) { if (m.id === id) out.push(m.type === 'size' ? m.rows + 'x' + m.cols : Buffer.from(m.d, 'base64').toString()); if (m.type === 'ready') { r.destroy(); return ok(out); } } }); }); r.on('error', no); r.end('{}'); });

test('the history carries the size of every piece of output', async () => {
  const { id } = await s.api('open', { mode: 'shell', cwd: folder('w'), rows: 30, cols: 100 }), say = async n => { await s.api('input', { id, d: `echo piece-$((${n}+1))\n` }); await until(async () => (await stream(id)).join('').includes('piece-' + (n + 1)), 'output ' + n); };
  await say(10); await s.api('resize', { id, rows: 20, cols: 70 }); await s.api('resize', { id, rows: 40, cols: 90 }); await say(20);
  const h = await stream(id), at = t => h.findIndex(x => x.includes(t)); assert.equal(h[0], '30x100');
  assert.ok(at('piece-11') < at('40x90') && at('40x90') < at('piece-21'), h.join('|')); await s.api('close', { id });
});
test('sizes stay out of the text, also when the start of the history is gone', () => {
  const size = (rows, cols) => Object.assign(Buffer.alloc(0), { rows, cols }), t = { id: 'x', from: size(9, 80), chunks: [Buffer.from('a'), Buffer.from('b'), size(8, 70), Buffer.from('c')] };
  assert.deepEqual(replay(t).map(m => m.type === 'size' ? [m.rows, m.cols] : Buffer.from(m.d, 'base64').toString()), [[9, 80], 'ab', [8, 70], 'c']);
  assert.equal(asksTrust({ created: 1, exit: null, size: 3, lastOut: 2, answered: 0, rows: 8, cols: 70, chunks: t.chunks }, null, 9000), false);
});
test('sizes survive a restart of Dispatcher', async () => {
  const { id } = await s.api('open', { mode: 'shell', cwd: folder('w'), rows: 30, cols: 100 }), say = async n => { await s.api('input', { id, d: `echo part-$((${n}+1))\n` }); await until(async () => (await stream(id)).join('').includes('part-' + (n + 1)), 'output ' + n); };
  await say(10); await s.api('resize', { id, rows: 20, cols: 70 }); await say(20); await s.api('resize', { id, rows: 40, cols: 90 }); await say(30);
  await s.kill('SIGTERM'); await s.up(); let h;
  await until(async () => (h = await stream(id)).join('').includes('part-31'), 'history after the restart');
  const at = t => h.findIndex(x => x.includes(t)), order = ['30x100', 'part-11', '20x70', 'part-21', '40x90', 'part-31'].map(at);
  assert.ok(order.every((n, i) => n >= 0 && (!i || n > order[i - 1])), h.join('|')); await s.api('close', { id });
});
test('a holder of an older version sends no sizes, so the last known one is used', () => {
  const t = { id: 'x', rows: 9, cols: 80, chunks: [], size: 0 }; history(t, Buffer.from('ab'), []);
  assert.deepEqual(replay(t).map(m => m.type === 'size' ? [m.rows, m.cols] : Buffer.from(m.d, 'base64').toString()), [[9, 80], 'ab']);
});
