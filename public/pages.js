// Strane u sredini: projekat, razgovor, raspored, statistika, podesavanja.
import { limitText, $, S, bus, api, act, el, btn, dur, AGENTS, agentTag, ago, base, short, num, compact, form, md, menuAt, store, toast, vscode } from './core.js';
import { run, start, restyle, size, adopt } from './terms.js';
import { GUIDE } from './guide.js';
import { bar, strip, row, active, resume } from './side.js';
import { openFile } from './panel.js';

export const MODELS = [['', 'Podrazumevani'], ['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const MODES = [['', 'Podrazumevana'], ['manual', 'Pita za svaku radnju'], ['acceptEdits', 'Sam prihvata izmene fajlova'], ['plan', 'Prvo pravi plan'], ['auto', 'Automatska'], ['bypassPermissions', 'Bez ikakvih pitanja (rizično)']];
const EFFORT = [['', 'Podrazumevan'], ['low', 'Nizak'], ['medium', 'Srednji'], ['high', 'Visok'], ['xhigh', 'Vrlo visok'], ['max', 'Maksimalan']];
const launchFields = (v = {}) => ({ type: 'row', fields: [{ name: 'model', type: 'select', label: 'Model', options: MODELS, value: v.model }, { name: 'mode', type: 'select', label: 'Dozvole', options: MODES, value: v.mode }, { name: 'effort', type: 'select', label: 'Napor', options: EFFORT, value: v.effort }] });
const pick = v => ({ model: v.model, mode: v.mode, effort: v.effort });
const dirs = () => [...new Set([...S.projects.flatMap(p => p.folders), ...S.sessions.map(s => s.cwd)].filter(Boolean))].slice(0, 300).map(short);
const projOpts = keep => [['', 'Automatski, po folderu'], ...S.projects.filter(p => !p.done || p.id === keep).map(p => [p.id, p.name])];
const viewCwd = () => { const v = S.view; return v?.type === 'term' || v?.type === 'grid' ? S.terms.get(v.id || S.focus)?.info.cwd : v?.type === 'session' ? S.sessions.find(s => s.key === v.key)?.cwd : v?.type === 'project' ? S.projects.find(p => p.id === v.id)?.folders[0] : ''; };

export function newSession(d = {}) {
  const cwd = d.cwd || viewCwd() || active()[0]?.cwd || S.sessions[0]?.cwd || '', last = store.get('tool', 'claude');
  form('Nova sesija', [
    { name: 'cwd', label: 'Folder', value: short(cwd), required: true, list: dirs(), placeholder: '~/Workspaces/projekat' },
    { name: 'prompt', type: 'area', label: 'Prvi prompt', rows: 3, value: d.prompt, help: 'Nije obavezan. ⌘↵ pokreće sesiju.' },
    { name: 'project', type: 'select', label: 'Projekat', options: projOpts(d.project), value: d.project || '' },
    launchFields(S.settings.launch),
    { name: 'tool', type: 'select', label: 'Agent', options: [['claude', 'Claude Code'], ...['codex', 'copilot', 'agy'].filter(t => S.tools.includes(t)).map(t => [t, AGENTS[t]])], value: S.tools.includes(last) ? last : 'claude', help: 'Model, dozvole i napor iznad važe za Claude. Codex se podešava u Podešavanjima, a ostali koriste svoja podešavanja.' },
    { name: 'worktree', type: 'check', label: 'U posebnom git worktree-u, da se ne sudara sa drugim sesijama' },
  ], 'Pokreni', async v => { store.set('tool', v.tool); await start({ mode: 'new', cwd: v.cwd, prompt: v.prompt, project: v.project || null, track: d.track, tool: v.tool, worktree: v.worktree && v.tool === 'claude', launch: pick(v) }); });
  const p = $('#f-prompt'); if (cwd) p.focus();
}
export function editProject(p) {
  form(p ? 'Izmeni projekat' : 'Novi projekat', [
    { name: 'name', label: 'Ime', value: p?.name, required: true },
    !p && S.templates.length && { name: 'template', type: 'select', label: 'Šablon', options: [['', 'Bez šablona'], ...S.templates.map(t => [t.id, t.name])], value: '', help: 'Dodaje pravce rada i zadatke iz šablona.' },
    { name: 'folders', type: 'area', code: true, label: 'Folderi, jedan po redu', value: (p?.folders || (viewCwd() ? [viewCwd()] : [])).map(short).join('\n'), placeholder: '~/Workspaces/api\n~/Workspaces/web', help: 'Sesije iz ovih foldera same ulaze u projekat. Nove sesije vide sve foldere.' },
    { name: 'brief', type: 'area', rows: 4, label: 'Uputstvo za Claude', value: p?.brief, help: 'Nije obavezno. Dobija ga svaka nova Claude sesija ovog projekta: cilj, pravila, šta gde stoji.' },
    { name: 'tracks', type: 'area', rows: 2, label: 'Pravci rada, jedan po redu', value: (p?.tracks || []).map(t => t.name).join('\n'), help: 'Nije obavezno. Na primer: plaćanje, pretraga, dizajn.' },
  ], 'Sačuvaj', async v => { const l = s => s.split('\n').map(x => x.trim()).filter(Boolean), { id } = await api('projectSave', { id: p?.id, name: v.name, template: v.template || null, folders: l(v.folders), brief: v.brief, tracks: l(v.tracks) }); S.tab = 'p'; await bus.refresh(); bus.go({ type: 'project', id }); });
}
const saveTemplate = p => form('Sačuvaj kao šablon', [{ name: 'name', label: 'Ime šablona', value: p.name, required: true, help: 'Isto ime zamenjuje postojeći šablon.' }, { name: 'todos', type: 'check', label: 'Uključi zadatke', value: true }], 'Sačuvaj', async v => { await api('templateSave', { project: p.id, name: v.name, todos: v.todos }); await bus.refresh(); toast('Šablon je sačuvan.'); });
export const help = (id, text = 'Kako ovo radi?') => btn(text, () => bus.go({ type: 'guide', id }), 'link small');
export function snoozeItems(p) {
  const at = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return +d; }, set = t => act('projectSet', { id: p.id, snooze: t }), monday = (8 - new Date().getDay()) % 7 || 7;
  return ['Odloži do', ['Za 3 sata', () => set(Date.now() + 3 * 3600e3)], new Date().getHours() < 18 && ['Večeras u 19', () => set(at(0, 19))], ['Sutra u 9', () => set(at(1, 9))], monday > 1 && ['Ponedeljak u 9', () => set(at(monday, 9))]];
}

const limits = {};
// ---------- plan with phases ----------
const STATE = { waiting: 'čeka te', busy: 'radi', idle: 'miruje' }, folded = new Set();
const splitPath = (p, f) => { const root = p.folders.find(d => f.startsWith(d + '/')) || f.slice(0, f.lastIndexOf('/')); return [root, f.slice(root.length + 1)]; };
function makePlan(p, o) {
  form('Napravi plan sa Claude-om', [{ name: 'goal', type: 'area', rows: 5, label: 'Šta želiš da postigneš', required: true, help: 'Claude pregleda projekat i upisuje plan sa fazama. Ništa drugo ne menja.' }, { name: 'file', label: 'Fajl', value: 'PLAN.md', help: 'U folderu ' + short(p.folders[0]) }, launchFields(S.settings.launch)], 'Pokreni', async v => { const t = await api('planMake', { project: p.id, goal: v.goal, file: v.file, launch: pick(v), ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); });
}
function choosePlan(p, o) { form('Izaberi plan', [{ name: 'file', label: 'Markdown fajl', required: true, value: o.file ? short(o.file) : o.suggest[0] ? short(o.suggest[0]) : 'PLAN.md', list: o.suggest.map(short), help: 'Naslovi u fajlu su faze, a stavke su redovi oblika „- [ ] tekst“.' }], 'Izaberi', async v => { await api('planSet', { project: p.id, file: v.file.replace(/^~(?=\/)/, S.home) }); await bus.refresh(); bus.render(true); }); }
async function runPhase(p, ph) {
  let prompt; try { ({ prompt } = await api('planPrompt', { project: p.id, key: ph.key })); } catch (e) { return toast(e.message); }
  const crowded = S.sessions.some(s => s.group !== 'past' && s.cwd === p.folders[0]);
  form('Pokreni fazu: ' + ph.title, [{ name: 'prompt', type: 'area', rows: 9, label: 'Prompt', value: prompt, required: true }, { name: 'cwd', type: 'select', label: 'Folder', options: p.folders.map(f => [f, short(f)]), value: p.folders[0] }, launchFields(S.settings.launch), { name: 'worktree', type: 'check', label: 'U posebnom git worktree-u', value: false, help: crowded ? 'U ovom folderu već radi druga sesija. Poseban worktree sprečava da menjaju iste fajlove, ali izmene posle treba spojiti.' : 'Korisno kad više faza radi istovremeno.' }], 'Pokreni', async v => { const t = await api('planRun', { project: p.id, key: ph.key, prompt: v.prompt, cwd: v.cwd, worktree: v.worktree, launch: pick(v), ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); });
}
function planBox(p, o) {
  const out = [], all = o.phases.flatMap(x => x.items), done = all.filter(i => i.done).length, more = btn('Više', e => { e.preventDefault(); menuAt(more, [['Otvori fajl', () => openFile(...splitPath(p, o.file))], ['Izaberi drugi fajl', () => choosePlan(p, o)], ['Ukloni plan iz projekta', () => act('planSet', { project: p.id }, 'Plan je uklonjen iz projekta. Fajl je ostao na disku.')]]); });
  if (!o.file) return [el('h2', '', 'Plan'), el('p', 'mut', 'Podeli posao na faze, pokreni svaku kao posebnu sesiju i prati dokle je stigla. ', help('projekti')), p.folders.length ? el('div', 'add', btn('Napravi sa Claude-om', () => makePlan(p, o), 'solid'), btn('Izaberi postojeći fajl', () => choosePlan(p, o)), btn('Prazan plan', () => act('planSet', { project: p.id, file: 'PLAN.md', create: true }).then(r => { if (r) openFile(...splitPath(p, r.file)); }))) : el('p', 'mut', 'Prvo dodaj folder preko „Izmeni“.')];
  out.push(el('h2', '', el('span', 'line', el('span', 'grow', 'Plan'), all.length ? el('span', 'mut small num', done + ' od ' + all.length) : null, more)));
  if (o.missing) return [...out, el('p', 'mut', 'Fajl ' + short(o.file) + ' još ne postoji. Ako ga Claude upravo pravi, pojaviće se ovde.')];
  if (!all.length) return [...out, el('p', 'mut', 'U fajlu ' + short(o.file) + ' nema stavki oblika „- [ ] tekst“.')];
  out.push(bar(done, all.length));
  for (const ph of o.phases) {
    const n = ph.items.filter(i => i.done).length, full = n === ph.items.length, k = p.id + ph.key, shut = folded.has(k) !== full, s = S.sessions.find(s => ph.sessionId && s.sessionId === ph.sessionId);
    const t = btn((shut ? '▸ ' : '▾ ') + ph.title, () => { folded.has(k) ? folded.delete(k) : folded.add(k); bus.render(true); }, 'name'); t.setAttribute('aria-expanded', !shut);
    out.push(el('div', 'phase' + (full ? ' full' : ''), el('div', 'line', t, s && STATE[s.group] ? el('span', 'st ' + s.group, STATE[s.group]) : null, el('span', 'mut small num', full ? 'gotovo' : n + ' od ' + ph.items.length), s ? btn('Otvori sesiju', () => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key })) : null, full || (s && s.group !== 'past') ? null : btn(s ? 'Pokreni ponovo' : 'Pokreni', () => runPhase(p, ph))), bar(n, ph.items.length),
      ...(shut ? [] : ph.items.map(i => { const c = el('input'); c.type = 'checkbox'; c.checked = i.done; c.onchange = () => api('planTick', { project: p.id, line: i.line, text: i.text, done: c.checked }).then(() => bus.refresh(), e => { toast(e.message); bus.render(true); }); const l = el('label', 'pitem' + (i.done ? ' done' : ''), c, md(i.text)); l.style.marginLeft = i.depth * 18 + 'px'; return l; }))));
  }
  return out;
}
async function project(v) {
  const p = S.projects.find(p => p.id === v.id); if (!p) return null; const plan = await api('planGet', { project: p.id });
  const mine = S.sessions.filter(s => s.project === p.id && !s.archived), act1 = active().filter(s => s.project === p.id), past = mine.filter(s => s.group === 'past'), l = limits[p.id] || 12, box = el('div', 'page');
  if (p.snooze > Date.now()) box.append(el('p', 'note', 'Projekat je odložen do ' + new Date(p.snooze).toLocaleString('sr-Latn', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) + '. Vraća se ranije ako te neka sesija čeka. ', btn('Vrati odmah', () => act('projectSet', { id: p.id, snooze: 0 }), 'link')));
  box.append(el('h2', '', 'Aktivne sesije'), ...act1.map(strip)); if (!act1.length) box.append(el('p', 'mut', 'Trenutno nema aktivnih sesija.'));
  box.append(...planBox(p, plan).filter(Boolean));
  box.append(el('h2', '', 'Zadaci'));
  for (const t of p.todos) {
    const c = el('input'), s = S.sessions.find(s => t.sessionId && s.sessionId === t.sessionId); c.type = 'checkbox'; c.checked = t.done; c.setAttribute('aria-label', 'Završeno: ' + t.text.slice(0, 80)); c.onchange = () => act('todo', { project: p.id, op: 'done', id: t.id, done: c.checked });
    box.append(el('div', 'item' + (t.done ? ' done' : ''), c, el('span', 'grow', t.text), s ? btn('Otvori sesiju', () => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key })) : !t.done && p.folders.length ? btn('Pokreni', () => run({ mode: 'new', cwd: p.folders[0], project: p.id, todo: t.id }), '', 'Otvara sesiju sa ovim zadatkom kao prvim promptom') : null, btn('Obriši', () => act('todo', { project: p.id, op: 'delete', id: t.id }), 'bare mut')));
  }
  const inp = el('input'), f = el('form', 'add', inp, el('button', '', 'Dodaj')); inp.placeholder = 'Novi zadatak'; inp.setAttribute('aria-label', 'Novi zadatak'); inp.dataset.keep = 'todo';
  f.onsubmit = e => { e.preventDefault(); const t = inp.value.trim(); if (t) { inp.value = ''; act('todo', { project: p.id, op: 'add', text: t }); } }; box.append(f);
  for (const t of p.tracks || []) { const r = past.filter(s => s.track === t.id); box.append(el('h2', '', el('span', 'line', el('span', 'grow', t.name), btn('Nova sesija', () => newSession({ cwd: p.folders[0], project: p.id, track: t.id })))), ...r.slice(0, 5).map(row)); if (!r.length) box.append(el('p', 'mut', 'Nema prošlih sesija u ovom pravcu.')); }
  box.append(el('h2', '', 'Folderi'), ...p.folders.map(d => el('div', 'item', el('span', 'grow cut', short(d)), btn('VS Code', () => vscode(d)), btn('Nova sesija', () => newSession({ cwd: d, project: p.id }))))); if (!p.folders.length) box.append(el('p', 'mut', 'Projekat još nema foldera. Dodaj ih preko „Izmeni“.'));
  const rest = p.tracks?.length ? past.filter(s => !p.tracks.some(t => t.id === s.track)) : past;
  box.append(el('h2', '', (p.tracks?.length ? 'Ostale prošle sesije (' : 'Prošle sesije (') + rest.length + ')'), ...rest.slice(0, l).map(row)); if (rest.length > l) box.append(btn('Prikaži još', () => { limits[p.id] = l + 50; bus.render(true); }, 'bare mut'));
  return box;
}
const copyFrom = (s, m) => api('copyAt', { id: s.sessionId, uuid: m.uuid, ...size() }).then(async t => { adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); toast('Napravljena je kopija do izabranog odgovora. Fajlovi na disku ostaju kakvi jesu sada.'); }, e => toast(e.message));
async function session(v) {
  const s = S.sessions.find(s => s.key === v.key); if (!s) return null; let messages = []; if (s.sessionId) ({ messages } = await api('messages', { id: s.sessionId }));
  const box = el('div', 'page'); box.dataset.end = '1';
  if (s.notes) box.append(el('p', 'note', 'Razgovori iz Antigravity aplikacije su šifrovani, pa se ne mogu pročitati. Ovo su planovi i beleške koje je agent napravio u tom razgovoru.'));
  if (s.limit) box.append(el('p', 'note', limitText(s.limit) + '. Isti razgovor možeš da nastaviš u drugom agentu, dugmetom gore. ', help('prenos')));
  if (s.external && s.tool !== 'claude') box.append(el('p', 'note', agentTag(s) + ' upravo radi na ovom razgovoru. Ovde možeš da ga pratiš, a nastaviti kad završi.'));
  else if (s.external) box.append(el('p', 'note', 'Ova sesija je otvorena u drugom terminalu, pa je ovde samo za čitanje. ' + (s.group === 'idle' ? 'Miruje, pa možeš odmah da je prebaciš dugmetom „Prebaci ovde“.' : s.moving ? 'Prebacuje se ovde čim završi.' : 'Još radi. „Prebaci kad završi“ je prebacuje čim završi.'), ' ', help('prebacivanje')));
  for (const m of messages) box.append(el('div', 'msg ' + m.role, el('b', '', m.role === 'user' ? 'Ti' : AGENTS[s.tool] || s.tool), m.role === 'assistant' && s.tool === 'claude' && m.uuid ? btn('Nova kopija odavde', () => copyFrom(s, m), 'link small copy', 'Nova sesija sa razgovorom do ovog odgovora. Ova ostaje ista.') : null, m.text && md(m.text), m.tools.length ? el('div', 'mut small', 'Alati: ' + [...new Set(m.tools)].join(', ')) : null));
  if (!messages.length) box.append(el('p', 'mut', 'Još nema poruka.')); return box;
}

