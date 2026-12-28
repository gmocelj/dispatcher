// Stand-in for claude, codex, copilot and npm in the demo. It draws a session from ~/.demo/sessions.json, answers with a
// fixed sentence, and speaks just enough of each program for Dispatcher: the list of sessions, the review hook, the import.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawn } from 'node:child_process';

const [tool, ...args] = process.argv.slice(2), HOME = process.env.HOME, DIR = path.join(HOME, '.demo'), LIVE = path.join(DIR, 'live');
const json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

if (tool === 'npm') { console.log(`\n> ${args.join(' ')}\n\nThis is a demo, so the command does not really run.`); if (/dev|start/.test(args[1])) { console.log('Listening on http://localhost:3000'); process.stdin.resume(); } else process.exit(); }
else if (tool === 'claude' && args[0] === 'agents') { console.log(JSON.stringify(fs.readdirSync(LIVE).map(f => json(path.join(LIVE, f))).filter(a => a && alive(a.pid)).sort((a, b) => a.startedAt - b.startedAt))); process.exit(); }
else if (args.includes('--help')) { console.log('Demo stand-in'); process.exit(); }
else if (args[0] === 'app-server') importer();
else session();

function importer() { // the import part of the Codex app-server protocol
  const say = o => console.log(JSON.stringify(o));
  readline.createInterface({ input: process.stdin }).on('line', l => {
    const m = JSON.parse(l); if (m.method === 'initialize') say({ id: m.id, result: {} }); if (m.method !== 'externalAgentConfig/import') return;
    const s = m.params.migrationItems[0].details.sessions[0], id = crypto.randomUUID(), at = new Date().toISOString(), dir = path.join(process.env.CODEX_HOME, 'sessions', ...at.slice(0, 10).split('-'));
    const said = fs.readFileSync(s.path, 'utf8').trim().split('\n').map(x => JSON.parse(x)).filter(x => x.message).map(({ message: { role, content: c } }) => ({ timestamp: at, type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text: typeof c === 'string' ? c : c[0].text }] } }));
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `rollout-${at.slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`), [{ timestamp: at, type: 'session_meta', payload: { id, cwd: s.cwd, originator: 'codex_cli' } }, ...said].map(x => JSON.stringify(x)).join('\n') + '\n');
    say({ id: m.id, result: { importId: 'demo' } }); say({ method: 'externalAgentConfig/import/completed', params: { itemTypeResults: [{ itemType: 'SESSIONS', successes: [{ target: id }], failures: [] }] } });
  });
}

