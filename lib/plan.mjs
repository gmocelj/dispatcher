// Project plan: a plain Markdown file. Headings are phases, checkboxes are their items.
// Claude ticks items in the file while it works, so progress is read from there.
import fs from 'node:fs';
import path from 'node:path';
import { Bad, inside } from './util.mjs';

export function parse(text) {
  const phases = [], seen = new Map(); let title = '', cur = null, fence = null;
  text.split('\n').forEach((raw, i) => {
    const l = raw.replace(/\r$/, ''), f = /^\s*(```+|~~~+)/.exec(l);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; return; }
    if (fence) return;
    const h = /^(#{1,6})\s+(.+?)\s*#*$/.exec(l); if (h) { title = h[2]; cur = null; return; }
    const m = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(l); if (!m) return;
    if (!cur) { const t = title || 'Tasks', n = (seen.get(t) || 0) + 1; seen.set(t, n); phases.push(cur = { key: n > 1 ? t + ' #' + n : t, title: t, items: [] }); }
    cur.items.push({ line: i, text: m[3], done: m[2] !== ' ', depth: Math.min(4, Math.floor(m[1].replace(/\t/g, '  ').length / 2)) });
  });
  return phases;
}
const count = phases => { const all = phases.flatMap(p => p.items); return { done: all.filter(i => i.done).length, total: all.length }; };
const cache = new Map();
export function load(file) { // null when there is no such file
  const st = file && fs.statSync(file, { throwIfNoEntry: false }); if (!st?.isFile() || st.size > 2e6) return null;
  const key = st.mtimeMs + ':' + st.size, hit = cache.get(file); if (hit?.key === key) return hit.v;
  const phases = parse(fs.readFileSync(file, 'utf8')), v = { phases, ...count(phases) }; cache.set(file, { key, v }); return v;
}
// the plan must be a Markdown file inside one of the project folders, also after following links
export function locate(p, file, { create = false } = {}) {
  if (!p.folders.length) throw new Bad('The project has no folder. Add one under “Edit” first.');
  const abs = path.resolve(p.folders[0], String(file || '').trim() || 'PLAN.md'); if (!/\.(md|markdown)$/i.test(abs)) throw new Bad('The plan must be a .md file.');
  const dir = path.dirname(abs); if (!fs.existsSync(dir)) throw new Bad('The folder does not exist: ' + dir);
  const st = fs.statSync(abs, { throwIfNoEntry: false }); if (!st && !create) throw new Bad('The file does not exist: ' + abs); if (st && !st.isFile()) throw new Bad('This is not a file.');
  const real = st ? fs.realpathSync(abs) : path.join(fs.realpathSync(dir), path.basename(abs));
  if (!p.folders.some(f => fs.existsSync(f) && inside(real, fs.realpathSync(f)))) throw new Bad('The plan must be in one of the project folders.');
  return abs;
}
export function tick(file, b) { // checked against the text, because Claude may have changed the file meanwhile
  const L = fs.readFileSync(file, 'utf8').split('\n'), items = parse(L.join('\n')).flatMap(p => p.items), same = items.filter(i => i.text === b.text), it = same.find(i => i.line === b.line) || (same.length === 1 ? same[0] : null);
  if (!it) throw new Bad('The plan has changed in the meantime. Look at it again.');
  L[it.line] = L[it.line].replace(/\[[ xX]\]/, b.done ? '[x]' : '[ ]');
  const tmp = path.join(path.dirname(file), '.' + path.basename(file) + '.tmp-' + process.pid), mode = fs.statSync(file).mode; fs.writeFileSync(tmp, L.join('\n'), { mode }); fs.renameSync(tmp, fs.realpathSync(file));
}
export const phasePrompt = (file, ph) => `Work on the phase “${ph.title}” from the plan ${file}.\n\nOpen items:\n${ph.items.filter(i => !i.done).map(i => '- ' + i.text).join('\n')}\n\nFirst read the whole plan. Work only on this phase, because other sessions may be working on the others. As soon as you finish and check an item, mark it with [x] in that same file, and do not change other parts of the plan. At the end briefly say what is done and what is left.`;
export const makePrompt = (file, goal) => `Make a work plan and write it to the file ${file}. Do not implement anything yet.\n\nGoal:\n${goal}\n\nFirst look through the project. Split the work into phases that separate sessions can do, if possible in parallel and without changing the same files. Write it in the language of the goal. The format is Markdown: every phase is a heading “## Phase name”, below it a short description and what it depends on, then items like “- [ ] what to do and how it is checked”.`;
export const TEMPLATE = name => `# ${name}\n\n## Phase 1\n\n- [ ] First item\n\n## Phase 2\n\n- [ ] First item\n`;
