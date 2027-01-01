// The page against the real server: the real files from public/, with a small stand-in for the browser.
import { server, folder, repo, git, put, until, sleep, claudeSession } from './helper.mjs'; import { browser } from './dom.mjs'; import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path';
const s = await server(), made = new Set(), UI = await browser(s), { S, bus, PAGES } = UI; after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
globalThis.Terminal = class { constructor() { this.options = {}; this.parser = { registerOscHandler() {} }; this.buffer = { active: {} }; } loadAddon() {} attachCustomKeyEventHandler() {} onData() {} onBinary() {} onResize() {} registerLinkProvider() {} focus() {} dispose() {} }; globalThis.FitAddon = { FitAddon: class { fit() {} } };
const talk = [['user', 'Hello'], ['assistant', [{ type: 'text', text: 'ok' }]]], project = async id => (await s.api('overview')).projects.find(p => p.id === id);
const panelAt = async (cwd, tab, re) => { S.view = { type: 'project', id: 'x' }; S.projects = [{ id: 'x', folders: [cwd] }]; UI.openTab(tab); await until(() => re.test(UI.pbody.textContent), tab); };

test('“Default” permissions chosen for one session are used, not the risky ones from Settings', async () => {
  await s.api('settings', { launch: { mode: 'bypassPermissions' } }); await bus.refresh(); UI.newSession({ cwd: folder('careful'), prompt: 'Hello' }); assert.equal(UI.field('mode').value, 'bypassPermissions'); UI.field('mode').value = '';
  assert.equal(await UI.submit(), ''); const { id } = S.view; made.add(id); await s.api('settings', { launch: {} }); const t = await until(async () => { const t = (await s.screen(id)).replace(/\r?\n/g, ''); return t.includes('READY') && t; }, 'start'); assert.doesNotMatch(t, /bypassPermissions/);
});

test('two windows edit the same project: the instructions written in one are not lost', async () => {
  const { id } = await s.api('projectSave', { name: 'Two', folders: [folder('two')], brief: 'Old' }); await bus.refresh(); UI.editProject(S.projects.find(p => p.id === id)); // the form is open here
  await s.api('projectSave', { id, name: 'Two', folders: [folder('two')], brief: 'New, long instructions' }); UI.field('name').value = 'Two renamed'; await UI.submit(); assert.equal((await project(id)).brief, 'New, long instructions');
});

test('sessions stay in a track when it is renamed', async () => {
  const cwd = folder('tracks'), h = claudeSession(cwd, talk), { id } = await s.api('projectSave', { name: 'Tracks', folders: [cwd], tracks: ['Serach', 'Payment'] }); await s.api('session', { id: h.id, track: (await project(id)).tracks[0].id });
  await bus.refresh(); UI.editProject(S.projects.find(p => p.id === id)); UI.field('tracks').value = 'Search\nPayment'; assert.equal(await UI.submit(), ''); const p = await project(id), x = (await s.api('overview')).sessions.find(x => x.sessionId === h.id);
  assert.equal(p.tracks.find(t => t.id === x.track)?.name, 'Search', 'the session is in no track');
});

test('“Unstage all” leaves nothing staged after a rename', async () => {
  const r = repo('moved'); git(r, 'mv', 'a.txt', 'b.txt'); await panelAt(r, 'changes', /To commit \(1\)/); UI.click(UI.pbody, 'Unstage all'); await until(() => /New files/.test(UI.pbody.textContent), 'unstaged'); assert.equal(git(r, 'diff', '--cached', '--name-status'), '');
});

test('a command of another folder with a similar name is not shown as running here', async () => {
  const pkg = JSON.stringify({ scripts: { dev: 'sleep 30' } }), a = folder('app'), b = folder('app-old'); put(a + '/package.json', pkg); put(b + '/package.json', pkg); const { terms: [t] } = await s.api('commandRun', { cwd: b, key: 'npm:dev', rows: 30, cols: 100 }); made.add(t.id);
  const { adopt } = await import('../public/terms.js'); adopt(t); await panelAt(a, 'cmds', /dev/); assert.doesNotMatch(UI.pbody.textContent, /running/, '“Stop” here would stop the command in ' + path.basename(b));
});

test('past sessions of a track are not left out silently', async () => {
  const cwd = folder('long'), { id } = await s.api('projectSave', { name: 'Long', folders: [cwd], tracks: ['Design'] }), track = (await project(id)).tracks[0].id; for (let i = 1; i < 8; i++) await s.api('session', { id: claudeSession(cwd, [['user', 'Task no. ' + i]]).id, track });
  await bus.refresh(); const text = (await PAGES.project({ type: 'project', id })).textContent, seen = new Set(text.match(/Task no\. \d/g)).size; assert.ok(seen === 7 || /more|\(7\)/i.test(text), seen + ' of 7 are shown: ' + text);
});

test('the numbers under “To commit” are about what is staged', async () => {
  const r = repo('partly'); put(r + '/a.txt', 'one\ntwo\nthree\nfour\n'); git(r, 'add', '.'); put(r + '/a.txt', 'one\ntwo\nthree\nfour\nfive\nsix\n'); await panelAt(r, 'changes', /To commit \(1\).*Changed \(1\)/); assert.equal(git(r, 'diff', '--cached', '--numstat').split('\t')[0], '1');
  assert.equal(/To commit \(1\).*?a\.txt\s*(\+\d+)/.exec(UI.pbody.textContent)[1], '+1');
});

test('a scheduled task says that it follows Settings, and “Default” there means none', async () => {
  await s.api('settings', { launch: { mode: 'bypassPermissions' } }); await bus.refresh(); const run = async mode => {
    UI.editSchedule(); UI.field('prompt').value = 'Check ' + mode; UI.field('cwd').value = folder('planned'); assert.equal(UI.field('mode').children[0].textContent, 'As in Settings'); UI.field('mode').value = mode; assert.equal(await UI.submit(), '');
    const { term } = await s.api('scheduleRun', { id: S.schedules.at(-1).id }); made.add(term); return until(async () => { const t = (await s.screen(term)).replace(/\r?\n/g, ''); return t.includes('READY') && t; }, 'start'); };
  assert.match(await run(''), /bypassPermissions/); assert.doesNotMatch(await run('default'), /bypassPermissions/); await s.api('settings', { launch: {} });
});

test('“Unstage” of one renamed file takes back both names', async () => {
  const r = repo('moved-one'); git(r, 'mv', 'a.txt', 'c.txt'); await panelAt(r, 'changes', /To commit \(1\).*c\.txt/); UI.click(UI.pbody, 'Unstage'); await until(() => /New files/.test(UI.pbody.textContent), 'unstaged'); assert.equal(git(r, 'diff', '--cached', '--name-status'), '');
});

test('a script of a worktree inside the repository is not shown as running in the main folder', async () => {
  const pkg = JSON.stringify({ scripts: { dev: 'sleep 30' } }), a = folder('mono'), b = folder('mono/.claude/worktrees/x'); put(a + '/package.json', pkg); put(b + '/package.json', pkg); const { terms: [t] } = await s.api('commandRun', { cwd: b, key: 'npm:dev', rows: 30, cols: 100 }); made.add(t.id);
  const { adopt } = await import('../public/terms.js'); adopt(t); await panelAt(a, 'cmds', /dev/); assert.doesNotMatch(UI.pbody.textContent, /running/); await panelAt(b, 'cmds', /running/);
});