const DAYS = ['ned', 'pon', 'uto', 'sre', 'čet', 'pet', 'sub'];
const dayText = d => d.length === 7 ? 'svaki dan' : [1, 2, 3, 4, 5].every(x => d.includes(x)) && d.length === 5 ? 'radnim danima' : [...d].sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(x => DAYS[x]).join(', ');
export function editSchedule(s) {
  form(s ? 'Izmeni zakazani zadatak' : 'Zakaži zadatak', [
    { name: 'prompt', type: 'area', label: 'Šta Claude treba da uradi', value: s?.prompt, required: true, placeholder: 'Pregledaj otvorene TODO komentare i predloži šta prvo da rešim' },
    { name: 'cwd', label: 'Folder', value: short(s?.cwd || viewCwd() || S.sessions[0]?.cwd || ''), required: true, list: dirs() },
    { name: 'days', type: 'days', label: 'Dani', value: s?.days || [1, 2, 3, 4, 5] }, { name: 'every', type: 'select', label: 'Koliko često', options: [['0', 'Jednom dnevno'], ['60', 'Svakog sata'], ['30', 'Na 30 minuta'], ['15', 'Na 15 minuta']], value: String(s?.every || 0), help: 'Kod češćih zadataka nova sesija zamenjuje prethodnu kad ona završi. Dok prethodna radi ili čeka tebe, termin se preskače.' }, { name: 'time', type: 'time', label: 'Vreme (za jednom dnevno)', value: s?.time || '09:00', required: true },
    { name: 'project', type: 'select', label: 'Projekat', options: projOpts(s?.project), value: s?.project || '' }, launchFields(s?.launch),
  ], 'Sačuvaj', async v => { await api('scheduleSave', { id: s?.id, prompt: v.prompt, cwd: v.cwd, days: v.days, every: +v.every, time: v.time, project: v.project || null, launch: pick(v) }); await bus.refresh(); bus.render(true); });
}
const EVERY = { 15: 'na 15 minuta', 30: 'na 30 minuta', 60: 'svakog sata' };
function nextRun(s) {
  if (!s.enabled) return 'pauzirano'; const d = new Date(); d.setSeconds(0, 0);
  for (let i = 0; i < 8 * 1440; i++) { d.setMinutes(d.getMinutes() + 1); if (s.days.includes(d.getDay()) && (s.every ? (d.getHours() * 60 + d.getMinutes()) % s.every === 0 : s.time === String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'))) return 'sledeći put ' + d.toLocaleString('sr-Latn', { weekday: 'short', hour: '2-digit', minute: '2-digit' }); }
  return '';
}
function schedule() {
  const box = el('div', 'page', el('p', 'mut', 'Zakazani zadatak u izabrano vreme otvara novu Claude sesiju. Radi samo dok je Dispečer pokrenut i računar budan. ', help('raspored')));
  for (const s of S.schedules) box.append(el('div', 'item', el('span', 'grow', el('div', 'cut', s.prompt), el('div', 'small ' + (s.lastError ? 'err' : 'mut'), (s.every ? EVERY[s.every] : s.time) + ', ' + dayText(s.days) + ', ' + base(s.cwd) + ', ' + nextRun(s) + (s.lastError ? '. Nije pokrenuto: ' + s.lastError : s.lastRun ? '. Poslednji put: ' + new Date(s.lastRun).toLocaleString('sr-Latn', { dateStyle: 'short', timeStyle: 'short' }) : ''))),
    btn('Pokreni odmah', () => act('scheduleRun', { id: s.id }, 'Pokrenuto.')), btn(s.enabled ? 'Pauziraj' : 'Uključi', () => act('scheduleSet', { id: s.id, enabled: !s.enabled })), btn('Izmeni', () => editSchedule(s)), btn('Obriši', () => { if (confirm('Obrisati ovaj zakazani zadatak?')) act('scheduleSet', { id: s.id, remove: true }); }, 'bare mut')));
  if (!S.schedules.length) box.append(el('p', '', 'Još nema zakazanih zadataka.')); box.append(el('div', 'add', btn('Zakaži zadatak', () => editSchedule(), 'solid'))); return box;
}

const key = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const model = m => m.replace(/^claude-/, '').replace(/-\d{8}$/, '');
let range = 30;
async function statsPage() {
  const o = await api('stats'), ds = Array.from({ length: range }, (_, i) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - range + 1 + i); return { d, k: key(d), ...(o.days[key(d)] || { out: 0, in: 0, msgs: 0, s: 0 }) }; }), box = el('div', 'page');
  const sum = k => ds.reduce((a, x) => a + x[k], 0), max = Math.max(...ds.map(d => d.out)), sel = el('select', '', [7, 30, 90].map(n => { const x = el('option', '', 'Poslednjih ' + n + ' dana'); x.value = n; x.selected = n === range; return x; })); sel.style.width = 'auto'; sel.setAttribute('aria-label', 'Period'); sel.onchange = () => { range = +sel.value; bus.render(true); };
  box.append(el('div', 'line', sel), el('br'), el('div', 'tiles', [['Izlazni tokeni', compact(sum('out'))], ['Odgovori', num(sum('msgs'))], ['Aktivni dani', num(ds.filter(d => d.msgs).length)]].map(([l, v]) => el('div', '', el('b', '', v), el('span', 'mut', l)))));
  if (!max) { box.append(el('p', 'mut', 'U ovom periodu nema zabeležene potrošnje.')); return box; }
  const pow = 10 ** Math.floor(Math.log10(max)), topv = [1, 2, 5, 10].map(x => x * pow).find(x => x >= max), W = 860, H = 220, L = 62, B = 24, NS = 'http://www.w3.org/2000/svg', g = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t) e.textContent = t; return e; };
  const svg = g('svg', { viewBox: `0 0 ${W} ${H + B}`, role: 'img', 'aria-label': 'Izlazni tokeni po danu' }), tip = el('div', 'tip'); tip.hidden = true; const chart = el('div', 'chart', svg, tip), slot = (W - L) / ds.length, bw = Math.min(24, slot - 2);
  for (const f of [0, .5, 1]) { const y = H - f * (H - 10); svg.append(g('line', { x1: L, x2: W, y1: y, y2: y, stroke: 'var(--line)' }), g('text', { x: L - 8, y: y + 4, 'text-anchor': 'end' }, compact(topv * f))); }
  ds.forEach((d, i) => {
    const h = d.out / topv * (H - 10), x = L + i * slot + (slot - bw) / 2, r = Math.min(4, bw / 2, h), G = g('g', { tabindex: d.out ? 0 : -1 }), label = d.d.toLocaleDateString('sr-Latn', { day: 'numeric', month: 'short' });
    G.append(g('rect', { x: L + i * slot, y: 0, width: slot, height: H, fill: 'transparent' })); if (d.out) G.append(g('path', { class: 'bar', d: `M${x} ${H}V${H - h + r}Q${x} ${H - h} ${x + r} ${H - h}H${x + bw - r}Q${x + bw} ${H - h} ${x + bw} ${H - h + r}V${H}Z` }));
    const show = () => { tip.replaceChildren(el('b', '', label), el('div', '', num(d.out) + ' tokena'), el('div', 'mut', num(d.msgs) + ' odgovora')); tip.hidden = false; tip.style.left = Math.max(9, Math.min(91, (x + bw / 2) / W * 100)) + '%'; tip.style.top = (H - h - 6) / (H + B) * 100 + '%'; }; G.onmouseenter = G.onfocus = show; G.onmouseleave = G.onblur = () => { tip.hidden = true; };
    svg.append(G); if (i % Math.ceil(ds.length / 7) === 0) svg.append(g('text', { x: x + bw / 2, y: H + 18, 'text-anchor': 'middle' }, label));
  });
  box.append(el('h2', '', 'Izlazni tokeni po danu'), chart);
  // year of activity: one square per day, darker = more replies
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 364 - (now.getDay() + 6) % 7, 12), cells = [], C = 14; for (const d = new Date(first); d <= now || key(d) === key(now); d.setDate(d.getDate() + 1)) cells.push([new Date(d), o.days[key(d)]?.msgs || 0]);
  const vals = cells.map(c => c[1]).filter(Boolean).sort((x, y) => x - y), lvl = v => !v ? 0 : 1 + [.25, .5, .75].filter(q => v > vals[Math.floor(q * (vals.length - 1))]).length, OP = [0, .3, .52, .76, 1], heat = g('svg', { viewBox: `0 0 ${Math.ceil(cells.length / 7) * C + 30} ${7 * C + 18}`, role: 'img', 'aria-label': 'Aktivnost po danima u poslednjih godinu dana' });
  const sq = (x, y, l) => g('rect', { x, y, width: C - 2, height: C - 2, rx: 2, fill: l ? 'var(--bar)' : 'var(--up)', 'fill-opacity': l ? OP[l] : 1 });
  ['pon', 'sre', 'pet'].forEach((t, i) => heat.append(g('text', { x: 24, y: 18 + i * 2 * C + 10, 'text-anchor': 'end', style: 'font-size:9px' }, t)));
  cells.forEach(([d, v], i) => { const x = 30 + Math.floor(i / 7) * C, y = 18 + i % 7 * C, r = sq(x, y, lvl(v)); r.append(g('title', {}, d.toLocaleDateString('sr-Latn', { day: 'numeric', month: 'long' }) + ': ' + num(v) + ' odgovora')); heat.append(r); if (d.getDate() <= 7 && i % 7 === 0) heat.append(g('text', { x, y: 11, style: 'font-size:9px' }, d.toLocaleDateString('sr-Latn', { month: 'short' }))); });
  const key5 = g('svg', { width: 5 * C, height: C, style: 'width:auto;flex:none' }); [0, 1, 2, 3, 4].forEach(l => key5.append(sq(l * C, 1, l)));
  box.append(el('h2', '', 'Aktivnost u poslednjih godinu dana'), el('div', 'chart', heat), el('div', 'line small mut', 'manje', key5, 'više odgovora'));
  const ks = new Set(ds.map(d => d.k)), tot = m => Object.entries(m).map(([n, v]) => [n, Object.entries(v).reduce((a, [d, x]) => ks.has(d) ? a.map((z, i) => z + x[i]) : a, [0, 0, 0])]).filter(x => x[1][2]).sort((a, b) => b[1][0] - a[1][0]);
  const byAgent = tot(o.agents || {});
  const table = (h, rows) => el('table', 'data', el('tr', '', h.map((t, i) => el('th', i ? 'r' : '', t))), rows.map(r => el('tr', '', r.map((c, i) => el('td', i ? 'r' : '', c)))));
  if (byAgent.length > 1) box.append(el('h2', '', 'Po agentu'), table(['Agent', 'Izlazni tokeni', 'Ulazni tokeni', 'Odgovori'], byAgent.map(([n, v]) => [AGENTS[n] || n, ...v.map(num)])));
  box.append(el('h2', '', 'Po modelu'), table(['Model', 'Izlazni tokeni', 'Ulazni tokeni', 'Odgovori'], tot(o.models).map(([n, v]) => [model(n), ...v.map(num)])), el('h2', '', 'Po folderu'), table(['Folder', 'Izlazni tokeni', 'Ulazni tokeni', 'Odgovori'], tot(o.folders).slice(0, 15).map(([n, v]) => [short(n), ...v.map(num)])));
  const det = el('details', '', el('summary', '', 'Brojke po danu'), table(['Dan', 'Izlazni tokeni', 'Ulazni tokeni', 'Odgovori'], ds.filter(d => d.msgs).reverse().map(d => [d.k, num(d.out), num(d.in), num(d.msgs)]))); det.style.marginTop = '20px';
  box.append(det, el('p', 'small mut', 'Izračunato iz razgovora na ovom računaru, za agente koji beleže potrošnju (Claude, Codex i Copilot iz terminala ili VS Code-a). Tokeni pročitani iz keša nisu uračunati. Preostali limit pretplate vidiš komandom /usage u sesiji.')); return box;
}
function settings() {
  const u = S.ui, save = () => { store.set('ui', u); document.documentElement.dataset.theme = u.theme; bus.theme(); }, sel = (label, opts, v, on) => { const s = el('select', '', opts.map(([k, t]) => { const o = el('option', '', t); o.value = k; o.selected = k === String(v ?? ''); return o; })), l = el('label', 'grow', label); s.style.width = '260px'; s.id = 'set-' + label; l.htmlFor = s.id; s.onchange = () => on(s.value); return el('div', 'item', l, s); };
  const L = { ...S.settings.launch }, C = { model: '', sandbox: '', approval: '', ...S.settings.codex }, off = new Set(S.settings.off || []), again = () => keep(S.settings.review !== false), keep = (review, reopen = S.settings.reopen !== false) => act('settings', { launch: L, review, reopen, codex: C, off: [...off] }, 'Sačuvano'), put = k => v => { L[k] = v; keep(S.settings.review !== false); }, k = (a, b) => el('tr', '', el('td', '', el('kbd', '', a)), el('td', '', b)), box = el('div', 'page');
  box.append(el('h2', '', 'Izgled'), sel('Tema', [['auto', 'Kao sistem'], ['dark', 'Tamna'], ['light', 'Svetla']], u.theme, v => { u.theme = v; save(); }), sel('Pozadina terminala', [['dark', 'Uvek tamna'], ['page', 'Kao tema']], u.termTheme, v => { u.termTheme = v; save(); }), sel('Veličina slova u terminalu', [11, 12, 13, 14, 15, 16, 18].map(n => [String(n), n + ' px']), u.font, v => { u.font = +v; save(); }),
    el('h2', '', 'Nove Claude sesije'), sel('Model', MODELS, L.model, put('model')), sel('Dozvole', MODES, L.mode, put('mode')), sel('Napor', EFFORT, L.effort, put('effort')),
    sel('Pregled izmena pre upisa', [['1', 'Uključen'], ['0', 'Isključen']], S.settings.review === false ? '0' : '1', v => keep(v === '1')), el('p', 'small mut', 'Kad Claude traži dozvolu da izmeni fajl, razliku vidiš u panelu i tu odlučuješ. Važi za sesije pokrenute ovde posle promene, i samo za režime dozvola u kojima Claude pita. ', help('pregled')));
  const cm = el('input'); cm.id = 'set-codex-model'; cm.value = C.model; cm.placeholder = 'podrazumevani'; cm.style.width = '260px'; cm.onchange = () => { C.model = cm.value.trim(); again(); }; const cl = el('label', 'grow', 'Model'); cl.htmlFor = cm.id;
  if (S.tools.includes('codex')) box.append(el('h2', '', 'Codex'), el('div', 'item', cl, cm), sel('Pristup fajlovima', [['', 'Podrazumevan'], ['read-only', 'Samo čitanje'], ['workspace-write', 'Izmene u folderu projekta'], ['danger-full-access', 'Ceo računar (rizično)']], C.sandbox, v => { C.sandbox = v; again(); }), sel('Odobrenja', [['', 'Podrazumevana'], ['untrusted', 'Pita za sve što nije bezbedno'], ['on-request', 'Pita kad proceni da treba'], ['never', 'Nikad ne pita']], C.approval, v => { C.approval = v; again(); }));
  box.append(el('h2', '', 'Prikaži razgovore'), ...[['codex', 'Codex'], ['copilot', 'Copilot CLI i Copilot agent u VS Code-u'], ['copilotchat', 'Copilot Chat u VS Code-u'], ['agy', 'Antigravity CLI'], ['antigravity', 'Antigravity aplikacija (samo planovi i beleške)']].map(([t, n]) => { const c = el('input'); c.type = 'checkbox'; c.checked = !off.has(t); c.onchange = () => { c.checked ? off.delete(t) : off.add(t); again(); }; return el('label', 'item check', c, n); }));
  box.append(el('h2', '', 'Rad u pozadini'), el('p', 'mut', S.service ? 'Dispečer radi kao servis: pokreće se pri prijavi na Mac, a sesije rade i kad zatvoriš prozor.' : 'Dispečer je pokrenut iz terminala. Da stalno radi u pozadini: npm run service:on'), sel('Posle restarta Mac-a', [['1', 'Sam otvori sesije koje su bile otvorene'], ['0', 'Pitaj me']], S.settings.reopen === false ? '0' : '1', v => keep(S.settings.review !== false, v === '1')));
  if (S.templates.length) box.append(el('h2', '', 'Šabloni projekata'), ...S.templates.map(t => el('div', 'item', el('span', 'grow', t.name, el('span', 'mut small', '  pravci: ' + t.tracks.length + ', zadaci: ' + t.todos.length)), btn('Obriši', () => { if (confirm('Obrisati šablon „' + t.name + '“? Projekti ostaju.')) act('templateDelete', { id: t.id }).then(() => bus.render(true)); }, 'bare mut'))));
  if ('Notification' in window) box.append(el('h2', '', 'Obaveštenja'), Notification.permission === 'default' ? el('div', 'item', el('span', 'grow', 'Javi kad te sesija čeka ili kad završi'), btn('Uključi', async () => { await Notification.requestPermission(); bus.render(true); })) : el('p', 'mut', Notification.permission === 'granted' ? 'Uključena su. Isključuješ ih u podešavanjima browsera.' : 'Blokirana su u podešavanjima browsera.'));
  box.append(el('h2', '', 'Prečice'), el('table', 'data', k('⌘K', 'Traži ili pokreni bilo šta'), k('⌘J', 'Sledeća sesija koja te čeka'), k('⌃1 do ⌃9', 'Aktivna sesija sa tim brojem'), k('⌘\\', 'Svi terminali ili jedan'), k('⌘E', 'Izmene, fajlovi i komande'), k('⌘B', 'Sakrij ili prikaži listu'), k('⇧↵', 'Novi red u terminalu'), k('⌘ + klik', 'Otvori link ili fajl iz terminala'), k('⌘I', 'Istraži u subagentu'), k('⌘F', 'Nađi u terminalu'), k('desni klik', 'Radnje nad sesijom')));
  return box;
}
function welcome() {
  const box = el('div', 'page', el('h2', '', S.sessions.length ? 'Izaberi sesiju ili pokreni novu' : 'Pokreni prvu sesiju'), el('p', 'mut', 'Sesije koje te čekaju su uvek na vrhu liste. ⌘J te vodi na sledeću.'), el('div', 'add', btn('Nova sesija', () => newSession(), 'solid'), btn('Novi projekat', () => editProject()), btn('Uputstvo', () => bus.go({ type: 'guide' }))));
  if (store.get('startDone', false)) return box; const ext = S.sessions.find(s => s.external && s.tool === 'claude'), note = 'Notification' in window ? Notification.permission : 'none';
  const steps = [[S.sessions.some(s => s.term), 'Otvori sesiju u Dispečeru', ext ? 'Imaš sesiju u drugom terminalu, možeš da je prebaciš.' : 'Pokreni novu ili nastavi prošlu.', ext ? ['Kako da prebacim', () => bus.go({ type: 'guide', id: 'prebacivanje' })] : ['Nova sesija', () => newSession()]],
    [note !== 'default', 'Uključi obaveštenja', 'Javlja kad te sesija čeka ili kad završi.', ['Uključi', async () => { await Notification.requestPermission(); bus.render(true); }]], [S.projects.length > 0, 'Napravi projekat', 'Spaja više foldera, njihove sesije, zadatke i plan.', ['Novi projekat', () => editProject()]]];
  if (steps.every(x => x[0])) return box; box.append(el('h2', '', el('span', 'line', el('span', 'grow', 'Prvi koraci'), btn('Sakrij', () => { store.set('startDone', true); bus.render(true); }, 'link small'))), ...steps.map(([ok, t, d, [b, go]]) => el('div', 'item' + (ok ? ' done' : ''), el('span', 'mut', ok ? '✓' : '○'), el('span', 'grow', el('div', '', t), !ok && el('div', 'small mut', d)), ok ? null : btn(b, go)))); return box;
}
// ---------- workflows and subagents of all sessions ----------
export function research(id) {
  form('Istraži u subagentu', [{ name: 'q', type: 'area', rows: 4, label: 'Šta da istraži', required: true, placeholder: 'Gde se sve računa cena korpe i da li se negde razlikuje', help: 'Odgovor stiže u ovu istu sesiju, a glavni rad se ne prekida. ⌘↵ šalje.' }, { name: 'deep', type: 'check', label: 'Šire istraživanje, i van koda (sporije)', help: 'Polje za kucanje u terminalu treba da bude prazno, jer se zahtev upisuje u njega.' }], 'Pošalji', async v => { await api('research', { id, question: v.q, deep: v.deep }); toast('Poslato.'); });
}
const short1 = m => (m || '').replace(/^claude-/, '').replace(/-\d{8}$/, '');
function agentRow(s, a, run) {
  const state = a.failed ? el('span', 'st minus', 'greška') : a.done ? el('span', 'mut small', 'gotovo') : Date.now() - a.updated > 180e3 ? el('span', 'mut small', 'bez novosti ' + dur(Date.now() - a.updated)) : el('span', 'st busy', 'radi'), b = btn('', () => bus.go({ type: 'agent', key: s.key, agent: a.id, run, label: a.label }), 'row');
  b.append(el('span', 't cut', a.label), a.phase ? el('span', 'mut small', a.phase) : '', !a.done && a.tool ? el('span', 'mut small', a.tool) : '', el('span', 'mut small num', compact(a.tokens) + ' tok.'), el('span', 'mut small num', dur((a.done ? a.updated : Date.now()) - a.started)), state); return b;
}
function workPage() {
  const box = el('div', 'page'), list = S.sessions.filter(s => s.work); const active1 = list.filter(s => s.work.workflows.length || s.work.agents.length);
  if (!active1.length) box.append(el('p', 'mut', 'Trenutno ne radi nijedan workflow ni subagent. ', help('utoku')));
  for (const s of active1) {
    const h = btn(s.title, () => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key }), 'link'); box.append(el('h2', '', h, el('span', 'mut small', '  ' + base(s.cwd))));
    for (const w of s.work.workflows) box.append(el('div', 'phase', el('div', 'line', el('b', 'grow cut', w.name), w.phases.length > 1 ? el('span', 'mut small num', 'faza ' + w.step + ' od ' + w.phases.length + (w.phase ? ': ' + w.phase : '')) : w.phase && el('span', 'mut small', w.phase), el('span', 'mut small num', dur(Date.now() - w.started)), el('span', 'mut small num', compact(w.tokens) + ' tok.')), w.summary && el('div', 'mut small', w.summary), el('div', 'line small mut', 'Pokrenutih agenata završeno: ' + w.done + ' od ' + w.agents.length), bar(w.done, w.agents.length), ...w.agents.map(a => agentRow(s, a, w.run))));
    if (s.work.agents.length) box.append(el('div', 'phase', el('b', '', 'Subagenti'), ...s.work.agents.map(a => agentRow(s, a, ''))));
  }
  const rec = list.flatMap(s => s.work.recent.map(r => [s, r])).sort((a, b) => b[1].at - a[1].at).slice(0, 20), ST = { completed: 'završen', failed: 'greška', stopped: 'zaustavljen', killed: 'zaustavljen' };
  if (rec.length) box.append(el('h2', '', 'Završeni workflow-i, poslednja 24 sata'), el('table', 'data', el('tr', '', ['Workflow', 'Sesija', 'Agenti', 'Trajanje', 'Tokeni', 'Kad', ''].map((t, i) => el('th', i > 1 && i < 6 ? 'r' : '', t))), rec.map(([s, r]) => el('tr', '', el('td', '', r.name), el('td', '', s.title), el('td', 'r', num(r.agents)), el('td', 'r', dur(r.ms)), el('td', 'r', r.tokens ? compact(r.tokens) : ''), el('td', 'r', ago(r.at)), el('td', r.status === 'failed' ? 'minus' : 'mut', ST[r.status] || r.status)))));
  box.append(el('p', 'small mut', 'Kod aktivnih se broje samo izlazni tokeni, pa je broj manji nego u Claude terminalu.'));
  return box;
}
async function agentPage(v) {
  const s = S.sessions.find(s => s.key === v.key); if (!s) return null; const { messages } = await api('agentMessages', { id: s.sessionId, agent: v.agent, run: v.run }), box = el('div', 'page'); box.dataset.end = '1';
  for (const m of messages) box.append(el('div', 'msg ' + m.role, el('b', '', m.role === 'user' ? 'Zadatak' : 'Agent'), m.text && md(m.text), m.tools.length ? el('div', 'mut small', 'Alati: ' + [...new Set(m.tools)].join(', ')) : null)); if (!messages.length) box.append(el('p', 'mut', 'Još nema poruka.')); return box;
}
function guidePage(v) {
  const t = GUIDE.find(t => t.id === v.id) || GUIDE[0], box = el('div', 'page guide'), nav = el('nav', '', GUIDE.map(x => { const b = btn(x.title, () => bus.go({ type: 'guide', id: x.id }), 'row' + (x === t ? ' on' : '')); if (x === t) b.setAttribute('aria-current', 'page'); return b; })), i = GUIDE.indexOf(t), next = GUIDE[i + 1];
  nav.setAttribute('aria-label', 'Teme'); box.append(nav, el('article', '', el('h2', '', t.title), md(t.md), next && el('p', '', btn('Sledeće: ' + next.title, () => bus.go({ type: 'guide', id: next.id }))))); return box;
}
export const PAGES = { guide: guidePage, work: workPage, agent: agentPage, project, session, schedule, stats: statsPage, settings, welcome };
export function pageHead(v) {
  if (v.type === 'agent') return [btn('‹ U toku', () => bus.go({ type: 'work' }))];
  if (v.type === 'project') { const p = S.projects.find(p => p.id === v.id); if (!p) return []; const more = btn('Više', e => { e.preventDefault(); menuAt(more, [['Izmeni', () => editProject(p)], ['Sačuvaj kao šablon', () => saveTemplate(p)], [p.done ? 'Vrati u aktivne' : 'Označi kao završen', () => act('projectSet', { id: p.id, done: !p.done })], ...(p.done ? [] : snoozeItems(p)), 'Oprez', ['Obriši projekat', () => { if (confirm('Obrisati projekat „' + p.name + '“ i njegove zadatke? Folderi i sesije ostaju na disku.')) { S.view = null; act('projectDelete', { id: p.id }); } }]]); }); return [btn('Nova sesija', () => newSession({ cwd: p.folders[0], project: p.id })), more]; }
  return [];
}
