import test from 'node:test'; import assert from 'node:assert/strict'; const { keys } = await import('../public/keys.js');
test('shortcuts have the names of the keyboard in use', () => {
  for (const [s, want] of [['⌘K', 'Ctrl+K'], ['⌘\\', 'Ctrl+\\'], ['⌃1 to ⌃9', 'Ctrl+1 to Ctrl+9'], ['⇧↵', 'Shift+Enter'], ['⌘↵ sends.', 'Ctrl+Enter sends.'], ['⌘ + click', 'Ctrl + click'], ['`⌘` + click', '`Ctrl` + click'], ['No keys', 'No keys']]) { assert.equal(keys(s, false), want); assert.equal(keys(s, true), s); }
});
