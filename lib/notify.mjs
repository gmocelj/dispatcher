// Notifications from the server while no window is open; an open window sends its own.
// They go through osascript, so nothing has to be installed. macOS shows them under the name Script Editor.
// The ones that open Dispatcher on a click are in clicks.mjs.
import path from 'node:path';
import { spawn } from 'node:child_process';

// NO_OPEN without the service: tests and the demo, which must not disturb the desktop
export const can = process.platform === 'darwin' && (!!process.env.DISPATCHER_SERVICE || !process.env.NO_OPEN);
const quote = s => '"' + String(s).replace(/[\0-\x1f\x7f]+/g, ' ').slice(0, 300).replace(/[\\"]/g, '\\$&') + '"';
export const script = (title, body) => 'display notification ' + quote(body) + ' with title ' + quote(title);
// through stdin, because arguments are visible to other users of this computer
export function send(title, body) {
  if (!can) return Promise.resolve(false);
  return new Promise(ok => { const p = spawn('/usr/bin/osascript', ['-'], { stdio: ['pipe', 'ignore', 'ignore'], timeout: 10000 }); p.on('error', () => ok(false)); p.stdin.on('error', () => {}); p.on('close', c => ok(c === 0)); p.stdin.end(script(title, body)); });
}

export const groups = sessions => new Map(sessions.map(s => [s.key, s.group]));
// what changed since the last look: a session that waits, or one that has finished
export function news(prev, sessions) {
  return sessions.flatMap(s => {
    const was = prev.get(s.key), done = was === 'busy' && s.group === 'idle'; if (!done && (s.group !== 'waiting' || was === 'waiting')) return [];
    return [{ key: s.key, title: path.basename(s.cwd || '') + (done ? s.limit ? ': stopped, the limit is used up' : ': done' : ': waiting for you'), body: s.title }];
  });
}

// look: the overview; away: no window is connected; on: the setting. Returns one step, called by a timer.
export function watcher({ look, away, on, send: out = send, grace = 8000, now = Date.now }) {
  let prev = null, told = null, since = 0, next = 0;
  return async function step() {
    if (!on() || !away()) { prev = told = null; since = 0; next = 0; return; }
    since ||= now(); if (now() < next) return;
    const { sessions, notes = [], error } = await look(); if (!away()) return; // a window came back in the meantime
    // with an error the state of sessions is not known, so they cannot be compared; notes do not depend on it
    const list = [...(prev && !error ? news(prev, sessions) : []), ...(told ? notes.filter(n => !told.has(n.id)).map(n => ({ title: 'Dispatcher', body: n.text })) : [])];
    // a reload also disconnects the window for a moment, and then the window reports it itself
    if (list.length && now() - since < grace) return;
    told = new Set(notes.map(n => n.id)); if (!error) { prev = groups(sessions); next = now() + (sessions.some(s => s.group !== 'past') ? 0 : 20000); }
    for (const n of list.slice(0, 3)) await out(n.title, n.body, n.key);
    if (list.length > 3) await out('Dispatcher', 'More sessions need you or are done: ' + (list.length - 3));
  };
}
