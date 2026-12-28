// Leva strana: trake aktivnih sesija, prosle sesije, projekti.
import { $, S, bus, el, btn, ago, base, store, num, WHY, AGENTS, agentTag, toast, limitText, api, vscode, menu, act, form } from './core.js';
import { run, closeTerm, size, adopt } from './terms.js';
import { editProject, newSession } from './pages.js';

const GROUPS = [['waiting', 'Čekaju tebe'], ['busy', 'Rade'], ['idle', 'Otvorene, miruju']];
const open = new Set(store.get('open', [])), limits = {};
export const active = () => GROUPS.flatMap(([g]) => S.sessions.filter(s => s.group === g));
export const numbered = () => S.sessions.filter(s => s.group !== 'past'); // broj zavisi od redosleda pokretanja, pa se ne menja dok sesija radi
export const goSession = s => bus.go(s.term ? { type: 'term', id: s.term } : { type: 'session', key: s.key });
export const isOn = s => S.view && (S.view.type === 'term' ? S.view.id === s.term : S.view.type === 'grid' ? !!s.term && S.focus === s.term : S.view.key === s.key);
// what can be done with a conversation that is not open here
export const canResume = s => s.tool === 'claude' || S.tools.includes(s.tool);
export function openElsewhere(s) {
  if (s.tool === 'copilotchat') return s.cwd ? vscode(s.cwd) : toast('Ovaj razgovor nije vezan za folder. Otvori ga u VS Code-u, u istoriji Copilot Chat-a.');
  api('openApp', { cwd: s.cwd || undefined }).catch(e => toast(e.message));
}
export const elsewhere = s => s.tool === 'copilotchat' ? 'Otvori VS Code' : s.tool === 'antigravity' ? 'Otvori Antigravity' : '';
export const resume = s => !s.term && !s.external && elsewhere(s) ? openElsewhere(s) : s.term || s.external ? goSession(s) : run(s.background && s.agentId ? { mode: 'attach', id: s.agentId } : { mode: 'resume', id: s.sessionId });

