import { folder, put, claudeSession, HOME, uuid } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path';
const { LINE } = await import('../lib/agents.mjs'), { getHistory, getMessages } = await import('../lib/sessions.mjs'), W = folder('work'), soon = Math.floor(Date.now() / 1000) + 3600;
const LIMIT = ['assistant', [{ type: 'text', text: "You've hit your 5-hour limit" }], { isApiErrorMessage: true, error: 'rate_limit', quotaLimits: { resetsAt: soon } }];
const A = claudeSession(W, [['user', 'Hello there'], ['assistant', [{ type: 'text', text: 'Hi' }, { type: 'tool_use', name: 'Read', input: {} }]]]), B = claudeSession(W, [['user', 'Work'], LIMIT]), C = claudeSession(W, [['user', 'Work'], LIMIT, ['user', 'again'], ['assistant', [{ type: 'text', text: 'done' }]]]);
const X = uuid(), Y = uuid(), cx = (type, payload) => ({ type, payload });
put(path.join(HOME, '.codex/sessions/2026/01/02/rollout-2026-01-02T00-00-00-' + X + '.jsonl'), [cx('session_meta', { id: X, cwd: W }), cx('response_item', { type: 'message', role: 'user', content: [{ text: '<environment_context>' }] }), cx('response_item', { type: 'message', role: 'user', content: [{ text: 'Fix it' }] }), cx('event_msg', { type: 'task_started' }), cx('event_msg', { type: 'error', codex_error_info: 'usage_limit_exceeded' })]);
const cop = path.join(HOME, '.copilot/session-state', Y); put(cop + '/workspace.yaml', 'cwd: ' + W + '\nname: "Named"\n'); put(cop + '/events.jsonl', [{ type: 'user.message', data: { content: 'Question' } }, { type: 'assistant.turn_start', data: {} }, { type: 'session.error', data: { errorType: 'quota', message: 'Quota used (Request ID: 1:2)' } }]);
const H = await getHistory();
test('Claude history', async () => { const h = H.get(A.id); assert.equal(h.title, 'Hello there'); assert.equal(h.cwd, W); assert.equal(h.limit, null); const m = await getMessages(A.id); assert.deepEqual(m.map(x => x.role), ['user', 'assistant']); assert.deepEqual(m[1].tools, ['Read']); });
test('a used-up limit is seen until the next real answer', () => { assert.equal(H.get(B.id).limit.until, soon * 1000); assert.equal(H.get(C.id).limit, null); });
test('Codex history hides internal text and shows the limit', () => { const h = H.get(X); assert.equal(h.tool, 'codex'); assert.equal(h.title, 'Fix it'); assert.ok(h.limit); assert.equal(h.state, 'idle'); });
test('Codex: a used-up limit reported when the turn ends', () => {
  const end = error => LINE.codex.norm({ type: 'event_msg', payload: { type: 'task_complete', error } });
  assert.deepEqual(end({ codex_error_info: 'usage_limit_exceeded' }), { state: 'idle', limit: { until: 0 } }); assert.equal(end({ codex_error_info: 'other' }).limit, null); assert.deepEqual(end(null), { state: 'idle' });
});
test('Copilot error is part of the conversation', async () => { const h = H.get(Y); assert.equal(h.title, 'Named'); assert.ok(h.limit); assert.equal((await getMessages(Y)).at(-1).text, 'Error: Quota used'); });
