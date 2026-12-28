// Your organisation: projects, tasks and session labels. One JSON file in ~/.dispatcher.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { inside } from './util.mjs';

export const DATA = process.env.DISPATCHER_DATA || path.join(os.homedir(), '.dispatcher');
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const FILE = path.join(DATA, 'data.json');

const empty = () => ({ projects: [], sessions: {}, open: [], schedules: [], templates: [], worktreeSetup: {}, settings: {} });
function load() {
  if (!fs.existsSync(FILE)) return empty();
  try {
    const o = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!Array.isArray(o.projects) || typeof o.sessions !== 'object') throw new Error('format');
    return { ...empty(), ...o };
  } catch {
    // a damaged file is kept aside, never overwritten
    const keep = FILE + '.ostecen-' + Date.now();
    fs.renameSync(FILE, keep); console.error('data.json is not readable, it was saved as ' + keep);
    return empty();
  }
}
export const db = load();
export function save() { // first a temporary file, then a swap: an interruption in the middle of writing does not damage the data
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

// a project chosen by hand comes first, otherwise the one whose folder contains the session most closely
export function projectOf(sessionId, cwd) {
  const m = db.sessions[sessionId];
  if (m && 'project' in m) return db.projects.some(p => p.id === m.project) ? m.project : null;
  let best = null, len = -1;
  if (cwd) for (const p of db.projects) for (const f of p.folders) if (f.length > len && inside(cwd, f)) { best = p.id; len = f.length; }
  return best;
}
