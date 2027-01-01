// Open sessions: one conversation belongs to one process.
import { server, folder, put, until, sleep, claudeSession, uuid, HOME } from './helper.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
const s = await server(), made = new Set(), size = { rows: 30, cols: 100 }; after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const open = async b => { const o = await s.api('open', { ...size, ...b }); made.add(o.id); return o; }, talk = [['user', 'Hello'], ['assistant', [{ type: 'text', text: 'ok' }]]], agents = l => put(HOME + '/agents.json', typeof l === 'string' ? l : JSON.stringify(l));

test('two windows that continue the same session get one terminal, not two processes', async () => {
  const h = claudeSession(folder('twice'), talk); await s.api('overview'); await sleep(1600); // the list of live sessions is asked for again
  const [a, b] = await Promise.all([open({ mode: 'resume', id: h.id }), open({ mode: 'resume', id: h.id })]); assert.equal(a.id, b.id, 'two processes write to the same conversation');
});

test('a session that is open in another terminal is not opened again while the state is unknown', async t => {
  const h = claudeSession(folder('elsewhere'), talk); agents([{ sessionId: h.id, pid: process.pid, status: 'busy', cwd: folder('elsewhere'), kind: 'interactive', startedAt: Date.now() }]); t.after(() => agents([]));
  await sleep(1600); await assert.rejects(open({ mode: 'resume', id: h.id }), /already open/); agents('not JSON'); await sleep(1600); assert.ok((await s.api('overview')).error);
  await assert.rejects(open({ mode: 'resume', id: h.id }), undefined, 'a second process was started on a conversation that is in use');
});

test('a new Codex terminal does not take over an older conversation that goes on elsewhere', async () => {
  const cwd = folder('codex-work'), id = uuid(), at = ms => new Date(Date.now() - ms).toISOString(), f = put(path.join(HOME, '.codex/sessions/2026/12/01/rollout-2026-12-01T10-00-00-' + id + '.jsonl'), [{ timestamp: at(9e6), type: 'session_meta', payload: { id, cwd, timestamp: at(9e6), originator: 'codex_vscode' } }, { timestamp: at(8e6), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Old question' }] } }]);
  const p = await s.api('projectSave', { name: 'New work', folders: [folder('unrelated')] }); fs.utimesSync(f, new Date(Date.now() - 8e6), new Date(Date.now() - 8e6)); await s.api('overview');
  const o = await open({ mode: 'new', tool: 'codex', cwd, prompt: 'New question', project: p.id }); await sleep(50); fs.appendFileSync(f, JSON.stringify({ timestamp: at(0), type: 'event_msg', payload: { type: 'task_started' } }) + '\n');
  const old = (await s.api('overview')).sessions.find(x => x.sessionId === id); assert.deepEqual([old.term, old.project], [null, null], 'the conversation in VS Code is shown as the new terminal, and joined its project');
});

test('an interval task that ends by itself does not pile up terminals', async () => {
  await s.api('scheduleSave', { prompt: 'REFUSE', cwd: folder('often'), days: [1], every: 15 }); const get = async () => (await s.api('overview')).schedules.at(-1), { id } = await get(), seen = [];
  for (let i = 0; i < 3; i++) { const { term } = await s.api('scheduleRun', { id }); made.add(term); seen.push(term); await until(async () => (await get()).lastError, 'the end'); }
  const left = []; for (const t of seen) if (await s.screen(t)) left.push(t); assert.equal(left.length, 1, 'terminals left: ' + left.length);
});

test('a Codex terminal opened through a link is connected with its conversation', async () => {
  const cwd = folder('real-place'), id = uuid(), now = new Date().toISOString(); fs.symlinkSync(cwd, HOME + '/by-link'); const o = await open({ mode: 'new', tool: 'codex', cwd: HOME + '/by-link', prompt: 'Hello' }); await sleep(50);
  put(path.join(HOME, '.codex/sessions/2026/12/02/rollout-2026-12-02T10-00-00-' + id + '.jsonl'), [{ timestamp: now, type: 'session_meta', payload: { id, cwd, timestamp: now } }, { timestamp: now, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Hello' }] } }]);
  const l = (await s.api('overview')).sessions.filter(x => x.sessionId === id || x.term === o.id); assert.equal(l.length, 1, 'one session is shown ' + l.length + ' times');
});

test('a session whose process is gone can be continued also while the state is unknown', async () => {
  const cwd = folder('ended'), h = claudeSession(cwd, talk), p = spawn('sleep', ['60']); agents([{ sessionId: h.id, pid: p.pid, status: 'idle', cwd, kind: 'interactive', startedAt: Date.now() }]); await sleep(1600); await assert.rejects(open({ mode: 'resume', id: h.id }), /already open/);
  await new Promise(ok => { p.once('exit', ok); p.kill(); }); agents('not JSON'); await sleep(1600); assert.ok((await open({ mode: 'resume', id: h.id })).id); agents([]);
});

test('a session is not moved while it is not known what it does', async t => {
  const cwd = folder('mover'), h = claudeSession(cwd, talk), p = spawn('sleep', ['60']); t.after(() => { p.kill(); agents([]); }); agents([{ sessionId: h.id, pid: p.pid, status: 'idle', cwd, kind: 'interactive', startedAt: Date.now() }]); await sleep(1600); await s.api('overview');
  agents('not JSON'); await assert.rejects(s.api('move', { id: h.id, ...size }), /not known what the session is doing/); assert.equal(p.exitCode, null); assert.equal(p.signalCode, null);
});
