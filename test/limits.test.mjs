import { folder, put, claudeSession, HOME, DATA, uuid, server, until } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
// just enough of a browser for the interface part
const node = tag => ({ tag, children: [], dataset: {}, attrs: {}, hidden: false, append(...k) { this.children.push(...k.filter(x => x !== '')); }, replaceChildren(...k) { this.children = k; }, setAttribute(k, v) { this.attrs[k] = v; }, contains: () => false, focus() {}, set textContent(v) { this.children = [v]; }, get textContent() { return this.children.map(c => c.textContent ?? c).join(' '); } });
const box = node('div'), toast = node('div'), kept = new Map(); toast.hidden = true;
Object.assign(globalThis, { window: {}, location: { hash: '' }, localStorage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }, addEventListener() {}, document: { hasFocus: () => true, createElement: node, querySelector: s => ({ '#limits': box, '#toast': toast })[s] || node('x') } });
const L = await import('../lib/limits.mjs'), { getHistory } = await import('../lib/sessions.mjs'), { hookArgs } = await import('../lib/review.mjs'), ui = await import('../public/limits.js'), { S } = await import('../public/core.js');
const W = folder('work'), DIR = path.join(DATA, 'limits'), HOUR = 3600e3, now = Date.now(), sec = Math.floor(now / 1000), conf = path.join(HOME, '.claude/settings.json');
const tc = (rate_limits, ago = 0, type = 'token_count') => JSON.stringify({ timestamp: new Date(now - ago).toISOString(), type: 'event_msg', payload: { type, info: null, rate_limits } });
const win = (used_percent, window_minutes, inSec) => ({ used_percent, window_minutes, resets_at: sec + inSec });
const input = (five, week, api = 1, id = 'a'.repeat(8) + '-aaaa-4aaa-8aaa-' + 'a'.repeat(12)) => JSON.stringify({ session_id: id, cost: { total_api_duration_ms: api }, rate_limits: { ...(five && { five_hour: five }), ...(week && { seven_day: week }) } });
const cw = (used_percentage, inSec) => ({ used_percentage, resets_at: sec + inSec }), ID = 'a'.repeat(8) + '-aaaa-4aaa-8aaa-' + 'a'.repeat(12);
const draw = (line, text, shell = '/bin/sh') => spawnSync(shell, ['-c', line.command], { input: text, encoding: 'utf8' });

test('names of windows', () => { for (const [m, n] of [[300, '5 hours'], [299, '5 hours'], [10080, 'week'], [10079, 'week'], [60, '1 hour'], [1440, '1 day'], [43200, '30 days'], [15, '15 minutes']]) assert.equal(L.windowName(m), n); });
test('Codex: the last record with numbers counts', () => {
  const r = L.codexLimits([tc({ primary: win(10, 300, 900) }, 5000), tc({ limit_id: 'codex', primary: win(32.4, 300, 900), secondary: win(99.7, 10080, 9000) }, 1000), tc({ limit_id: 'codex_other', primary: win(1, 300, 900) }), tc({ limit_id: 'premium', primary: null, secondary: null }), tc(null)].join('\n'));
  assert.deepEqual(r.map(w => [w.name, w.used, w.resetsAt, w.at]), [['5 hours', 32, (sec + 900) * 1000, now - 1000], ['week', 99, (sec + 9000) * 1000, now - 1000]]);
  assert.equal(L.codexLimits(tc({ primary: { used_percent: 5, window_minutes: 300, resets_in_seconds: 60 } }))[0].resetsAt, now + 60e3);
});
test('Codex: malformed records are skipped', () => {
  const bad = ['{"token_count"', 'null "token_count"', '"token_count"', tc('text'), tc([]), tc({ primary: 5 }), tc({ primary: win('50', 300, 900) }), tc({ primary: win(-1, 300, 900) }), tc({ primary: win(5, 0, 900) }), tc({ primary: { used_percent: 5, window_minutes: 300 } }), tc({ primary: win(5, 300, 9e9) }), tc({ primary: win(5, 300, 900) }, 0, 'other'), JSON.stringify({ payload: { type: 'token_count', rate_limits: { primary: win(5, 300, 900) } } })];
  assert.deepEqual(L.codexLimits(bad.join('\n')), []); assert.equal(L.codexLimits([tc({ primary: win(7, 300, 900) }), ...bad].join('\n'))[0].used, 7);
});
test('Claude: a damaged note gives nothing', () => { for (const t of ['', '{', 'null', '[]', '{"at":"x","limits":{"five_hour":{"used":1,"resetsAt":2}}}', '{"at":1,"limits":{"five_hour":null}}', '{"at":1,"limits":5}']) assert.deepEqual(L.claudeLimits(t), []); });
test('newest wins, old is marked, past the reset is dropped', () => {
  const m = (name, minutes, used, at, resetsAt) => ({ name, minutes, used, at, resetsAt }), r = L.newest([m('week', 10080, 50, now - HOUR, now + HOUR), m('5 hours', 300, 9, now - 5000, now + HOUR), m('5 hours', 300, 7, now - 9000, now + HOUR), m('1 day', 1440, 99, now - HOUR, now - 1), m('week', 10080, 1, now + HOUR, now + 2 * HOUR), null], now);
  assert.deepEqual(r.map(w => [w.name, w.used, w.stale]), [['5 hours', 9, false], ['week', 50, true]]);
});

