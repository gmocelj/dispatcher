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
    if (!cur) { const t = title || 'Zadaci', n = (seen.get(t) || 0) + 1; seen.set(t, n); phases.push(cur = { key: n > 1 ? t + ' #' + n : t, title: t, items: [] }); }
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
  if (!p.folders.length) throw new Bad('Projekat nema folder. Prvo ga dodaj preko „Izmeni“.');
  const abs = path.resolve(p.folders[0], String(file || '').trim() || 'PLAN.md'); if (!/\.(md|markdown)$/i.test(abs)) throw new Bad('Plan mora da bude .md fajl.');
  const dir = path.dirname(abs); if (!fs.existsSync(dir)) throw new Bad('Folder ne postoji: ' + dir);
  const st = fs.statSync(abs, { throwIfNoEntry: false }); if (!st && !create) throw new Bad('Fajl ne postoji: ' + abs); if (st && !st.isFile()) throw new Bad('Ovo nije fajl.');
  const real = st ? fs.realpathSync(abs) : path.join(fs.realpathSync(dir), path.basename(abs));
  if (!p.folders.some(f => fs.existsSync(f) && inside(real, fs.realpathSync(f)))) throw new Bad('Plan mora da bude u nekom od foldera projekta.');
  return abs;
}
export function tick(file, b) { // checked against the text, because Claude may have changed the file meanwhile
  const L = fs.readFileSync(file, 'utf8').split('\n'), items = parse(L.join('\n')).flatMap(p => p.items), same = items.filter(i => i.text === b.text), it = same.find(i => i.line === b.line) || (same.length === 1 ? same[0] : null);
  if (!it) throw new Bad('Plan je u međuvremenu promenjen. Pogledaj ga ponovo.');
  L[it.line] = L[it.line].replace(/\[[ xX]\]/, b.done ? '[x]' : '[ ]');
  const tmp = path.join(path.dirname(file), '.' + path.basename(file) + '.tmp-' + process.pid), mode = fs.statSync(file).mode; fs.writeFileSync(tmp, L.join('\n'), { mode }); fs.renameSync(tmp, fs.realpathSync(file));
}
export const phasePrompt = (file, ph) => `Radi na fazi „${ph.title}“ iz plana ${file}.\n\nOtvorene stavke:\n${ph.items.filter(i => !i.done).map(i => '- ' + i.text).join('\n')}\n\nPrvo pročitaj ceo plan. Radi samo ovu fazu, jer druge faze možda rade druge sesije. Čim završiš i proveriš neku stavku, označi je sa [x] baš u tom fajlu, i ne menjaj ostale delove plana. Na kraju ukratko napiši šta je urađeno i šta je ostalo.`;
export const makePrompt = (file, goal) => `Napravi plan rada i upiši ga u fajl ${file}. Još ništa ne implementiraj.\n\nCilj:\n${goal}\n\nPrvo pregledaj projekat. Podeli posao na faze koje mogu da rade odvojene sesije, po mogućstvu paralelno i bez menjanja istih fajlova. Format je Markdown: svaka faza je naslov „## Ime faze“, ispod njega kratak opis i od čega zavisi, pa stavke kao „- [ ] šta treba uraditi i kako se proverava“.`;
export const TEMPLATE = name => `# ${name}\n\n## Faza 1\n\n- [ ] Prva stavka\n\n## Faza 2\n\n- [ ] Prva stavka\n`;
