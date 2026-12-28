// Tvoja organizacija: projekti, zadaci i oznake sesija. Jedan JSON fajl u ~/.dispecer.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { inside } from './util.mjs';

export const DATA = process.env.DISPECER_DATA || path.join(os.homedir(), '.dispecer');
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
    // osteceni fajl se cuva sa strane, nikad se ne prepisuje
    const keep = FILE + '.ostecen-' + Date.now();
    fs.renameSync(FILE, keep); console.error('data.json nije čitljiv, sačuvan je kao ' + keep);
    return empty();
  }
}
export const db = load();
export function save() { // prvo privremeni fajl, pa zamena: prekid usred upisa ne kvari podatke
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

// rucno odabran projekat ima prednost, inace onaj ciji folder najblize sadrzi sesiju
export function projectOf(sessionId, cwd) {
  const m = db.sessions[sessionId];
  if (m && 'project' in m) return db.projects.some(p => p.id === m.project) ? m.project : null;
  let best = null, len = -1;
  if (cwd) for (const p of db.projects) for (const f of p.folders) if (f.length > len && inside(cwd, f)) { best = p.id; len = f.length; }
  return best;
}