test('the status line prints exactly what it did, and the numbers are noted', () => {
  const own = { type: 'command', padding: 2, refreshInterval: 5, command: `in=$(cat); printf '%s|%s\\n' "$in" "it's \\$5 é"; echo more # last` }, text = input(cw(32.4, 900), cw(91, 9000)) + '\n\n';
  put(conf, JSON.stringify({ statusLine: own })); const line = L.statusLine(W); assert.equal(line.padding, 2); assert.equal(line.refreshInterval, 5);
  for (const sh of ['/bin/sh', '/bin/bash', '/bin/zsh'].filter(f => fs.existsSync(f))) { const a = draw(own, text, sh), b = draw(line, text, sh); assert.equal(b.stdout, a.stdout, sh); assert.equal(b.status, a.status); assert.equal(b.stderr, a.stderr); }
  const f = path.join(DIR, ID + '.json'), o = JSON.parse(fs.readFileSync(f, 'utf8')); assert.deepEqual(Object.keys(o), ['at', 'api', 'limits']); assert.equal(o.limits.seven_day.used, 91); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  assert.equal(draw({ command: line.command.replace(/limits-line\.mjs/, 'gone.mjs') }, text).stdout, draw(own, text).stdout, 'the input still arrives when the note taker is gone');
  put(conf, JSON.stringify({ statusLine: { type: 'command', command: 'cat | wc -c; exit 3' } })); assert.equal(draw(L.statusLine(W), text).status, 3); assert.equal(draw(L.statusLine(W), 'x'.repeat(3e5)).stdout.trim(), '300000');
  assert.equal(draw(L.statusLine(W), '{broken').status, 3);
});
test('a redraw without a new answer does not make old numbers fresh', () => {
  put(conf, '{}'); const line = L.statusLine(W), f = path.join(DIR, ID + '.json'), at = () => JSON.parse(fs.readFileSync(f, 'utf8')).at, age = () => { const o = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...o, at: 1000 })); };
  assert.equal(draw(line, input(cw(40, 900), cw(91, 9000), 5)).stdout, ''); age();
  draw(line, input(cw(40, 900), cw(91, 9000), 5)); assert.equal(at(), 1000); draw(line, input(null, cw(91, 9000), 5)); assert.equal(at(), 1000, 'a window that only ended');
  draw(line, input(cw(40, 900), cw(91, 9000), 6)); assert.ok(at() > 1000); draw(line, input(cw(1, 900), null, 7, '../../x')); assert.deepEqual(fs.readdirSync(DIR), [ID + '.json']);
});
test('the status line is left alone when it is not clear what to keep', () => {
  for (const t of ['{', '5', JSON.stringify({ statusLine: { type: 'other' } }), JSON.stringify({ statusLine: { type: 'command', command: '' } }), JSON.stringify({ statusLine: { type: 'command', command: 'echo a \\' } })]) { put(conf, t); assert.equal(L.statusLine(W), null, t); }
  put(conf, '{}'); const p = folder('work/repo'), sub = folder('work/repo/sub'), s = path.join(p, '.claude/settings.json'); assert.ok(L.statusLine(sub)); put(s, JSON.stringify({ statusLine: { type: 'command', command: 'touch ' + HOME + '/ran' } })); assert.equal(L.statusLine(p), null); assert.equal(L.statusLine(sub), null); put(s, '{'); assert.equal(L.statusLine(p), null); assert.ok(L.statusLine(W)); assert.ok(L.statusLine(HOME));
  assert.deepEqual(hookArgs(null, false), []); const a = JSON.parse(hookArgs({ type: 'command', command: 'x' })[1]); assert.deepEqual(Object.keys(a), ['statusLine', 'hooks']); assert.deepEqual(Object.keys(JSON.parse(hookArgs()[1])), ['hooks']); assert.deepEqual(Object.keys(JSON.parse(hookArgs({}, false)[1])), ['statusLine']);
});

