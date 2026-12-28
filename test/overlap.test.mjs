import { folder, put, uuid, repo, git, server, until, claudeSession, HOME } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
const { read, compare, RECENT } = await import('../lib/overlap.mjs'), { edited } = await import('../lib/carry.mjs'), { fresh, warnings, hide, line } = await import('../public/overlap.js');
const W = folder('work'), iso = ms => new Date(Date.now() - (ms || 0)).toISOString(), rec = (...L) => L.map(o => typeof o === 'string' ? o : JSON.stringify(o)).join('\n') + '\n'; let no = 0;
const use = (name, input, ago, id = 'call' + ++no) => ({ type: 'assistant', timestamp: iso(ago), message: { content: [{ type: 'tool_use', id, name, input }] } }), edit = (f, ago, id) => use('Edit', { file_path: f, old_string: 'a', new_string: 'b' }, ago, id);
const session = (tool, L, more) => { const id = uuid(); return { id, tool, cwd: W, file: put(path.join(HOME, 'rec', id + '.jsonl'), rec(...L)), ...more }; };
const claude = (...L) => session('claude', L), patch = (input, more) => ({ type: 'response_item', timestamp: iso(), payload: { type: 'custom_tool_call', call_id: 'call' + ++no, name: 'apply_patch', input, ...more } }), codex = (...L) => session('codex', L), copilot = (...L) => session('copilot', L);
const ask = (name, args, more) => ({ type: 'assistant.message', timestamp: iso(), data: { toolRequests: [{ toolCallId: 'call' + ++no, name, arguments: args }], ...more } });
const check = async (...l) => { await read(l); return l.map(s => (compare(l).get(s.id) || []).map(o => path.relative(W, o.file)).sort()); }, file = n => put(path.join(W, n), 'x\n');

