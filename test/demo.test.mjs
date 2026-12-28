// The demo must never read the real HOME. Here the HOME of this test plays the real one: it holds a conversation, and the
// environment points to it in every way the app knows.
import { ROOT, HOME, folder, claudeSession, put, until } from './helper.mjs'; import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
const MARKER = 'zebra-in-the-real-home', real = claudeSession(folder('private-work'), [['user', MARKER], ['assistant', [{ type: 'text', text: MARKER }]]]); put(path.join(HOME, '.codex/sessions/rollout-x.jsonl'), MARKER);
const files = () => fs.readdirSync(HOME, { recursive: true }).sort().join('\n'), start = files(); let p, out = '', url, top;
const api = async (name, body = {}) => { const [, port, key] = /localhost:(\d+)\/#(\w+)/.exec(url), r = await fetch(`http://127.0.0.1:${port}/api/${name}`, { method: 'POST', headers: { 'x-token': key }, body: JSON.stringify(body) }), o = await r.json(); assert.equal(r.status, 200, name + ': ' + o.error); return o; };
before(async () => {
  p = spawn(process.execPath, [path.join(ROOT, 'scripts/demo.mjs')], { env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(HOME, '.claude'), CODEX_HOME: path.join(HOME, '.codex'), COPILOT_HOME: path.join(HOME, '.copilot'), DISPATCHER_DATA: path.join(HOME, 'data'), PATH: process.env.PATH + ':' + path.join(HOME, 'tools') } });
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d; }); url = await until(() => /http:\S+/.exec(out)?.[0] || (p.exitCode !== null && assert.fail(out)), 'demo start', 60000);
});
after(() => { if (p.exitCode === null) p.kill('SIGTERM'); });
test('it shows invented sessions in every state, and nothing from the real HOME', async () => {
  const o = await until(async () => { const o = await api('overview'); return o.sessions.some(s => s.work?.workflows.length) && o.reviews.length && ['waiting', 'busy', 'idle'].every(g => o.sessions.some(s => s.group === g)) && o; }, 'a running workflow and a session in every state'); top = path.dirname(o.home); const on = o.sessions.filter(s => s.group !== 'past');
  assert.match(o.home, /\/dispatcher-demo-\w+\/home$/); assert.deepEqual(new Set(on.map(s => s.group)), new Set(['waiting', 'busy', 'idle'])); assert.deepEqual(new Set(on.map(s => s.tool)), new Set(['claude', 'codex', 'copilot']));
  assert.ok(o.sessions.every(s => s.cwd.startsWith(o.home + '/')) && !o.sessions.some(s => s.sessionId === real.id)); assert.deepEqual((await api('search', { q: MARKER })).results, []); assert.equal((await api('reviewGet', { id: o.reviews[0].id })).parts, 2);
});
test('no program under it gets a path into the real HOME', async () => {
  const { home } = await api('overview'), t = await api('open', { mode: 'shell', cwd: home, rows: 30, cols: 200 }); await api('input', { id: t.id, d: 'env > env.txt; echo ok > ready.txt\n' });
  await until(() => fs.existsSync(home + '/ready.txt'), 'the shell'); const env = fs.readFileSync(home + '/env.txt', 'utf8'); assert.ok(!env.includes(HOME), env); assert.match(env, new RegExp('^HOME=' + home + '$', 'm'));
});
test('at the end everything is removed, and the real HOME is as it was', async () => {
  const gone = new Promise(ok => p.once('exit', ok)); p.kill('SIGTERM'); assert.equal(await gone, 0, out); assert.ok(!fs.existsSync(top)); assert.equal(files(), start);
});
test('its source never asks for the real HOME', () => { for (const f of ['demo.mjs', 'demo/data.mjs', 'demo/agent.mjs', 'demo/png.mjs']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8'), /homedir|userInfo|node:os|\.\.\.process\.env/, f); });