test('all sources together, and in the overview', async () => {
  const X = uuid(); put(path.join(HOME, '.codex/sessions/2026/01/02/rollout-2026-01-02T00-00-00-' + X + '.jsonl'), [{ type: 'session_meta', payload: { id: X, cwd: W } }, { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ text: 'Fix' }] } }].map(o => JSON.stringify(o)).join('\n') + '\n' + tc({ primary: win(85, 300, 900) }, 2 * HOUR) + '\n');
  put(path.join(DIR, ID + '.json'), JSON.stringify({ at: now - 2 * HOUR, api: 1, limits: { five_hour: { used: 60, resetsAt: sec + 900 }, seven_day: { used: 91, resetsAt: sec + 9000 } } })); put(path.join(DIR, 'bad.json'), '{'); const old = put(path.join(DIR, 'old.json'), '{}'); fs.utimesSync(old, sec - 9 * 86400, sec - 9 * 86400);
  claudeSession(W, [['user', 'Go'], ['assistant', [{ type: 'text', text: 'Limit' }], { isApiErrorMessage: true, error: 'rate_limit', quotaLimits: { rateLimitType: 'five_hour', resetsAt: sec + 900 } }]]);
  claudeSession(W, [['user', 'Go'], ['assistant', [{ type: 'text', text: 'Limit' }], { isApiErrorMessage: true, error: 'rate_limit', quotaLimits: { rateLimitType: 'unknown', resetsAt: 'x' } }]]);
  const want = [['claude', [['5 hours', 100, false], ['week', 91, true]]], ['codex', [['5 hours', 85, true]]]], brief = l => l.map(a => [a.agent, a.windows.map(w => [w.name, w.used, w.stale])]);
  const all = [...(await getHistory()).values()]; assert.deepEqual(brief(await L.limits(all)), want); assert.deepEqual(brief(await L.limits(all)), want, 'from the cache'); assert.ok(!fs.existsSync(old));
  assert.deepEqual(await L.limits(all, now + 8 * HOUR), []);
  put(path.join(DIR, ID + '.json'), JSON.stringify({ at: now - 2 * HOUR, api: 1, limits: { seven_day: { used: 91, resetsAt: sec + 9000 } } }));
  const s = await server(); try {
    assert.deepEqual(brief((await s.api('overview')).limits), want);
    const o = await s.api('open', { mode: 'new', cwd: W, rows: 30, cols: 300 }), t = (await until(async () => { const t = await s.screen(o.id); return /READY/.test(t) && t; }, 'start')).replace(/\r?\n/g, ''); assert.match(t, /statusLine/); assert.match(t, /PermissionRequest/); await s.api('close', { id: o.id });
  } finally { await s.kill('SIGTERM'); }
});

const at = (agent, used, resetsAt = now + HOUR, more) => ({ agent, windows: [{ name: '5 hours', used, resetsAt, at: now, stale: false, ...more }] });
test('one warning per window and level', () => {
  let r = ui.due([at('claude', 79)], {}, now); assert.equal(r.say.length, 0); r = ui.due([at('claude', 80)], r.keep, now); assert.equal(r.say[0].level, 80);
  assert.equal(ui.due([at('claude', 90, now + HOUR + 2000)], r.keep, now).say.length, 0); assert.equal(ui.due([at('codex', 90)], r.keep, now).say.length, 1);
  r = ui.due([at('claude', 96)], r.keep, now); assert.equal(r.say[0].level, 95); assert.equal(ui.due([at('claude', 100)], r.keep, now).say.length, 0); assert.equal(ui.due([at('claude', 81)], r.keep, now).say.length, 0);
  assert.equal(ui.due([at('claude', 82, now + 6 * HOUR)], r.keep, now).say.length, 1); assert.deepEqual(ui.due([], r.keep, now + 2 * HOUR).keep, {});
});
test('what is shown and said', t => {
  t.mock.method(globalThis, 'setTimeout', () => 0);
  S.limits = [{ agent: 'claude', windows: [{ name: '5 hours', used: 32, resetsAt: now + HOUR, at: now, stale: false }, { name: 'week', used: 91, resetsAt: now + HOUR, at: now - 3 * HOUR, stale: true }] }]; ui.renderLimits(); const b = box.children[0];
  assert.equal(b.textContent, 'Claude 5 h 32% week 91% high 3 h ago'); assert.match(b.attrs['aria-label'], /^Claude\. 5 hours: 32% used, renews .+, measured just now\. Week: 91% used/); assert.equal(b.title.split('\n').length, 3); assert.equal(box.hidden, false);
  ui.warnLimits(); assert.match(toast.textContent, /^Claude, weekly limit: 91% used, renews .+ Measured 3 h ago\./); toast.hidden = true; toast.textContent = ''; ui.warnLimits(); assert.equal(toast.textContent, '', 'not again after a reload');
  S.limits = [at('codex', 100)]; ui.warnLimits(); assert.match(toast.textContent, /^Codex, 5-hour limit: used up/); S.limits = []; ui.renderLimits(); assert.equal(box.hidden, true);
});
