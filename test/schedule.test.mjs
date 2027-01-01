import { server, repo, git, put, until, sleep, HOME } from './helper.mjs'; import fs from 'node:fs'; import path from 'node:path'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; const { slot } = await import('../lib/api.mjs'); after(() => setImmediate(() => process.exit()));
const at = (h, m) => new Date(2026, 11, 28, h, m), days = [0, 1, 2, 3, 4, 5, 6];
test('tasks run only in their slot', () => {
  for (const [s, d, want] of [[{ days, every: 15 }, at(9, 45), 1], [{ days, every: 15 }, at(9, 46), 0], [{ days, every: 60 }, at(9, 0), 1], [{ days, every: 60 }, at(9, 30), 0], [{ days: [1], time: '09:30' }, at(9, 30), 1], [{ days: [2], time: '09:30' }, at(9, 30), 0]]) assert.equal(!!slot({ enabled: true, ...s }, d), !!want, JSON.stringify(s));
  assert.equal(slot({ enabled: false, days, every: 15 }, at(9, 45)), null); assert.equal(slot({ enabled: true, days, every: 15 }, at(9, 45)), slot({ enabled: true, days, every: 15 }, at(9, 45)));
});
test('a task in a separate worktree: empty folders go, results stay', async () => {
  const s = await server(), r = repo('auto'), base = r + '/.claude/worktrees/'; put(r + '/.gitignore', '.claude/\nout/\n'); git(r, 'add', '.'); git(r, 'commit', '-qm', 'ignore');
  try {
    const b = { prompt: 'Check the: žuta list, please now', cwd: r, days: [1], every: 0, time: '09:00', worktree: true }; await assert.rejects(s.api('scheduleSave', { ...b, cwd: HOME }), /not a git repository/); await s.api('scheduleSave', b);
    const task = async () => (await s.api('overview')).schedules[0], { id } = await task();
    const run = async () => { // the stand-in does not make the folder, so the test does it like Claude, with its lock
      const { term } = await s.api('scheduleRun', { id }), name = (await task()).trees.at(-1), t = (await until(async () => { const t = (await s.screen(term)).replace(/\r?\n/g, ''); return t.includes('READY') && t; }, 'start')); assert.ok(t.includes('"--worktree=' + name + '"'), t);
      git(r, 'worktree', 'add', '-q', '-b', 'worktree-' + name, base + name); await s.api('close', { id: term }); await sleep(300); return name; };
    const lock = (n, why) => git(r, 'worktree', 'lock', '--reason', why, base + n), has = n => fs.existsSync(base + n);
    const a = await run(); assert.match(a, /^task-check-the-zuta-list-[0-9a-f]{6}$/); lock(a, 'claude session x (pid 999999 start now)');
    const c = await run(); assert.ok(!has(a), 'nothing changed'); assert.doesNotMatch(git(r, 'branch'), new RegExp(a)); put(base + c + '/new.txt', 'x\n');
    const d = await run(); git(base + d, 'commit', '-q', '--allow-empty', '-m', 'work'); const e = await run(); put(base + e + '/out/report.txt', 'x\n');
    const f = await run(); lock(f, 'mine'); const g = await run(); assert.deepEqual([c, d, e, f, g].map(has), [true, true, true, true, true], 'changes, a commit, an ignored file and a foreign lock stay'); assert.deepEqual((await task()).trees, [c, d, e, f, g]);
    // Finish removes the lock of a Claude that is gone, and respects the others
    assert.match((await s.api('finishLook', { cwd: r, path: base + f })).block, /locked: mine/); lock(d, 'claude session x (pid ' + process.pid + ' start now)'); assert.match((await s.api('finishLook', { cwd: r, path: base + d })).block, /locked/);
    git(r, 'worktree', 'unlock', base + d); lock(d, 'claude session x (pid 999999 start now)'); assert.equal((await s.api('finish', { cwd: r, path: base + d, seen: (await s.api('finishLook', { cwd: r, path: base + d })).seen, remove: true })).removed, true); assert.ok(!has(d));
  } finally { await s.kill('SIGTERM'); }
});
test('a task that refuses to start says why', async () => {
  const s = await server(), r = repo('fresh'); try { await s.api('scheduleSave', { prompt: 'REFUSE', cwd: r, days: [1], every: 0, time: '09:00' }); const get = async () => { const o = await s.api('overview'); return { s: o.schedules.at(-1), notes: o.notes }; }, { id } = (await get()).s, { term } = await s.api('scheduleRun', { id });
    const o = await until(async () => { const o = await get(); return o.s.lastError && o; }, 'the reason'); assert.match(o.s.lastError, /not yet allowed to work in this folder/); assert.match(o.notes.at(-1).text, /REFUSE.*did not start/); await s.api('close', { id: term }); await sleep(300);
  } finally { await s.kill('SIGTERM'); }
});