export const canMove = s => s.external && s.tool === 'claude' && s.group === 'idle' && !!s.sessionId;
export async function move(s) {
  let c; try { c = await api('moveCheck', { id: s.sessionId }); } catch (e) { return toast(e.message); }
  if (!confirm('Prebaciti „' + s.title + '“ ovde?\n\nClaude se zatvara u starom terminalu i isti razgovor se otvara ovde. Tekst koji si tamo započeo, a nisi poslao, se gubi.' + (c.left.length ? '\n\nPAŽNJA, ovo je pokrenuto iz te sesije i verovatno će se ugasiti:\n' + c.left.map(x => '- ' + x).join('\n') : ''))) return;
  toast('Prebacujem…'); try { const t = await api('move', { id: s.sessionId, ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); toast('Sesija je prebačena. Stari prozor terminala možeš da zatvoriš.'); } catch (e) { toast(e.message); bus.refresh(); }
}
export const canWait = s => s.external && s.tool === 'claude' && s.group !== 'past' && !!s.sessionId && (s.moving || s.group !== 'idle');
export const waitMove = s => s.moving ? act('moveLater', { id: s.sessionId, cancel: true }, 'Otkazano. Sesija ostaje gde jeste.') : confirm('Prebaciti „' + s.title + '“ ovde čim završi?\n\nDispečer čeka da sesija i njeni subagenti završe, pa je zatvara u starom terminalu i otvara ovde. Tekst koji tamo započneš, a ne pošalješ, se gubi.') && act('moveLater', { id: s.sessionId, ...size() }, 'Prebaciću je kad završi.');
// continue the same conversation in another agent; the original stays as it is
const INTO = { claude: 'Claude-u', codex: 'Codex-u', agy: 'Antigravity-ju' }, FIRM = { claude: 'Anthropic-u', codex: 'OpenAI-ju', agy: 'Google-u' };
export const carryTo = s => s.sessionId && s.cwd && !s.background && s.group !== 'busy' && s.tool !== 'antigravity' ? Object.keys(INTO).filter(t => t !== s.tool && S.tools.includes(t)) : [];
export const carryName = t => 'Nastavi u ' + INTO[t];
export function carry(s, to) {
  const box = el('div', 'carry'); let o = null, no = 0; box.setAttribute('aria-live', 'polite');
  const load = async v => {
    const me = ++no; o = null; box.replaceChildren(el('p', 'mut', 'Pripremam pregled…')); let r, e; try { r = await api('carryPreview', { id: s.sessionId, to, size: v }); } catch (x) { e = x; } if (me !== no) return;
    if (e) return box.replaceChildren(el('p', 'err', e.message)); o = r;
    const all = el('details', '', el('summary', '', 'Pogledaj tačno šta se šalje'), el('div', 'carrytext', el('p', 'mut', 'Naslov: ' + r.title), r.msgs.flatMap(m => [el('h4', '', m.role === 'user' ? 'Ti' : AGENTS[s.tool] || s.tool), el('pre', '', m.text)])));
    box.replaceChildren(el('p', '', 'Poruka: ' + num(r.messages) + ', oko ' + num(r.tokens) + ' tokena.' + (r.left ? ' Izostavljeno starijih poruka: ' + num(r.left) + '.' : ' Prenosi se ceo razgovor.')),
      el('p', '', r.hidden ? 'Sakriveno mogućih lozinki i ključeva: ' + num(r.hidden) + '. Provera ne hvata sve, pa pogledaj tekst.' : 'Lozinke i ključevi nisu nađeni. Provera ne hvata sve, pa pogledaj tekst.'), all);
  };
  form(carryName(to), [{ type: 'node', node: el('p', 'mut', 'Ovaj razgovor se šalje ' + FIRM[to] + '. Original ostaje netaknut, a ovde se otvara nova sesija u istom folderu.') },
    { name: 'size', type: 'select', label: 'Koliko razgovora', options: [['full', 'Sve što staje'], ['short', 'Samo poslednji deo']], value: 'full', change: load }, { type: 'node', node: box },
    { name: 'prompt', type: 'area', rows: 3, label: 'Prva poruka (nije obavezno)', placeholder: 'Na primer: nastavi gde smo stali', help: to === 'agy' ? 'Ako ostaviš prazno, Antigravity pročita razgovor i ukratko napiše dokle ste stigli.' : 'Ako ostaviš prazno, sesija se otvara i čeka tvoju poruku.' }], carryName(to), async v => {
    if (!o) throw new Error('Pregled još nije spreman.'); const p = o.prep; o = null;
    try { const t = await api('carry', { prep: p, prompt: v.prompt, ...size() }); adopt(t); await bus.refresh(); bus.go({ type: 'term', id: t.id }); } catch (e) { load(v.size); throw e; }
  });
  load('full');
}
export function sessionMenu(s, x, y) {
  const set = b => act('session', { id: s.sessionId, ...b }), p = S.projects.find(p => p.id === s.project);
  menu(x, y, [
    canMove(s) && ['Prebaci ovde', () => move(s)],
    canWait(s) && [s.moving ? 'Otkaži prebacivanje' : 'Prebaci kad završi', () => waitMove(s)],
    !s.term && !s.external && [s.background ? 'Otvori terminal' : elsewhere(s) || 'Nastavi ovde', () => resume(s)],
    s.sessionId && s.tool === 'claude' && !s.background && ['Napravi kopiju razgovora', () => run({ mode: 'fork', id: s.sessionId })],
    ...carryTo(s).map(t => [carryName(t), () => carry(s, t)]),
    s.sessionId && [s.pinned ? 'Otkači' : 'Zakači na vrh', () => set({ pinned: !s.pinned })],
    s.sessionId && ['Preimenuj', () => form('Preimenuj sesiju', [{ name: 'name', label: 'Ime', value: s.title, help: 'Menja se samo u Dispečeru. Prazno polje vraća originalno ime.' }], 'Sačuvaj', v => act('session', { id: s.sessionId, name: v.name }))],
    s.sessionId && s.group === 'past' && [s.archived ? 'Vrati iz arhive' : 'Arhiviraj', () => set({ archived: !s.archived })],
    s.term && ['Zatvori terminal', () => closeTerm(S.terms.get(s.term))],
    p?.tracks?.length && 'Pravac', ...(p?.tracks?.length ? [[(s.track ? '' : '✓ ') + 'Bez pravca', () => set({ track: null })], ...p.tracks.map(t => [(t.id === s.track ? '✓ ' : '') + t.name, () => set({ track: t.id })])] : []),
    s.sessionId && 'Projekat', ...(s.sessionId ? [[(s.project ? '' : '✓ ') + 'Bez projekta', () => set({ project: null })], ...S.projects.filter(p => !p.done || p.id === s.project).map(p => [(p.id === s.project ? '✓ ' : '') + p.name, () => set({ project: p.id })])] : []),
  ]);
}
const ctx = (b, s) => { b.dataset.key = s.key; b.title = s.title; b.onclick = () => goSession(s); b.oncontextmenu = e => { e.preventDefault(); sessionMenu(s, e.clientX, e.clientY); }; return b; };

export const bar = (done, total) => { const b = el('div', 'prog', el('span')); b.firstChild.style.width = (total ? done / total * 100 : 0) + '%'; b.setAttribute('role', 'progressbar'); b.setAttribute('aria-valuenow', done); b.setAttribute('aria-valuemax', total); b.setAttribute('aria-label', 'Završeno ' + done + ' od ' + total); return b; };
function workLine(w) {
  const rows = w.workflows.slice(0, 2).map(f => el('div', 'wl', el('span', 'cut grow', f.name), f.phases.length > 1 && el('span', 'num', 'faza ' + f.step + '/' + f.phases.length), el('span', 'num', f.done + '/' + f.agents.length)));
  const more = [w.workflows.length > 2 && 'još workflow-a: ' + (w.workflows.length - 2), w.agents.length && 'agenti: ' + w.agents.length].filter(Boolean).join(', ');
  return el('div', 'small wls', rows, more && el('div', 'mut', more));
}
export function strip(s) {
  const n = numbered().indexOf(s) + 1, g = s.git;
  return ctx(el('button', 'strip ' + s.group + (isOn(s) ? ' on' : ''), el('span', 'no', String(n)), el('span', 'in',
    el('span', 'line', el('span', 't cut grow', s.title), el('span', 'mut small', ago(s.updated))),
    s.group === 'waiting' ? el('div', 'why cut', WHY[s.waitingFor] || s.waitingFor || 'Čeka te') : s.limit && s.group === 'idle' ? el('div', 'why cut', limitText(s.limit)) : s.work?.workflows.length || s.work?.agents.length ? workLine(s.work) : s.last ? el('div', 'mut small cut', s.last.replace(/\*\*|`|^#+ /g, '')) : null,
    el('div', 'line small mut', el('span', 'cut grow', base(s.cwd) + (s.branch ? ' / ' + s.branch : '')), s.scheduled && el('span', '', 'zakazana'), agentTag(s) && el('span', 'cut', agentTag(s)), s.external && s.tool === 'claude' && el('span', '', s.moving ? 'prebacuje se kad završi' : 'drugi terminal'), s.background && el('span', '', 'pozadinska'),
      g?.add || g?.del ? el('span', 'num', el('span', 'plus', '+' + g.add), ' ', el('span', 'minus', '−' + g.del)) : null))), s);
}
export const row = s => ctx(el('button', 'row' + (isOn(s) ? ' on' : ''), el('span', 't cut', s.title), s.scheduled && el('span', 'mut small', 'zakazana'), agentTag(s) && el('span', 'mut small', agentTag(s)), el('span', 'mut small', ago(s.updated))), s);
export const asleep = p => p.snooze > Date.now() && !S.sessions.some(s => s.project === p.id && s.group === 'waiting'); // budi se ranije ako te neka sesija ceka

function toggle(key, label, title) { const o = open.has(key), b = btn((o ? '▾ ' : '▸ ') + label, () => { o ? open.delete(key) : open.add(key); store.set('open', [...open]); sig = ''; renderSide(); }, 'name', title); b.setAttribute('aria-expanded', o); b.dataset.key = key; return [b, o]; }
let only = store.get('only', '');
const shown = s => !only || s.tool === only || (only === 'copilot' && s.tool === 'copilotchat') || (only === 'agy' && s.tool === 'antigravity');
function agentFilter() {
  const has = new Set(S.sessions.map(s => ({ copilotchat: 'copilot', antigravity: 'agy' })[s.tool] || s.tool)); if (has.size < 2) return null; if (only && !has.has(only)) only = '';
  const e = el('select', 'agents', [['', 'Svi agenti'], ...['claude', 'codex', 'copilot', 'agy'].filter(t => has.has(t)).map(t => [t, t === 'agy' ? 'Antigravity' : AGENTS[t]])].map(([v, t]) => { const o = el('option', '', t); o.value = v; o.selected = v === only; return o; })); e.setAttribute('aria-label', 'Prikaži agente'); e.dataset.key = '#only'; e.onchange = () => { only = e.value; store.set('only', only); sig = ''; renderSide(); }; return e;
}
let sig = '';
export function renderSide() {
  const waiting = S.sessions.filter(s => s.group === 'waiting').length, nx = $('#next');
  nx.hidden = !waiting; if (waiting) nx.replaceChildren(el('span', '', waiting === 1 ? 'Jedna sesija te čeka' : 'Čekaju te: ' + waiting), el('kbd', '', '⌘J'));
  for (const b of document.querySelectorAll('[data-go]')) b.classList.toggle('on', S.view?.type === b.dataset.go);
  const jobs = S.sessions.reduce((n, s) => n + (s.work ? s.work.workflows.length + s.work.agents.length : 0), 0), jb = document.querySelector('[data-go=work]'), jt = 'U toku' + (jobs ? ' (' + jobs + ')' : ''); if (jb.textContent !== jt) jb.textContent = jt;
  const n = JSON.stringify([S.rev, S.view, S.focus, S.tab, limits, [...S.terms.values()].map(t => t.info), Math.floor(Date.now() / 60000)]); if (n === sig) return; sig = n;
  $('#tab-s').setAttribute('aria-selected', S.tab === 's'); $('#tab-p').setAttribute('aria-selected', S.tab === 'p');
  const list = $('#list'), y = list.scrollTop, foc = list.contains(document.activeElement) && document.activeElement.dataset.key, out = [];
  if (S.tab === 'p') {
    const card = p => { const st = GROUPS.map(([g]) => [g, S.sessions.filter(s => s.project === p.id && s.group === g).length]).filter(x => x[1]), left = p.todos.filter(t => !t.done).length, b = btn('', () => bus.go({ type: 'project', id: p.id }), 'pcard' + (S.view?.type === 'project' && S.view.id === p.id ? ' on' : ''));
      b.dataset.key = 'P' + p.id; b.append(el('div', 'line', el('span', 't cut grow', p.name), st.map(([g, n]) => el('span', 'st ' + g, n + (n === 1 ? { waiting: ' čeka', busy: ' radi', idle: ' miruje' } : { waiting: ' čekaju', busy: ' rade', idle: ' miruju' })[g]))), el('div', 'line small mut', el('span', 'cut grow', p.folders.map(base).join(', ') || 'bez foldera'), p.progress?.total ? el('span', 'num', 'plan ' + p.progress.done + '/' + p.progress.total) : null, left ? el('span', '', 'zadaci: ' + left) : null)); return b; };
    const wait = p => S.sessions.some(s => s.project === p.id && s.group === 'waiting') ? 0 : 1, on = S.projects.filter(p => !p.done && !asleep(p)).sort((a, b) => wait(a) - wait(b) || a.name.localeCompare(b.name, 'sr'));
    out.push(...on.map(card));
    for (const [k, label, l] of [['#z', 'Odloženi', S.projects.filter(p => !p.done && asleep(p))], ['#d', 'Završeni', S.projects.filter(p => p.done)]]) if (l.length) { const [b, o] = toggle(k, label + ' (' + l.length + ')'); out.push(el('div', 'fold', b), ...(o ? l.map(card) : [])); }
    if (!S.projects.length) out.push(el('p', 'pempty', 'Projekat spaja više foldera, njihove sesije i zadatke.'));
    out.push(el('div', 'pbar', btn('Novi projekat', () => editProject())));
  } else {
    const f = agentFilter(); if (f) out.push(f); const mine = S.sessions.filter(shown);
    for (const [g, name] of GROUPS) { const r = mine.filter(s => s.group === g); if (r.length) out.push(el('h3', '', name), ...r.map(strip)); }
    const other = [...S.terms.values()].filter(t => t.info.kind !== 'agent');
    if (other.length) out.push(el('h3', '', 'Terminali i komande'), ...other.map(t => { const b = btn('', () => bus.go({ type: 'term', id: t.info.id }), 'row' + (S.view?.id === t.info.id ? ' on' : '')); b.append(el('span', 't cut', t.info.title), el('span', 'mut small', base(t.info.cwd)), el('span', 'small ' + (t.info.exit === null ? 'plus' : t.info.exit ? 'minus' : 'mut'), t.info.exit === null ? 'radi' : t.info.exit ? 'greška' : 'gotovo')); b.dataset.key = t.info.id; return b; }));
    const pins = mine.filter(s => s.pinned && s.group === 'past' && !s.archived); if (pins.length) out.push(el('h3', '', 'Zakačene'), ...pins.map(row));
    const by = new Map(); for (const s of mine) if (s.group === 'past' && !s.archived && !s.pinned) by.has(s.cwd) ? by.get(s.cwd).push(s) : by.set(s.cwd, [s]);
    if (by.size) out.push(el('h3', '', 'Prošle, po folderima'));
    for (const [cwd, r] of by) {
      const [b, o] = toggle(cwd, base(cwd) + ' (' + r.length + ')', cwd); out.push(el('div', 'fold', b, cwd && btn('+', () => newSession({ cwd }), '', 'Nova sesija u ' + base(cwd))));
      if (o) { const l = limits[cwd] || 10; out.push(...r.slice(0, l).map(row)); if (r.length > l) out.push(btn('Prikaži još', () => { limits[cwd] = l + 50; renderSide(); }, 'bare mut')); }
    }
    const arch = mine.filter(s => s.archived); if (arch.length) { const [b, o] = toggle('#a', 'Arhivirane (' + arch.length + ')'); out.push(el('div', 'fold', b), ...(o ? arch.slice(0, 200).map(row) : [])); }
    if (!out.length) out.push(el('p', 'pempty', 'Još nema sesija. Pokreni prvu.'));
  }
  list.replaceChildren(...out); list.scrollTop = y; if (foc) [...list.querySelectorAll('[data-key]')].find(b => b.dataset.key === foc)?.focus({ preventScroll: true });
}
$('#list').ondblclick = e => { const k = e.target.closest('.row,.strip')?.dataset.key, s = k && S.sessions.find(s => s.key === k); if (s && !s.term) resume(s); };
