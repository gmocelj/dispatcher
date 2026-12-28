import './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict';
const { change, unified, hunks, apply } = await import('../lib/review.mjs'); const as = t => () => t;
test('an edit replaces the first match and keeps $ as text', () => assert.equal(change('Edit', { file_path: '/a', old_string: 'x', new_string: '$& $1' }, as('x x')).after, '$& $1 x'));
test('replace_all', () => assert.equal(change('Edit', { file_path: '/a', old_string: 'x', new_string: 'y', replace_all: true }, as('x x')).after, 'y y'));
test('text that is not found gives a partial preview', () => assert.ok(change('Edit', { file_path: '/a', old_string: 'no', new_string: 'y' }, as('x')).partial));
test('several edits in order', () => assert.equal(change('MultiEdit', { file_path: '/a', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'b', new_string: 'c' }] }, as('a')).after, 'c'));
test('new file', () => { const r = change('Write', { file_path: '/a', content: 'n\n' }, as(null)); assert.ok(r.created); assert.equal(r.before, ''); });
test('relative paths are refused', () => assert.throws(() => change('Write', { file_path: 'a', content: '' }, as(null))));
test('any choice of parts rebuilds the file exactly', async () => {
  let seed = 7; const rnd = k => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
  for (let i = 0; i < 60; i++) {
    const A = Array.from({ length: rnd(50) }, (_, j) => 'r' + j + (rnd(9) ? '' : '\r')), B = A.flatMap(x => { const z = rnd(12); return z === 0 ? [] : z === 1 ? [x, 'new' + rnd(99)] : z === 2 ? ['changed'] : [x]; });
    const a = A.length ? A.join('\n') + (rnd(3) ? '\n' : '') : '', b = B.length ? B.join('\n') + (rnd(3) ? '\n' : '') : '', h = hunks(await unified(a, b));
    assert.equal(apply(a, h, () => true), b); assert.equal(apply(a, h, () => false), a);
  }
});
