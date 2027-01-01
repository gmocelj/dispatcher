// Projects, plans and scheduled tasks changed from two windows, renamed or deleted.
import { server, folder, put, sleep, until, claudeSession, HOME, DATA } from './helper.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
const s = await server(), made = new Set(), size = { rows: 30, cols: 100 }; after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const talk = [['user', 'Hello'], ['assistant', [{ type: 'text', text: 'ok' }]]], all = () => s.api('overview'), row = async id => (await all()).sessions.find(x => x.sessionId === id);

test('a scheduled task deleted in one window does not come back when another window saves its form', async () => {
  const b = { prompt: 'Check the list', cwd: folder('tasks'), days: [1], every: 0, time: '09:00' }; await s.api('scheduleSave', b); const { id } = (await all()).schedules[0];
  await s.api('scheduleSet', { id, remove: true }); await s.api('scheduleSave', { ...b, id, time: '10:00' }).catch(() => {}); assert.deepEqual((await all()).schedules, [], 'the deleted task is scheduled again');
});

test('after a project is deleted, its sessions join the new project of the same folder', async () => {
  const cwd = folder('shop'), { id } = await s.api('projectSave', { name: 'Shop', folders: [cwd] }), inside = await s.api('open', { mode: 'new', cwd, project: id, ...size }), outside = claudeSession(cwd, talk); made.add(inside.id); assert.equal((await row(inside.sessionId)).project, id);
  await s.api('projectDelete', { id }); const next = await s.api('projectSave', { name: 'Shop again', folders: [cwd] }); assert.equal((await row(outside.id)).project, next.id); assert.equal((await row(inside.sessionId)).project, next.id, 'the session started in the old project belongs to none');
});

test('sessions join a project whose folder is a link', async () => {
  const cwd = folder('disk/web'); fs.symlinkSync(HOME + '/disk', HOME + '/link'); const { id } = await s.api('projectSave', { name: 'Web', folders: [HOME + '/link/web'] }), h = claudeSession(cwd, talk);
  assert.equal((await row(h.id)).project, id);
});

test('another plan does not show the sessions of the previous one', async () => {
  const cwd = folder('plans'), { id: project } = await s.api('projectSave', { name: 'Plans', folders: [cwd] }); for (const f of ['A.md', 'B.md']) put(path.join(cwd, f), '# ' + f + '\n\n## Phase 1\n\n- [ ] Only in ' + f + '\n');
  await s.api('planSet', { project, file: 'A.md' }); const o = await s.api('planRun', { project, key: 'Phase 1', prompt: 'Do it', cwd, ...size }); made.add(o.id); assert.equal((await s.api('planGet', { project })).phases[0].sessionId, o.sessionId);
  await s.api('planSet', { project, file: 'B.md' }); assert.equal((await s.api('planGet', { project })).phases[0].sessionId, null, 'nobody started this phase');
});

test('a plan that is chosen again still knows its sessions', async () => {
  const cwd = folder('back'), { id: project } = await s.api('projectSave', { name: 'Back', folders: [cwd] }), first = async () => (await s.api('planGet', { project })).phases[0].sessionId; for (const f of ['A.md', 'B.md']) put(path.join(cwd, f), '# ' + f + '\n\n## Phase 1\n\n- [ ] Only in ' + f + '\n');
  await s.api('planSet', { project, file: 'A.md' }); const o = await s.api('planRun', { project, key: 'Phase 1', prompt: 'Do it', cwd, ...size }); made.add(o.id); await s.api('planSet', { project }); await s.api('planSet', { project, file: 'B.md' }); assert.equal(await first(), null); await s.api('planSet', { project, file: 'A.md' }); assert.equal(await first(), o.sessionId);
});

test('a field changed in two windows is not overwritten without a word', async () => {
  const cwd = folder('clash'), { id } = await s.api('projectSave', { name: 'Clash', folders: [cwd], brief: 'Old' }), get = async () => (await all()).projects.find(p => p.id === id); await s.api('projectSave', { id, brief: 'Theirs', was: { brief: 'Old' } });
  await assert.rejects(s.api('projectSave', { id, brief: 'Mine', was: { brief: 'Old' } }), /changed in the meantime/); const p = await get(); assert.deepEqual([p.name, p.folders, p.brief], ['Clash', [cwd], 'Theirs']);
  const b = { prompt: 'Look', cwd, days: [1], every: 0, time: '09:00' }; await s.api('scheduleSave', b); const t = (await all()).schedules.at(-1); await s.api('scheduleSave', { ...b, id: t.id, time: '10:00', was: { time: '09:00' } }); await assert.rejects(s.api('scheduleSave', { ...b, id: t.id, prompt: 'Other', was: { time: '09:00' } }), /changed in the meantime/); assert.equal((await all()).schedules.at(-1).time, '10:00');
});

test('a folder saved through a link by an older version is found again', async () => {
  const cwd = folder('older/web'); fs.symlinkSync(HOME + '/older', HOME + '/old-link'); const { id } = await s.api('projectSave', { name: 'Older', folders: [cwd] }), h = claudeSession(cwd, talk); for (const t of made) await until(async () => (await s.screen(t)).includes('READY'), 'started'); await s.kill('SIGTERM'); // a terminal that is only starting could not be taken over
  const f = DATA + '/data.json', o = JSON.parse(fs.readFileSync(f, 'utf8')); o.projects.find(p => p.id === id).folders = [HOME + '/old-link/web']; fs.writeFileSync(f, JSON.stringify(o)); await s.up(); assert.equal((await row(h.id)).project, id);
});
