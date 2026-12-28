// Startup questions about trust, read from the screen. Drawn the way the agents draw: gaps are cursor moves, frames have borders.
import { server, folder, put, until, sleep, HOME, ROOT } from './helper.mjs'; import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { screen, trustQuestion, asksTrust, answers } from '../lib/asks.mjs';
const E = '\x1b[', gaps = s => s.replace(/(\S) (?=\S)/g, '$1' + E + '1C'), lines = (...l) => l.map(gaps).join('\r\n') + '\r\n';
const box = (...l) => lines('╭' + '─'.repeat(70) + '╮', ...l.map(s => '│ ' + s + E + '72G│'), '╰' + '─'.repeat(70) + '╯'), wipe = n => (E + '1A' + E + '2K').repeat(n) + E + 'G';
const at = (r, c, s) => E + r + ';' + c + 'H' + s, bold = s => E + '1m' + s + E + '22m', blue = s => E + '38;5;75m' + s + E + '39m';
const ASK = {
  claude: E + '?25l' + E + '?2004h' + lines('─'.repeat(100), blue(' Adding a new directory:'), '', ' ' + bold('/work/other'), '', ' Is this a directory you created or one you trust?', '', ' ' + blue('❯ No, exit'), '   Yes, add it', '', E + '2m enter to confirm · esc to exit' + E + '22m'),
  'claude, new folder': lines(' /work/new', '', ' Is this a project you created or one you trust?', '', ' ❯ 1. Yes, I trust this folder', '   2. No, exit', '', ' enter to confirm · esc to exit'),
  codex: E + '?1049h' + E + '2J' + at(2, 3, bold('Folder') + at(2, 10, 'access')) + at(4, 3, '/work/new') + at(6, 3, 'Trust') + at(6, 9, 'this') + at(6, 14, 'folder?') + at(8, 1, blue('› 1. Trust and continue')) + at(9, 3, '2. Back to Agent Command Center') + at(11, 3, 'enter continue · esc back'),
  copilot: box(bold('Confirm folder trust'), '', '/work/new', '', 'Do you trust the files in this folder?', '', blue('❯ 1. Yes'), '  2. Yes, and remember this folder for future sessions', '  3. No (Esc)', '', '↑↓ to navigate · Enter to select · Esc to cancel'),
  agy: lines('/work/new', '', 'Do you trust the contents of this project?', '', blue('> Yes, I trust this folder'), '  No, exit'),
};
const INPUT = lines('─'.repeat(100), '❯ ', '─'.repeat(100), '  ? for shortcuts');
const term = (out, o = {}) => ({ created: 1000, exit: null, chunks: [Buffer.from(out)], size: Buffer.byteLength(out), lastOut: 2000, answered: 0, rows: 40, cols: 120, ...o }), sees = (out, o, h = null) => asksTrust(term(out, o), h, 9000);