test('Claude: every edit tool, and both sessions are told about each other', async () => {
  const f = ['a.js', 'b.js', 'c.js', 'd.ipynb'].map(file), a = claude(...f.map(x => edit(x))), b = claude(use('Edit', { file_path: f[0] }), use('MultiEdit', { file_path: f[1] }), use('Write', { file_path: f[2] }), use('NotebookEdit', { notebook_path: f[3] }), use('Read', { file_path: file('read.js') }), use('Bash', { command: 'sed -i s/a/b/ a.js' }));
  assert.deepEqual(await check(a, b), [['a.js', 'b.js', 'c.js', 'd.ipynb'], ['a.js', 'b.js', 'c.js', 'd.ipynb']]); const o = compare([a, b]).get(a.id)[0]; assert.deepEqual(o.with, [b.id]); assert.ok(Date.now() - o.at < 60e3);
  assert.deepEqual(await check(a), [[]]);
});
test('Codex: patches, relative to the folder of the turn, also from program code and a shell', async () => {
  const names = ['p1.js', 'p2.js', 'p3.js', 'p4.js', 'p5.js', 'p6.js', 'sub/p7.js', 'p8.js'], a = claude(...names.map(n => edit(file(n))));
  const b = codex(patch('*** Begin Patch\n*** Update File: p1.js\n@@\n-a\n+const t = "\\n*** Update File: trap.js\\n";\n*** Add File: p2.js\n+x\n*** Delete File: p3.js\n*** Update File: old.js\n*** Move to: p8.js\n*** End Patch'),
    patch('await tools.apply_patch("*** Begin Patch\\n*** Update File: p4.js\\n@@\\n-a\\n+b\\n*** End Patch");', { name: 'exec' }), patch('const p = `*** Begin Patch\n*** Update File: ' + W + '/p5.js\n@@\n*** End Patch`; await tools.apply_patch(p);', { name: 'exec' }),
    { type: 'response_item', timestamp: iso(), payload: { type: 'function_call', call_id: 'sh1', name: 'shell_command', arguments: JSON.stringify({ command: "apply_patch <<'EOF'\n*** Begin Patch\n*** Update File: p6.js\n*** End Patch\nEOF" }) } }, { type: 'turn_context', payload: { cwd: W + '/sub' } }, patch('*** Begin Patch\n*** Update File: p7.js\n*** End Patch'));
  assert.deepEqual((await check(a, b))[1], [...names].sort()); assert.deepEqual(edited('apply_patch', '*** Begin Patch\n*** Update File: x\n+"\\n*** Update File: trap"\n').files, ['x']);
});
test('Copilot: edit, create and patches, also from its subagents; looking is not editing', async () => {
  const names = ['e1.js', 'e2.js', 'e3.js', 'e4.js'], a = claude(...[...names, 'seen.js'].map(n => edit(file(n)))), b = copilot(ask('edit', { path: W + '/e1.js' }), ask('create', { path: W + '/e2.js' }), ask('apply_patch', '*** Begin Patch\n*** Update File: e3.js\n*** End Patch'), ask('edit', { path: W + '/e4.js' }, { parentToolCallId: 'p' }), ask('view', { path: W + '/seen.js' }), ask('str_replace_editor', { command: 'view', path: W + '/seen.js' }));
  assert.deepEqual((await check(a, b))[1], names);
});
test('a refused or failed edit is not an edit', async () => {
  const f = file('no.js'), g = file('no2.js'), a = claude(edit(f), edit(g)), b = claude(edit(f, 0, 'bad1'), { type: 'user', timestamp: iso(), message: { content: [{ type: 'tool_result', tool_use_id: 'bad1', is_error: true, content: 'x' }] } }), q = ask('edit', { path: g }), c = copilot(q, { type: 'tool.execution_complete', timestamp: iso(), data: { success: false, toolCallId: q.data.toolRequests[0].toolCallId } });
  assert.deepEqual(await check(a, b, c), [[], [], []]);
});
test('subagents count for their session, not against it', async () => {
  const f = file('s.js'), g = file('t.js'), a = claude(edit(f)), base = a.file.replace(/\.jsonl$/, '') + '/subagents/'; put(base + 'agent-one.jsonl', rec(edit(f))); put(base + 'workflows/wf_1/agent-two.jsonl', rec(edit(g))); assert.deepEqual(await check(a), [[]]);
  const c = codex(patch('*** Begin Patch\n*** Update File: s.js\n*** End Patch')), kid = codex(patch('*** Begin Patch\n*** Update File: t.js\n*** Update File: s.js\n*** End Patch')); c.more = [{ file: kid.file, cwd: W }]; assert.deepEqual(await check(c), [[]]); assert.deepEqual(await check(a, c), [['s.js', 't.js'], ['s.js', 't.js']]);
});
test('a copy of a session repeats old edits, and only a new one is a conflict', async () => {
  const f = file('copy.js'), e = edit(f, 60e3), a = claude(e), b = claude(e); assert.deepEqual(await check(a, b), [[], []]); fs.appendFileSync(b.file, rec(edit(f))); assert.deepEqual(await check(a, b), [['copy.js'], ['copy.js']]);
});
test('worktrees are different files, links are the same file', async () => {
  const r = repo('proj'), w = path.join(HOME, 'proj-two'); git(r, 'worktree', 'add', '-q', w, '-b', 'two'); assert.deepEqual(await check(claude(edit(r + '/a.txt')), claude(edit(w + '/a.txt'))), [[], []]);
  fs.symlinkSync(r, path.join(HOME, 'link')); const both = [claude(edit(r + '/a.txt')), claude(edit(HOME + '/link/a.txt'))]; await read(both); assert.equal(compare(both).get(both[0].id)[0].file, r + '/a.txt');
  const gone = [claude(edit(r + '/new/x/gone.txt')), claude(edit(HOME + '/link/new/x/gone.txt'))]; await read(gone); assert.equal(compare(gone).get(gone[0].id)[0].file, r + '/new/x/gone.txt');
});
test('it expires after an hour', async () => {
  const f = file('old.js'), a = claude(edit(f, 10 * 60e3)), b = claude(edit(f)), late = claude(edit(f, RECENT + 60e3)); assert.deepEqual(await check(a, b, late), [['old.js'], ['old.js'], []]);
  assert.equal(compare([a, b], Date.now() + 49 * 60e3).size, 2); assert.equal(compare([a, b], Date.now() + 51 * 60e3).size, 0);
});
test('malformed lines are skipped', async () => { const f = file('m.js'), good = JSON.stringify(edit(f)); assert.deepEqual(await check(claude('{"type":"assistant","name":"Edit"', 'null', '"Edit"', '{"type":"assistant","message":{"content":[null,{"type":"tool_use","name":"Edit","input":null}]}}', good), claude('', good.slice(0, 40), edit(f)), codex('{"type":"response_item","payload":null,"x":"*** Update File: m.js"}', patch('*** Begin Patch\n*** Update File: m.js\n*** End Patch')), copilot('{"type":"assistant.message","data":{"toolRequests":[null,{"name":7}]}}', ask('edit', { path: f }))), Array(4).fill(['m.js'])); });
test('only the new part of a growing file is read, also when a line arrives in two halves', async t => {
  const f = file('grow.js'), a = claude(edit(f)), b = claude({ type: 'user', message: { content: 'x'.repeat(3e6) } }); assert.deepEqual(await check(a, b), [[], []]);
  const probe = await fs.promises.open(a.file, 'r'), P = Object.getPrototypeOf(probe), orig = P.read; await probe.close(); let bytes = 0; P.read = async function (...x) { const r = await orig.apply(this, x); bytes += r.bytesRead; return r; }; t.after(() => { P.read = orig; });
  const l = rec(edit(f)); fs.appendFileSync(b.file, l.slice(0, 50)); assert.deepEqual(await check(a, b), [[], []]); fs.appendFileSync(b.file, l.slice(50)); assert.deepEqual(await check(a, b), [['grow.js'], ['grow.js']]); assert.equal(bytes, l.length); await check(a, b); assert.equal(bytes, l.length);
  // a large record seen for the first time: old parts are left out
  const old = JSON.stringify({ type: 'user', timestamp: iso(5 * RECENT), message: { content: 'y'.repeat(1e5) } }) + '\n', big = session('claude', []); fs.writeFileSync(big.file, old.repeat(1000)); fs.appendFileSync(big.file, rec(edit(f))); bytes = 0; assert.deepEqual((await check(a, b, big))[2], ['grow.js']); assert.ok(bytes < 8e6, 'read ' + bytes);
  fs.writeFileSync(b.file, rec({ type: 'user' })); assert.deepEqual((await check(a, b))[1], []);
});
test('the page tells once about a conflict, and hiding lasts until a new one', () => {
  const mem = new Map(), store = { get: (k, d) => mem.has(k) ? JSON.parse(mem.get(k)) : d, set: (k, v) => mem.set(k, JSON.stringify(v)) }, t = Date.now(), pair = (file, at) => [{ sessionId: 'A', title: 'Lighthouse', overlap: [{ file, with: ['B'], at }] }, { sessionId: 'B', title: 'A very long title that would hide the name', overlap: [{ file, with: ['A'], at }] }];
  const one = pair('/w/api.ts', t); assert.equal(fresh(one, store).length, 1); assert.equal(fresh(one, store).length, 0); assert.equal(fresh(pair('/w/api.ts', t + 50 * 60e3), store).length, 0);
  assert.equal(line(warnings(one[1], one, store)), 'Same file as Lighthouse: api.ts'); assert.match(line(warnings(one[0], one, store)), /^Same file as .{1,26}: api\.ts$/);
  hide(warnings(one[0], one, store), store); assert.equal(warnings(one[1], one, store).length, 0); assert.equal(fresh(pair('/w/api.ts', t + 100 * 60e3), store).length, 0); const two = pair('/w/db.ts', t); assert.equal(fresh(two, store).length, 1); assert.equal(warnings(two[0], two, store).length, 1);
  const later = pair('/w/api.ts', t + 200 * 60e3); assert.equal(fresh(later, store).length, 1); assert.equal(warnings(later[0], later, store).length, 1);
});
test('the overview has it for active sessions, with Codex subagents under the main one', async t => {
  const f = file('api.ts'), talk = [['user', 'Hello'], ['assistant', [{ type: 'tool_use', id: 'x1', name: 'Edit', input: { file_path: f } }], { timestamp: iso() }]], a = claudeSession(W, talk), past = claudeSession(W, [talk[0], ['assistant', [{ type: 'tool_use', id: 'x2', name: 'Edit', input: { file_path: f } }], { timestamp: iso() }]]);
  const main = uuid(), kid = uuid(), roll = (id, payload, L) => put(path.join(HOME, '.codex/sessions/2026/01/01/rollout-x-' + id + '.jsonl'), rec({ type: 'session_meta', timestamp: iso(), payload: { id, cwd: W, ...payload } }, { type: 'response_item', timestamp: iso(), payload: { type: 'message', role: 'user', content: [{ text: 'Hi' }] } }, ...L));
  roll(main, { source: 'cli' }, [{ type: 'event_msg', timestamp: iso(), payload: { type: 'task_started' } }]); roll(kid, { parent_thread_id: main, source: { subagent: { thread_spawn: { parent_thread_id: main } } } }, [patch('*** Begin Patch\n*** Update File: api.ts\n*** End Patch')]);
  put(HOME + '/agents.json', JSON.stringify([{ sessionId: a.id, pid: 999999, status: 'idle', cwd: W, startedAt: Date.now() }])); const s = await server(); t.after(() => s.kill('SIGTERM'));
  const o = await until(async () => { const o = await s.api('overview'); return o.sessions.find(x => x.sessionId === a.id)?.overlap?.length && o; }, 'conflict'), get = id => o.sessions.find(x => x.sessionId === id);
  assert.deepEqual(get(a.id).overlap.map(x => [x.file, x.with]), [[f, [main]]]); assert.deepEqual(get(main).overlap[0].with, [a.id]); assert.equal(get(past.id).overlap, undefined); assert.ok(!get(kid));
});
