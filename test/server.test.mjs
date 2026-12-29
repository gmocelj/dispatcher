import { server, folder, put, until, sleep, claudeSession, repo, git, HOME, DATA } from './helper.mjs'; import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import net from 'node:net'; import crypto from 'node:crypto';
let s; const W = folder('work'), old = claudeSession(W, [['user', 'Earlier'], ['assistant', [{ type: 'text', text: 'ok' }]]]);
before(async () => { s = await server(); }); after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const made = new Set(), open = async b => { const o = await s.api('open', { cwd: W, rows: 30, cols: 100, ...b }); made.add(o.id); return o; }, shows = (id, re, what) => until(async () => { const t = await s.screen(id); return re.test(t) && t; }, what || String(re));
test('the key is required and stays private', async () => {
  const body = '{}'; for (const h of [{}, { 'x-token': 'a'.repeat(64) }, { 'x-token': s.key().slice(1) }]) assert.equal((await s.raw('POST', '/api/overview', { headers: h, body })).code, 401);
  assert.equal((await s.raw('POST', '/api/overview', { headers: { 'x-token': s.key(), origin: 'https://evil.example' }, body })).code, 401); assert.equal(fs.statSync(path.join(DATA, 'token')).mode & 0o777, 0o600);
  for (const u of ['/', '/core.js', '/manifest.webmanifest', '/manifest.webmanifest?k=' + 'a'.repeat(64)]) assert.ok(!(await s.raw('GET', u)).text.includes(s.key()), u);
});
test('other host names are refused (DNS rebinding)', async () => { for (const host of ['evil.example', 'evil.example:' + s.port, 'localhost:1']) assert.equal((await s.raw('GET', '/', { headers: { host } })).code, 403); });
test('both meanings of localhost are taken, and the server can prove who it is', async () => {
  const code = await new Promise(ok => { const x = net.createServer(); x.on('error', e => ok(e.code)); x.listen(s.port, '::1', () => { x.close(); ok('free'); }); }); assert.notEqual(code, 'free');
  const n = 'ab'.repeat(24); assert.equal((await s.raw('GET', '/hello?n=' + n)).text, crypto.createHmac('sha256', s.key()).update('hello ' + n).digest('hex')); assert.equal((await s.raw('GET', '/hello?n=x')).code, 400);
});
test('only known files are served', async () => { for (const u of ['/server.mjs', '/../package.json', '/..%2fpackage.json', '/lib/api.mjs', '/__proto__', '/token']) assert.equal((await s.raw('GET', u)).code, 404, u); const r = await s.raw('GET', '/'); assert.match(r.headers['content-security-policy'], /default-src 'none'; script-src 'self';/); assert.equal(r.headers['x-frame-options'], 'DENY'); assert.equal((await s.raw('GET', '/api/overview')).code, 404); });
test('unknown calls and hook calls without a terminal key do nothing', async () => { for (const n of ['constructor', '__proto__', 'nothing']) await assert.rejects(s.api(n), e => e.code === 404); assert.equal((await s.raw('POST', '/hook/review', { headers: { 'x-hook-key': 'x' }, body: '{}' })).text, '{}'); assert.equal((await s.raw('POST', '/hook/review', { headers: { origin: 'https://evil.example' }, body: '{}' })).code, 403); });
test('a prompt never becomes an option', async () => { const o = await open({ mode: 'new', prompt: '--dangerously-skip-permissions' }), t = await shows(o.id, /READY/), a = JSON.parse(/ARGS (.*)/.exec(t.replace(/\r?\n(?!ARGS|READY)/g, ''))[1].replace(/\s*READY.*/, '')); assert.ok(!a.includes('--dangerously-skip-permissions'), a[0]); });
test('a terminal survives a crash of the server', async () => {
  const o = await open({ mode: 'shell' }); await s.api('input', { id: o.id, d: 'echo first-$((40+2))\n' }); await shows(o.id, /first-42/); for (const f of fs.readdirSync(DATA + '/run')) assert.equal(fs.statSync(DATA + '/run/' + f).mode & 0o077, 0, f);
  await s.kill('SIGKILL'); await s.up(); await shows(o.id, /first-42/, 'old output after restart'); await s.api('input', { id: o.id, d: 'echo second-$((50+1)); stty size\n' }); await shows(o.id, /second-51[\s\S]*30 100/);
});
test('review: accept a part, and Claude is told what was left out', async () => {
  const f = put(W + '/r.txt', Array.from({ length: 40 }, (_, i) => 'line ' + (i + 1)).join('\n') + '\n'), o = await open({ mode: 'new', prompt: 'EDIT ' + f }), r = await until(async () => (await s.api('overview')).reviews.find(r => r.term === o.id), 'review');
  assert.ok(!fs.readFileSync(f, 'utf8').includes('NEW')); assert.equal((await s.api('reviewGet', { id: r.id })).parts, 2); await s.api('reviewDecide', { id: r.id, decision: 'allow', skip: [1] });
  const t = await shows(o.id, /AFTER[\s\S]*READY/); assert.match(t.replace(/\r?\n/g, ''), /accepted only a part/); const x = fs.readFileSync(f, 'utf8'); assert.ok(x.includes('line 3 NEW\n') && x.includes('line 30\n')); await assert.rejects(s.api('reviewDecide', { id: r.id, decision: 'allow' }));
});
test('review: reject leaves the file as it was', async () => { const f = put(W + '/n.txt', 'line 3\nx\n'), o = await open({ mode: 'new', prompt: 'EDIT ' + f }), r = await until(async () => (await s.api('overview')).reviews.find(r => r.term === o.id), 'review'); await s.api('reviewDecide', { id: r.id, decision: 'deny', message: 'other name' }); assert.match((await shows(o.id, /DECISION[\s\S]*READY/)).replace(/\r?\n/g, ''), /other name/); assert.equal(fs.readFileSync(f, 'utf8'), 'line 3\nx\n'); });
test('continue in Codex as a new, linked session', async () => { await s.api('overview'); const p = await s.api('carryPreview', { id: old.id, to: 'codex' }), o = await s.api('carry', { prep: p.prep, prompt: '-c bad=1', rows: 30, cols: 100 }); made.add(o.id); const t = (await shows(o.id, /ARGS .*\]/s)).replace(/\r?\n/g, ''); assert.ok(t.includes('"resume"') && t.includes(o.sessionId) && !t.includes('"-c bad'), t); const x = (await s.api('overview')).sessions.find(x => x.sessionId === o.sessionId); assert.equal(x.from.id, old.id); });
test('another agent also gets its own worktree', async () => {
  const r = repo('shop'); put(r + '/api/x.txt', 'x\n'); git(r, 'add', '.'); git(r, 'commit', '-qm', 'second'); const other = folder('other'), p = await s.api('projectSave', { name: 'Shop', folders: [r, other], brief: '', tracks: [] });
  const o = await open({ mode: 'new', tool: 'codex', cwd: r + '/api', worktree: true, project: p.id, prompt: 'Fix the cart: žuta/../x' }); assert.match(o.cwd, /\/shop\.worktrees\/codex-fix-the-cart-zutax-[0-9a-f]{6}\/api$/);
  const t = await shows(o.id, /ARGS/); assert.ok(t.replace(/\r?\n/g, '').includes(other + '"') && !t.replace(/\r?\n/g, '').includes(r + '"'), t); assert.equal(git(r, 'branch', '--show-current').trim(), 'main'); assert.match(git(o.cwd, 'branch', '--show-current'), /^codex-fix-the-cart/);
  const row = await until(async () => (await s.api('overview')).sessions.find(x => x.term === o.id), 'session in the list'); assert.equal(row.project, p.id);
  const auto = await open({ mode: 'new', tool: 'codex', cwd: r, worktree: true }); assert.equal((await until(async () => (await s.api('overview')).sessions.find(x => x.term === auto.id), 'second session')).project, p.id, 'the project of the original folder');
  const plain = await open({ mode: 'new', tool: 'codex', cwd: r, prompt: 'x' }); assert.equal(plain.cwd, r);
  await assert.rejects(open({ mode: 'new', tool: 'codex', cwd: W, worktree: true }), /not a git repository/);
  await assert.rejects(open({ mode: 'new', tool: 'nothing', cwd: r, worktree: true })); assert.equal(git(r, 'worktree', 'list').trim().split('\n').length, 3);
});