for (const [name, out] of Object.entries(ASK)) {
  test(name + ': the question is seen', () => { assert.ok(sees(out)); assert.ok(sees('\x1b]0;agent\x07' + lines('Welcome', '', 'Starting') + out)); });
  test(name + ': also in a narrow window and after it is drawn again', () => { assert.ok(sees(out, { cols: 74 })); assert.ok(sees(out + E + '2J' + E + '3J' + E + 'H' + out)); });
  test(name + ': not after the answer', () => {
    assert.ok(!sees(out + E + '2J' + E + 'H' + INPUT), 'cleared'); assert.ok(!sees(out + E + '?1049l' + E + 'H' + E + 'J'), 'other screen, nothing drawn yet');
    assert.ok(!sees(out + '\r\n' + lines('Welcome back') + INPUT), 'the question stays above'); assert.ok(!sees(out, { answered: 2001 }), 'answered, not redrawn yet');
  });
  test(name + ': not when the words are part of a conversation', () => {
    assert.ok(!sees(lines('❯ what does it ask at the start?', '', '⏺ It shows this:', '') + out.replace(E + '?1049h' + E + '2J', '') + '\r\n' + INPUT)); assert.ok(!sees(out, {}, { updated: 1500 }), 'a record since the start');
    assert.ok(sees(out, {}, { updated: 500 }), 'an older record: the session was reopened');
  });
}
test('an erased question is gone even when nothing follows', () => { assert.ok(!sees(ASK.claude + wipe(11))); assert.ok(sees(ASK.claude + wipe(11) + ASK.claude)); });
test('moving the choice changes only two cells and it still waits', () => assert.ok(sees(ASK.claude + E + '4A' + E + '2G ' + E + '1B' + E + '2G❯' + E + '3B\r')));
test('a question wrapped by a very narrow window is seen', () => assert.ok(sees(lines(' Is this a directory you', ' created or one you trust?', '', ' ❯ No, exit', '   Yes, add it', '', ' enter to confirm · esc', ' to exit'), { cols: 40 })));
test('the question without answers, answers without the question, and half of it are not enough', () => {
  for (const s of [lines('Do you trust the files in this folder?'), lines('❯ 1. Yes', '  3. No (Esc)'), lines('Do you trust the files in this folder?', '❯ 1. Yes'), lines('Do you want to edit a.txt?', '❯ 1. Yes', '  2. No'), lines('Do you trust the files in this folder?', '  1. Yes', '  3. No (Esc)')]) assert.ok(!sees(s), s);
});
test('source files that contain the words do not count', () => { for (const f of ['test/asks.test.mjs', 'lib/asks.mjs', 'test/bin/claude', 'test/bin/codex']) { const L = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n'); for (let i = 1; i <= L.length; i++) assert.ok(!trustQuestion(screen(L.slice(0, i).join('\r\n'), 40, 120)), f + ':' + i); } });
test('a screen that is still being drawn waits a moment, and once the conversation begins the start is over', () => {
  const t = term(ASK.codex); assert.ok(!asksTrust(t, null, 2100)); assert.ok(asksTrust(t, null, 2700)); t.lastOut = 2800; assert.ok(asksTrust(t, null, 2801), 'no blinking while it is drawn again');
  assert.ok(!asksTrust(t, { updated: 1500 }, 9000)); assert.ok(!asksTrust(t, null, 9000), '/clear starts a new record, not a new start');
});
test('answers of the terminal itself and arrow keys are not an answer', () => { for (const s of [E + '?1;2c', E + 'I', E + 'O', E + '12;5R', '\x1b]11;rgb:1515/1e1e/1d1d\x1b\\', '\x1bP>|xterm.js(5.5.0)\x1b\\', E + 'A', '\x1bOB', '']) assert.ok(!answers(s), JSON.stringify(s)); for (const s of ['\r', '1', '\x1b', '\x03', E + 'B\r']) assert.ok(answers(s), JSON.stringify(s)); });
test('the small screen: wrapping, scrolling, regions, inserting and deleting', () => {
  const s = (t, r = 3, c = 5) => screen(t, r, c).map(l => l.trimEnd()); assert.deepEqual(s('abcdefg'), ['abcde', 'fg', '']); assert.deepEqual(s('abcde\r\nf'), ['abcde', 'f', '']); assert.deepEqual(s('1\r\n2\r\n3\r\n4'), ['2', '3', '4']);
  assert.deepEqual(s('1\r\n2\r\n3' + E + '1;2r' + E + '2;1H\nx'), ['2', 'x', '3']); assert.deepEqual(s('1\r\n2\r\n3' + E + '2;1H' + E + 'L'), ['1', '', '2']); assert.deepEqual(s('1\r\n2\r\n3' + E + '1;1H' + E + 'M'), ['2', '3', '']); assert.deepEqual(s('abcd' + E + '2G' + E + '2P'), ['ad', '', '']); assert.deepEqual(s('ab' + E + '9;99Hz' + E + '99999999X'), ['ab', '', '']);
  assert.deepEqual(s('main' + E + '?1049h' + E + 'Hother' + E + '?1049l'), ['main', '', '']); assert.deepEqual(s('a\x1b(Bb\x1b]0;title\x07c'), ['abc', '', '']);
});
test('a full buffer is not read, and an unchanged screen is read once', () => {
  const big = term(ASK.claude, { size: 2 << 20 }); assert.ok(!asksTrust(big, null, 9000)); const t = term(ASK.claude); let n = 0; const c = t.chunks; Object.defineProperty(t, 'chunks', { get() { n++; return c; } }); for (let i = 0; i < 50; i++) assert.ok(asksTrust(t, null, 9000)); assert.equal(n, 1);
});

let s; const made = [], W = folder('work'); before(async () => { s = await server(); }); after(async () => { for (const id of made) await s.api('close', { id }).catch(() => {}); await sleep(300); await s.kill('SIGTERM'); });
const open = async b => { const o = await s.api('open', { mode: 'new', cwd: W, prompt: 'TRUST', rows: 30, cols: 100, ...b }); made.push(o.id); return o; }, row = async id => (await s.api('overview')).sessions.find(x => x.term === id), waits = id => until(async () => { const x = await row(id); return x?.group === 'waiting' && x; }, 'waiting');
// what `claude agents` says about it: open and idle
const idleInAgents = async o => { await until(async () => /esc/.test(await s.screen(o.id)), 'question'); put(path.join(HOME, 'agents.json'), JSON.stringify([{ sessionId: o.sessionId, pid: +fs.readFileSync(path.join(HOME, 'trust.pid'), 'utf8'), cwd: W, kind: 'interactive', status: 'idle', startedAt: Date.now() }])); await sleep(1600); };
test('Claude at the question waits although it reports idle, also after a restart, until it is answered', async () => {
  const o = await open({}); await idleInAgents(o); const x = await waits(o.id); assert.equal(x.waitingFor, 'folder trust'); assert.equal(x.sessionId, o.sessionId);
  await s.api('input', { id: o.id, d: E + 'B' }); await sleep(300); assert.equal((await row(o.id)).group, 'waiting'); await s.api('resize', { id: o.id, rows: 31, cols: 90 }); assert.equal((await waits(o.id)).group, 'waiting');
  await s.kill('SIGKILL'); await s.up(); await waits(o.id); assert.doesNotMatch(await s.screen(o.id), /Trusted/, 'nobody answered it');
  await s.api('input', { id: o.id, d: '\r' }); assert.notEqual((await row(o.id)).group, 'waiting'); await until(async () => /READY/.test(await s.screen(o.id)), 'answer'); await sleep(900); const y = await row(o.id); assert.equal(y.group, 'idle'); assert.equal(y.waitingFor, null);
});
test('Codex at the question waits without a record; a normal start does not', async () => {
  const o = await open({ tool: 'codex' }), n = await open({ prompt: 'Do you trust the files in this folder?' }); const x = await waits(o.id); assert.equal(x.tool, 'codex'); assert.equal(x.waitingFor, 'folder trust'); assert.equal((await row(n.id)).group, 'idle');
  await s.api('input', { id: o.id, d: '1' }); await until(async () => /Ask Codex/.test(await s.screen(o.id)), 'answer'); await sleep(900); assert.equal((await row(o.id)).group, 'idle');
});
test('a question typed for an open session is refused while it asks', async () => {
  const o = await open({}); await idleInAgents(o);
  await assert.rejects(s.api('research', { id: o.id, question: 'x' }), /waiting for your answer/); assert.doesNotMatch(await s.screen(o.id), /Trusted/);
});
