// Numbers and lists that are shown in more than one place.
import { server, folder, put, repo, sleep, claudeSession, uuid, git, HOME } from './helper.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path'; import fs from 'node:fs';
process.env.TZ = 'UTC'; const s = await server(), made = new Set(); after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const answer = (id, text, out) => ({ message: { id, model: 'claude-test', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: out } } }), now = () => ({ timestamp: new Date().toISOString() });
const total = (o, cwd) => Object.values(o.folders[cwd] || {}).reduce((n, v) => n + v[0], 0), tokens = async (cwd, id) => (await s.api('today')).groups.flatMap(g => g.sessions).find(x => x.key === id)?.tokens;

test('Statistics and Today show the same output tokens for the same answer', async () => {
  const cwd = folder('grow'), h = claudeSession(cwd, [['user', 'Hello', now()], ['assistant', '', { ...answer('m1', 'First', 3), ...now() }], ['assistant', '', { ...answer('m1', 'Second', 500), ...now() }]]);
  assert.equal(await tokens(cwd, h.id), 500); assert.equal(total(await s.api('stats'), cwd), 500);
});

test('a copy of a session does not count its tokens again', async () => {
  const cwd = folder('copied'), h = claudeSession(cwd, [['user', 'Hello', now()], ['assistant', '', { ...answer('m2', 'Answer', 700), ...now() }]]); assert.equal(total(await s.api('stats'), cwd), 700);
  const o = await s.api('copyAt', { id: h.id, uuid: h.lines[1].uuid, rows: 30, cols: 100 }); made.add(o.id); assert.equal(total(await s.api('stats'), cwd), 700, 'nothing new was spent');
});

test('Today and the panel count the same files that are not committed', async () => {
  const r = repo('fresh'); for (const f of ['a', 'b', 'c']) put(path.join(r, 'new', f + '.txt'), 'x\n'); await s.api('projectSave', { name: 'Fresh', folders: [r] });
  const g = (await s.api('today')).groups.flatMap(g => g.repos).find(x => x.root === r), n = (await s.api('gitStatus', { cwd: r })).files.length; assert.equal(n, 3); assert.equal(g.changes, n);
});

test('the preview of a long Copilot Chat conversation says what is left out', async () => {
  const cwd = folder('chat'), id = uuid(), base = path.join(HOME, process.platform === 'darwin' ? 'Library/Application Support/Code/User' : '.config/Code/User', 'workspaceStorage/w1'); put(base + '/workspace.json', JSON.stringify({ folder: 'file://' + cwd }));
  put(base + '/chatSessions/' + id + '.json', JSON.stringify({ sessionId: id, requests: Array.from({ length: 100 }, (_, i) => ({ timestamp: Date.now(), message: { text: 'Question ' + i + '.' }, response: [{ value: 'Answer ' + i + '.' }], result: {} })) }));
  await s.api('overview'); const p = await s.api('carryPreview', { id, to: 'claude' }), all = p.msgs.map(m => m.text).join('\n'); assert.ok(all.includes('Question 99.')); assert.ok(p.left > 0 || all.includes('Question 0.'), 'the window says “The whole conversation is carried over”, but it starts at ' + /Question \d+/.exec(all)[0]);
});

test('a search in one window does not empty the results of another', async () => {
  for (let i = 0; i < 40; i++) claudeSession(folder('find'), [['user', 'needle ' + i], ['assistant', [{ type: 'text', text: 'pin ' + i }]]]); await s.api('overview'); const alone = (await s.api('search', { q: 'needle' })).results.length; assert.equal(alone, 40);
  const [a] = await Promise.all([s.api('search', { q: 'needle' }), s.api('search', { q: 'pin' })]); assert.equal(a.results.length, alone);
});

test('after a change of the time zone Statistics and Today agree about the day', async () => {
  const cwd = folder('travel'), d = new Date(); d.setUTCDate(d.getUTCDate() - 2); d.setUTCHours(23, 30, 0, 0); const at = { timestamp: d.toISOString() }, h = claudeSession(cwd, [['user', 'Hello', at], ['assistant', '', { ...answer('m3', 'Late', 90), ...at }]]);
  await s.api('stats'); await s.kill('SIGTERM'); process.env.TZ = 'Asia/Tokyo'; await s.up(); const next = new Date(+d + 864e5).toISOString().slice(0, 10);
  assert.ok((await s.api('today', { day: next })).groups.flatMap(g => g.sessions).some(x => x.key === h.id)); assert.deepEqual(Object.keys((await s.api('stats')).folders[cwd]), [next]);
});

test('Today does not count a copy of a session again, only what is new in it', async () => {
  const cwd = folder('copied-today'), h = claudeSession(cwd, [['user', 'Hello', now()], ['assistant', '', { ...answer('m4', 'Answer', 600), ...now() }]]); await s.api('overview'); await sleep(20);
  const o = await s.api('copyAt', { id: h.id, uuid: h.lines[1].uuid, rows: 30, cols: 100 }); made.add(o.id); assert.equal(await tokens(cwd, h.id), 600); assert.ok(!await tokens(cwd, o.sessionId)); await sleep(20);
  const f = path.join(path.dirname(h.file), o.sessionId + '.jsonl'), more = { ...h.lines[1], ...answer('m5', 'More', 40), ...now(), uuid: uuid(), sessionId: o.sessionId }; fs.appendFileSync(f, JSON.stringify(more) + '\n'); assert.equal(await tokens(cwd, o.sessionId), 40); assert.equal(total(await s.api('stats'), cwd), 640);
});

test('a newer search still ends the older one of the same window', async () => {
  const [a, b] = await Promise.all([s.api('search', { q: 'needle', who: 'w1' }), s.api('search', { q: 'pin', who: 'w1' })]); assert.ok(a.results.length < 40); assert.equal(b.results.length, 40);
});