function session() {
  const flag = n => { const i = args.findIndex(a => a === n || a.startsWith(n + '=')); return i < 0 ? '' : args[i] === n ? args[i + 1] : args[i].slice(n.length + 1); };
  const id = tool === 'codex' ? (args[0] === 'resume' ? args[1] : '') : flag('--session-id') || flag('--resume'), known = json(path.join(DIR, 'sessions.json'))?.[id], s = known || { screen: [] };
  const prompt = tool === 'claude' && args[0] && !args[0].startsWith('--') ? args[0] : flag('-i') || (tool === 'codex' && args[0] !== 'resume' ? args.at(-1) : '') || '';
  const me = path.join(LIVE, process.pid + '.json'), started = Date.now(); let status = s.status || 'idle', text = '', busyAt = Date.now() - (s.seconds || 0) * 1000, timer;
  const register = () => { if (tool === 'claude') { fs.writeFileSync(path.join(DIR, process.pid + '.tmp'), JSON.stringify({ pid: process.pid, sessionId: id, cwd: process.cwd(), kind: 'interactive', status, waitingFor: status === 'waiting' ? s.waitingFor || 'permission prompt' : null, startedAt: started })); fs.renameSync(path.join(DIR, process.pid + '.tmp'), me); } };
  const bye = () => { fs.rmSync(me, { force: true }); process.stdout.write('\x1b[?2004l\r\n'); process.exit(); };
  const c = (n, t) => `\x1b[${n}m${t}\x1b[0m`, COLOR = { claude: '38;5;173', codex: '38;5;80', copilot: '38;5;141' }[tool], out = t => process.stdout.write(t);
  const wrap = (t, w) => t.split('\n').flatMap(l => { const L = []; let a = null; for (const x of l.split(' ')) { if (a && a.length + 1 + x.length > w) { L.push(a); a = x; } else a = a === null ? x : a + ' ' + x; } return [...L, a]; });
  const KIND = { you: ['>', '1', '1'], say: ['●', '0', '0'], tool: ['●', '32', '1'], out: ['  └', '2', '2'], add: ['     ', '0', '32'], del: ['     ', '0', '31'], ask: ['?', '33', '1'], pick: [' ', '0', '0'] };
  const spin = () => { const n = Math.floor(Date.now() / 250); return status === 'busy' ? c(COLOR, '·•●•'[n % 4] + ' Working') + c(2, ` (${Math.floor((Date.now() - busyAt) / 1000)}s, esc to interrupt)`) : ''; };
  let row = 1;
  function draw() {
    const W = process.stdout.columns || 100, H = process.stdout.rows || 30, L = [c(2, `${process.cwd().replace(HOME, '~')}  (demo)`), ''];
    s.screen.forEach(([k, t], i) => { const [mark, a, b] = KIND[k], pad = ' '.repeat(mark.length + 1); if (i && !['out', 'add', 'del', 'pick'].includes(k)) L.push(''); wrap(t, Math.min(W - pad.length - 2, 110)).forEach((l, j) => L.push((j ? pad : c(a, mark) + ' ') + c(b, l))); });
    const show = [...L.slice(0, 1), ...L.slice(1).slice(-(H - 6))]; row = show.length + 2; const line = c(2, '─'.repeat(Math.max(1, W - 2)));
    out('\x1b[?25l\x1b[H' + [...show, '', spin(), line, c(COLOR, '> ') + text.slice(-(W - 6)), line].map(l => l + '\x1b[K').join('\r\n') + `\x1b[J\x1b[${row + 2};${3 + Math.min(text.length, W - 6)}H\x1b[?25h`);
  }
  const push = (...x) => { s.screen.push(...x); draw(); }, set = v => { if (v === 'busy') busyAt = Date.now(); status = v; register(); draw(); };
  const record = L => { if (s.record) fs.appendFileSync(s.record, L.map(o => JSON.stringify({ timestamp: new Date().toISOString(), ...o })).join('\n') + '\n'); };
  const done = () => { if (tool === 'codex') record([{ type: 'event_msg', payload: { type: 'task_complete' } }]); if (tool === 'copilot') record([{ type: 'permission.completed', data: {} }, { type: 'assistant.turn_end', data: {} }]); set('idle'); };
  function answer(t) { push(['you', t]); set('busy'); clearTimeout(timer); timer = setTimeout(() => { s.screen.push(['say', 'This is a demo with invented data. No agent is running, so nothing was sent and nothing will be changed.']); done(); }, 1200); }
  const accept = () => { s.screen = s.screen.filter(x => x[0] !== 'ask' && x[0] !== 'pick'); s.screen.push(...(s.after || [])); done(); };

  const hooks = tool === 'claude' && flag('--settings') ? JSON.parse(flag('--settings')).hooks : null;
  const hook = (event, p) => new Promise(ok => { const h = hooks[event][0].hooks[0], x = spawn(h.command, h.args, { stdio: ['pipe', 'pipe', 'ignore'] }); let o = ''; x.stdout.on('data', d => { o += d; }); x.on('close', () => { try { ok(JSON.parse(o)); } catch { ok({}); } }); x.stdin.end(JSON.stringify(p)); });
  async function review() {
    const { file, content } = s.edit, input = { file_path: file, content }, d = (await hook('PermissionRequest', { tool_name: 'Write', tool_input: input })).hookSpecificOutput?.decision;
    if (d?.behavior === 'allow') { const i = d.updatedInput || input; fs.writeFileSync(file, i.content); await hook('PostToolUse', { tool_name: 'Write', tool_input: i }); accept(); }
    else if (d) { s.screen = s.screen.filter(x => x[0] !== 'ask' && x[0] !== 'pick'); s.screen.push(['say', d.message]); done(); }
  }

  for (const x of ['SIGHUP', 'SIGTERM', 'SIGINT']) process.on(x, bye);
  process.stdin.setRawMode?.(true); process.stdin.setEncoding('utf8'); out('\x1b[2J\x1b[?2004h'); process.stdout.on('resize', draw);
  process.stdin.on('data', d => {
    for (const k of d.replace(/\x1b\[20[01]~/g, '').replace(/\x1b\r/g, ' ').match(/\x1b(?:\[[\d;?]*[ -/]*[@-~]|.)?|[^\x1b]/gsu) || []) {
      if (k === '\x03' || k === '\x04') { if (!text) return bye(); text = ''; }
      else if (k === '\x7f') text = text.slice(0, -1);
      else if (k === '\r') { const t = text.trim(); text = ''; if (t === '/exit') return bye(); if (status === 'waiting') { if (s.edit) fs.writeFileSync(s.edit.file, s.edit.content); accept(); } else if (t) answer(t); }
      else if (k >= ' ' && k[0] !== '\x1b') text += k;
    }
    draw();
  });
  if (!known && !prompt) s.screen.push(['say', id ? 'The conversation is open. Write what to do next.' : 'Write what to do.']);
  if (s.record && status !== 'idle') { const now = new Date(); fs.utimesSync(s.record, now, now); }
  register(); draw(); if (s.edit && hooks) review(); if (prompt) answer(prompt);
  setInterval(() => { if (status === 'busy') out(`\x1b7\x1b[${row};1H${spin()}\x1b[K\x1b8`); }, 500);
}
