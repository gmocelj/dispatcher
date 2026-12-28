// Desni panel uz terminal: izmene, fajlovi, istorija, worktree-i, komande.
import { $, S, bus, api, el, btn, base, short, ago, store, toast, form, md, vscode, menu, menuAt } from './core.js';
import { size, adopt, closeTerm } from './terms.js';
import { newSession } from './pages.js';

const TABS = [['review', 'Pregled'], ['changes', 'Izmene'], ['files', 'Fajlovi'], ['log', 'Istorija'], ['trees', 'Worktree'], ['cmds', 'Komande']];
const P = { tab: store.get('ptab', 'changes'), pick: null, ctx: '', msg: '', open: new Map(), file: null, dirs: new Set(), filter: '', why: '', skip: new Set() };
const termId = () => S.view?.type === 'term' ? S.view.id : S.view?.type === 'grid' ? S.focus : null;
const mine = () => S.reviews.filter(r => r.term === termId());
let back = null, seen = '';
let gen = 0, sig = '';
const wanted = () => { const v = S.view; if (v?.type === 'grid') return S.terms.get(S.focus)?.info.cwd; return v?.type === 'term' ? S.terms.get(v.id)?.info.cwd : v?.type === 'session' ? S.sessions.find(s => s.key === v.key)?.cwd : v?.type === 'project' ? S.projects.find(p => p.id === v.id)?.folders[0] : null; };
const choices = () => { const v = S.view, pid = v?.type === 'project' ? v.id : S.sessions.find(s => v?.type === 'term' ? s.term === v.id : v?.type === 'grid' ? s.term === S.focus : s.key === v?.key)?.project; return [...new Set([P.ctx, ...(S.projects.find(p => p.id === pid)?.folders || [])].filter(Boolean))]; };
const cwd = () => P.pick || P.ctx;
const dirty = () => P.file?.edit && P.file.edit.value !== P.file.text;
const leave = () => !dirty() || confirm('Izmene u otvorenom fajlu nisu sačuvane. Odbaciti ih?');

export function togglePanel(on = $('#panel').hidden) { $('#panel').hidden = !on; $('.grip[data-for=panel]').hidden = !on; store.set('panel', on); syncPanel(true); bus.render(); }
export function openTab(t) { if (t === 'review') { if (P.tab !== 'review') back = P.tab; } else store.set('ptab', t); P.tab = t; P.file = null; togglePanel(true); }
export function syncPanel(force) {
  if ($('#panel').hidden) return;
  // a new review comes to the front, and the previous tab returns once everything is answered
  const ids = mine().map(x => x.id).join(); if (ids !== seen) { seen = ids; if (ids && P.tab !== 'review' && !dirty()) { back = P.tab; P.tab = 'review'; } if (!ids && P.tab === 'review') { P.tab = back || 'changes'; back = null; } force = true; }
  const c = wanted(); if (c && c !== P.ctx && !dirty()) { P.ctx = c; P.pick = null; P.open.clear(); P.file = null; P.dirs.clear(); P.filter = ''; force = true; }
  if (force) draw(); else if (P.tab === 'cmds' && c) draw(true);
}
async function draw(quiet) {
  const me = quiet ? gen : ++gen, body = $('#pbody'), tab = P.tab;
  $('#ptabs').replaceChildren(...TABS.filter(([k]) => k !== 'review' || mine().length).map(([k, t]) => { const b = btn(t, () => { if (!leave()) return; P.tab = k; P.file = null; if (k !== 'review') store.set('ptab', k); draw(); }); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === tab); return b; }), el('span', 'grow'), btn('×', () => { if (leave()) { P.file = null; togglePanel(false); } }, '', 'Zatvori panel'));
  if (!cwd()) { body.replaceChildren(el('p', 'pempty', 'Izaberi sesiju ili projekat da vidiš njegove fajlove.')); return; }
  let kids; try { kids = await VIEWS[tab](quiet); } catch (e) { kids = [folderBar(), el('p', 'pempty', e.message)]; sig = ''; }
  if (me !== gen || !kids) return; const y = body.scrollTop, same = body.dataset.k === tab + cwd() + (P.file?.path || ''); body.replaceChildren(...kids.flat().filter(Boolean)); body.dataset.k = tab + cwd() + (P.file?.path || ''); body.scrollTop = same ? y : 0;
}
function folderBar(...more) {
  const c = choices(), s = el('select', '', c.map(d => { const o = el('option', '', short(d)); o.value = d; o.selected = d === cwd(); return o; })); s.setAttribute('aria-label', 'Folder'); s.onchange = () => { P.pick = s.value; P.open.clear(); P.file = null; P.dirs.clear(); draw(); };
  return el('div', 'pbar', c.length > 1 ? s : el('span', 'mut small cut grow', short(cwd())), ...more);
}

// ---------- prikaz razlika ----------
export function diffView(text, { limit = 2500, skip = null, changed } = {}) { // skip: Set of left out parts, shows a switch on each
  const split = !!S.ui.split, W = split ? 4 : 3, t = el('table', split ? 'split' : ''), L = text.split('\n'); let a = 0, b = 0, i = 0, part = -1, rows = [], dels = [], adds = [];
  if (split) t.append(el('colgroup', '', ['44px', '', '44px', ''].map(w => { const c = el('col'); if (w) c.style.width = w; return c; })));
  const wide = (cls, ...c) => { const d = el('td', '', ...c); d.colSpan = W; const r = el('tr', cls, d); t.append(r); return r; };
  const put = r => { t.append(r); rows.push(r); };
  const flush = () => { for (let k = 0; k < Math.max(dels.length, adds.length); k++) { const d = dels[k], n = adds[k]; put(el('tr', '', el('td', 'n' + (d ? ' d' : ''), d ? String(d[0]) : ''), el('td', d ? 'd' : 'none', d ? d[1] : ''), el('td', 'n' + (n ? ' a' : ''), n ? String(n[0]) : ''), el('td', n ? 'a' : 'none', n ? n[1] : ''))); } dels = []; adds = []; };
  const box = el('div', 'diff', t), add = to => { for (; i < Math.min(to, L.length); i++) { const l = L[i]; let m;
    if ((m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(l))) {
      flush(); a = +m[1]; b = +m[2]; const n = ++part, mine = rows = [], label = el('span', '', 'Od reda ' + (b || a) + (m[3] ? '  ' + m[3].trim() : '')); let sw = null;
      const show = () => { for (const r of mine) r.classList.toggle('off', skip.has(n)); sw.textContent = skip.has(n) ? 'Vrati ovaj deo' : 'Izostavi ovaj deo'; };
      if (skip) { sw = btn('', () => { skip.has(n) ? skip.delete(n) : skip.add(n); show(); changed?.(); }, 'link'); setTimeout(show); }
      wide('h', el('span', 'line', el('span', 'grow', label), sw));
    }
    else if ((m = /^diff --git .* b\/(.*)/.exec(l))) { flush(); a = b = 0; wide('f', m[1]); }
    else if (!a && !b) { if (/^Binary/.test(l)) wide('', 'Binarni fajl'); }
    else if (l[0] === '\\') continue;
    else if (l || i < L.length - 1) { const k = l[0], s = l.slice(1);
      if (split) { if (k === '-') { if (adds.length) flush(); dels.push([a++, s]); } else if (k === '+') adds.push([b++, s]); else { flush(); put(el('tr', '', el('td', 'n', String(a++)), el('td', '', s), el('td', 'n', String(b++)), el('td', '', s))); } }
      else put(el('tr', k === '+' ? 'a' : k === '-' ? 'd' : '', el('td', 'n', k === '+' ? '' : String(a++)), el('td', 'n', k === '-' ? '' : String(b++)), el('td', '', (k || ' ') + s))); } }
    flush(); };
  add(skip ? Infinity : limit); if (i < L.length) { const m = btn('Prikaži ostatak (' + (L.length - i) + ' redova)', () => { m.remove(); add(Infinity); }, 'bare'); box.append(m); } return box;
}
const splitBtn = () => btn(S.ui.split ? 'Jedna kolona' : 'Uporedo', () => { S.ui.split = !S.ui.split; store.set('ui', S.ui); sig = ''; draw(); }, '', 'Način prikaza razlika');
async function changes(quiet) {
  const dir = cwd(), s = await api('gitStatus', { cwd: dir }), n = JSON.stringify([dir, s, [...P.open.keys()]]);
  if (quiet && (n === sig || document.activeElement?.closest('#pbody .commit'))) return null; sig = n;
  const doit = (b, ask) => { if (ask && !confirm(ask)) return; api('gitAct', { cwd: dir, ...b }).then(() => { if (b.op === 'commit') { P.msg = ''; toast('Commit je napravljen.'); } P.open.clear(); draw(); }, e => toast(e.message)); };
  const remote = op => api('gitRemote', { cwd: dir, op, ...size() }).then(o => { adopt(o); bus.go({ type: 'term', id: o.id }); }, e => toast(e.message));
  const git = b => api('gitAct', { cwd: dir, ...b }), again = () => { P.open.clear(); draw(); };
  const others = async (title, go) => { const { branches } = await api('gitLog', { cwd: dir, limit: 1 }).catch(e => (toast(e.message), { branches: [] })), l = branches.filter(x => !x.current); if (!l.length) return toast('Nema drugih grana.'); form(title, [{ name: 'b', type: 'select', label: 'Grana', options: l.map(x => [x.name, x.name]), value: l[0].name }], 'Nastavi', async v => { await go(v.b); again(); }); };
  const more = () => [s.files.length && ['Odloži izmene (stash)', () => form('Odloži izmene', [{ name: 'm', label: 'Opis', help: 'Nije obavezan. Sklanja sve izmene, i nove fajlove, dok ih ne vratiš.' }], 'Odloži', async v => { await git({ op: 'stash', message: v.m }); again(); })],
    ['Dopuni poslednji commit', () => { if (s.upstream && !s.ahead) return toast('Poslednji commit je već na serveru, pa ga ne menjam.'); form('Dopuni poslednji commit', [{ name: 'm', type: 'area', rows: 2, label: 'Nova poruka', help: 'Prazno polje zadržava staru. U commit ulaze i fajlovi iz grupe „Za commit“.' }], 'Dopuni', async v => { await git({ op: 'amend', message: v.m }); again(); }); }],
    ['Spoji drugu granu ovde (merge)', () => others('Spoji granu u ' + (s.branch || 'trenutno stanje'), b => git({ op: 'merge', branch: b }))],
    ['Prebaci na vrh druge grane (rebase)', () => others('Rebase grane ' + s.branch, b => git({ op: 'rebase', branch: b }))],
    ['Obriši granu', () => others('Obriši granu', b => git({ op: 'branchDelete', branch: b }))],
    s.stashes.length && 'Odloženo', ...s.stashes.slice(0, 10).map(x => ['Vrati: ' + x.name + ' (' + ago(x.at) + ')', () => doit({ op: 'stashPop', hash: x.hash })])];
  const staged = s.files.filter(f => f.x !== '.' && f.x !== 'U'), changed = s.files.filter(f => f.y !== '.' && f.y !== '?'), fresh = s.files.filter(f => f.y === '?');
  const load = async (f, side) => { try { return diffView((await api('gitDiff', { cwd: dir, path: f.path, side })).diff); } catch (e) { return el('p', 'pempty', e.message); } };
  const out = [folderBar(splitBtn()), el('div', 'pbar', (() => { const b = btn(s.branch || 'bez grane', async () => { const { branches } = await api('gitLog', { cwd: dir, limit: 1 }).catch(e => (toast(e.message), { branches: [] })); menuAt(b, ['Pređi na granu', ...branches.slice(0, 25).map(x => [(x.current ? '✓ ' : '') + x.name, () => { if (!x.current) doit({ op: 'switch', branch: x.name }, S.sessions.some(s => s.group !== 'past' && s.cwd === dir) ? 'U ovom folderu je otvorena sesija. Promena grane joj menja fajlove. Preći na ' + x.name + '?' : ''); }]), 'Nova', ['Napravi granu', () => form('Nova grana', [{ name: 'b', label: 'Ime grane', required: true }], 'Napravi', async v => { await api('gitAct', { cwd: dir, op: 'switch', create: true, branch: v.b.trim() }); draw(); })]]); }); b.onclick = (o => e => { e.preventDefault(); o(e); })(b.onclick); b.title = 'Promeni granu'; return b; })(),
    s.upstream ? el('span', 'mut small grow', s.ahead || s.behind ? [s.ahead && 'za slanje: ' + s.ahead, s.behind && 'za preuzimanje: ' + s.behind].filter(Boolean).join(', ') : 'usklađeno') : el('span', 'mut small grow', 'grana nije na serveru'), (() => { const m = btn('Više', e => { e.preventDefault(); menuAt(m, more()); }, '', 'Još git radnji'); return m; })(), btn('Fetch', () => remote('fetch')), btn('Pull', () => remote('pull')), btn('Push', () => remote('push')))];
  if (s.doing) out.push(el('div', 'pbar', el('span', 'grow err', 'U toku: ' + s.doing + (s.files.some(f => f.x === 'U') ? '. Reši konflikte, pa dodaj fajlove.' : '')), btn('Nastavi', () => doit({ op: 'continue' }), 'solid'), btn('Prekini', () => doit({ op: 'abort' }, 'Prekinuti ' + s.doing + ' i vratiti granu na stanje pre njega?'))));
  if (s.stashes.length) out.push(el('p', 'pempty small', 'Odloženih izmena: ' + s.stashes.length + '. Vraćaš ih preko „Više“.'));
  const group = async (title, list, side, all) => {
    if (!list.length) return; out.push(el('h3', '', el('span', 'line', el('span', 'grow', title + ' (' + list.length + ')'), all)));
    for (const f of list) {
      const k = side + f.path, i = f.path.lastIndexOf('/') + 1, open = P.open.has(k), b = btn('', () => { open ? P.open.delete(k) : P.open.set(k, 1); draw(); }, '', f.path); b.setAttribute('aria-expanded', open);
      b.append(el('span', '', (open ? '▾ ' : '▸ ') + f.path.slice(i)), i ? el('span', 'dir cut small', '\u200e' + f.path.slice(0, i - 1)) : '', el('span', 'grow'), f.x === 'U' ? el('span', 'minus small', 'konflikt') : f.y === 'D' || f.x === 'D' ? el('span', 'minus small', 'obrisan') : f.add != null && side !== 'new' ? el('span', 'num small', el('span', 'plus', '+' + f.add), ' ', el('span', 'minus', '−' + f.del)) : '');
      out.push(el('div', 'file', b, f.y !== 'D' && btn('Otvori', () => openFile(s.root, f.path), 'act'), side === 'work' && btn('Odbaci', () => doit({ op: 'discard', paths: [f.path] }, 'Odbaciti izmene u fajlu ' + f.path + '? Ovo ne može da se vrati.'), 'act'), side === 'staged' ? btn('Izbaci', () => doit({ op: 'unstage', paths: [f.path] }), 'act', 'Izbaci iz commit-a') : btn('Dodaj', () => doit({ op: 'stage', paths: [f.path] }), 'act', 'Dodaj u commit')));
      if (open) out.push(await load(f, side));
    }
  };
  const all = (t, op, l) => btn(t, () => doit({ op, paths: l.map(f => f.path) }), 'link small');
  await group('Za commit', staged, 'staged', all('Izbaci sve', 'unstage', staged)); await group('Izmenjeno', changed, 'work', all('Dodaj sve', 'stage', changed)); await group('Novi fajlovi', fresh, 'new', all('Dodaj sve', 'stage', fresh));
  if (!s.files.length) out.push(el('p', 'pempty', 'Nema izmena.'));
  else { const t = el('textarea'); t.rows = 2; t.placeholder = 'Poruka commit-a'; t.setAttribute('aria-label', 'Poruka commit-a'); t.value = P.msg; t.oninput = () => { P.msg = t.value; }; const b = btn(staged.length ? 'Napravi commit' : 'Dodaj sve i napravi commit', async () => { if (!P.msg.trim()) { t.focus(); return toast('Upiši poruku commit-a.'); } b.disabled = true; try { if (!staged.length) await api('gitAct', { cwd: dir, op: 'stage', paths: s.files.map(f => f.path) }); doit({ op: 'commit', message: P.msg }); } catch (e) { toast(e.message); } b.disabled = false; }, 'solid'); out.push(el('div', 'commit', t, b)); }
  return out;
}

// ---------- review before write ----------
async function reviewView(quiet) {
  const all = mine(); if (!all.length) { P.tab = back || 'changes'; back = null; setTimeout(() => draw()); return null; }
  const o = await api('reviewGet', { id: all[0].id }), id = 'review' + o.id, n = id + '/' + all.length; if (quiet && n === sig) return null; if (P.rid !== o.id) { P.rid = o.id; P.why = ''; P.skip.clear(); } sig = n;
  const root = cwd(), name = o.file.startsWith(root + '/') ? o.file.slice(root.length + 1) : short(o.file);
  const send = (decision, message) => api('reviewDecide', { id: o.id, decision, message, skip: [...P.skip] }).then(() => { P.why = ''; bus.refresh(); }, e => { toast(e.message); bus.refresh(); });
  const why = el('textarea'); why.rows = 2; why.placeholder = 'Šta da promeni (šalje se uz „Odbij“)'; why.setAttribute('aria-label', 'Razlog odbijanja'); why.value = P.why; why.oninput = () => { P.why = why.value; };
  const yes = !o.error && btn('Prihvati', () => send('allow'), 'solid'), label = () => { if (yes) yes.textContent = P.skip.size ? 'Prihvati ostalo' : 'Prihvati'; }; label();
  return [el('div', 'pbar', el('span', 'grow', el('div', 'cut', name), el('div', 'small mut', (o.created ? 'Nov fajl' : 'Izmena pre upisa') + (all.length > 1 ? ', ukupno čeka: ' + all.length : ''))), el('span', 'num', el('span', 'plus', '+' + o.add), ' ', el('span', 'minus', '−' + o.del)), splitBtn()),
    o.error ? el('p', 'pempty err', o.error + ' Odluči u terminalu.') : o.diff ? diffView(o.diff, { skip: o.parts ? P.skip : null, changed: label }) : el('p', 'pempty', 'Nema razlike u sadržaju.'), o.partial && el('p', 'pempty', 'Prikazan je samo izmenjeni deo, bez okolnih redova.'),
    el('div', 'decide', why, el('div', 'line', yes, btn('Odbij', () => send('deny', P.why)), !o.error && btn('Prihvataj sve u ovoj sesiji', () => { if (confirm('Claude do kraja ove sesije više neće pitati pre izmene fajlova. Nastaviti?')) send('session'); }, 'bare'), btn('Odgovoriću u terminalu', () => send('terminal'), 'bare')))];
}

// ---------- fajlovi ----------
export async function openFile(root, path, line = 0) { if (!leave()) return; P.tab = 'files'; P.file = { root, path, line }; if (root !== cwd()) P.pick = root; if ($('#panel').hidden) togglePanel(true); else draw(); }
async function filesView(quiet) {
  if (quiet) return null; if (P.file) return fileView(P.file);
  const root = cwd(), box = el('div', 'tree'), q = el('input'); q.placeholder = 'Nađi fajl po imenu'; q.setAttribute('aria-label', 'Nađi fajl po imenu'); q.value = P.filter; let names = null;
  const node = async (rel, depth) => { const out = []; for (const e of (await api('fileList', { root, path: rel })).entries) { const p = rel ? rel + '/' + e.name : e.name, o = P.dirs.has(p), b = btn((e.dir ? (o ? '▾ ' : '▸ ') : '   ') + e.name, () => { if (!e.dir) return openFile(root, p); o ? P.dirs.delete(p) : P.dirs.add(p); tree(); }, 'cut'); b.style.paddingLeft = 12 + depth * 16 + 'px'; if (e.dir) b.setAttribute('aria-expanded', o); out.push(b); if (o) out.push(...await node(p, depth + 1).catch(() => [])); } return out; };
  const tree = async () => { const v = P.filter.trim().toLowerCase(); let k;
    if (!v) k = await node('', 0); else { names ||= (await api('fileNames', { root })).names; const parts = v.split(/\s+/), hit = names.filter(n => parts.every(p => n.toLowerCase().includes(p))).sort((a, b) => base(b).toLowerCase().includes(v) - base(a).toLowerCase().includes(v) || a.length - b.length).slice(0, 200); k = hit.map(n => btn(n, () => openFile(root, n), 'cut', n)); if (!k.length) k = [el('p', 'pempty', names.length ? 'Nijedan fajl ne odgovara.' : 'Pretraga po imenu radi u git repozitorijumima.')]; } box.replaceChildren(...k); };
  q.oninput = () => { P.filter = q.value; tree().catch(e => toast(e.message)); }; await tree();
  const cf = btn('CLAUDE.md', async () => { try { const o = await api('claudeFiles', { cwd: root }), it = ([r, p, l]) => [l, () => openFile(r, p)]; o.list.length || o.memory.length ? menuAt(cf, [...o.list.map(it), o.memory.length && 'Memorija', ...o.memory.map(it)]) : toast('Ovaj folder nema CLAUDE.md ni memoriju.'); } catch (e) { toast(e.message); } }, '', 'Uputstva i memorija koje Claude čita'), co = cf.onclick; cf.onclick = e => { e.preventDefault(); co(e); };
  const plans = btn('Planovi', async () => { const o = await api('plans').catch(e => (toast(e.message), { plans: [] })); o.plans.length ? menuAt(plans, o.plans.map(p => [p.name.replace(/\.md$/, '') + ' (' + ago(p.at) + ')', () => openFile(o.root, p.name)])) : toast('Još nema sačuvanih planova.'); }); const po = plans.onclick; plans.onclick = e => { e.preventDefault(); po(e); };
  return [folderBar(cf, plans, btn('VS Code', () => vscode(root))), el('div', 'pbar', q), box];
}
// small highlighter: comments, strings, numbers and common keywords
const WORDS = new Set('abstract and as async await break case catch class const continue def default delete do elif else enum except export extends false final finally fn for foreach from func function get go if implements import in interface is lambda let match mut namespace new nil None not null of or package pass private protected public pub raise readonly record return sealed self set static struct super switch this throw trait True False true try type typeof undefined using var virtual void where while with yield'.split(' '));
function painter(path) {
  const ext = path.split('.').pop().toLowerCase(), hash = /^(py|rb|sh|zsh|bash|ya?ml|toml|env|r|pl|gitignore|dockerfile)$/.test(ext) || /(^|\/)(Dockerfile|Makefile)$/.test(path), plain = /^(md|markdown|txt|csv|log|lock)$/.test(ext), slash = !hash && !/^(html?|xml|json|sql|css)$/.test(ext);
  const re = new RegExp([hash ? '(#.*)' : ext === 'sql' ? '(--.*|/\\*.*?(?:\\*/|$))' : slash ? '(//.*|/\\*.*?(?:\\*/|$))' : '(/\\*.*?(?:\\*/|$)|<!--.*?(?:-->|$))', '("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)', '\\b(\\d[\\w.]*)\\b', '([A-Za-z_$][\\w$]*)'].join('|'), 'g'); let open = false;
  return line => {
    if (plain) return [line]; const out = []; let at = 0, m;
    if (open) { const z = line.indexOf('*/'); if (z < 0) return [el('span', 'c-c', line)]; out.push(el('span', 'c-c', line.slice(0, z + 2))); at = z + 2; open = false; }
    re.lastIndex = at;
    while ((m = re.exec(line))) { const c = m[1] ? 'c-c' : m[2] ? 'c-s' : m[3] ? 'c-n' : WORDS.has(m[4]) ? 'c-k' : ''; if (!c) continue; out.push(line.slice(at, m.index), el('span', c, m[0])); at = re.lastIndex; if (m[1]?.startsWith('/*') && !m[1].endsWith('*/')) open = true; }
    out.push(line.slice(at)); return out;
  };
}
async function fileView(f) {
  const back = btn('‹ Nazad', () => { if (leave()) { P.file = null; draw(); } }), o = await api('fileRead', f), bar = el('div', 'pbar', back, el('span', 'grow cut', f.path)); bar.lastChild.title = f.path; bar.append(btn('VS Code', () => vscode(o.abs, f.line)));
  if (o.kind === 'image') { const i = el('img'); i.src = o.data; i.alt = f.path; i.style.cssText = 'max-width:100%;padding:12px;align-self:start'; return [bar, i]; }
  if (o.kind === 'pdf') { const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(o.data), c => c.charCodeAt(0))], { type: 'application/pdf' })), i = el('iframe', 'frame'); i.title = f.path; i.src = u; i.onload = () => setTimeout(() => URL.revokeObjectURL(u), 60000); return [bar, i]; }
  if (o.kind === 'big' || o.kind === 'binary') return [bar, el('p', 'pempty', o.kind === 'big' ? 'Fajl je prevelik za prikaz.' : 'Binarni fajl, nema prikaza.')];
  if (f.editing) {
    const t = el('textarea', 'edit'); t.value = o.text; t.spellcheck = false; t.setAttribute('aria-label', 'Sadržaj fajla ' + f.path); f.edit = t; f.text = t.value; const crlf = o.text.includes('\r\n'); let mt = o.mtime;
    const save = async () => { try { mt = (await api('fileWrite', { ...f, edit: undefined, text: crlf ? t.value.replace(/\n/g, '\r\n') : t.value, mtime: mt })).mtime; f.text = t.value; toast('Sačuvano.'); } catch (e) { toast(e.message); } };
    t.onkeydown = e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } }; bar.append(btn('Gotovo', () => { if (leave()) { P.file = { ...f, editing: false, edit: null }; draw(); } }), btn('Sačuvaj', save, 'solid')); return [bar, t];
  }
  bar.append(btn('Izmeni', () => { P.file = { ...f, editing: true, raw: false }; draw(); }));
  if (o.kind === 'html' && !f.raw && !f.line) { // no scripts, no network: a static look at the page
    bar.append(btn('Izvorni tekst', () => { P.file = { ...f, raw: true }; draw(); })); const i = el('iframe', 'frame'); i.title = f.path; i.setAttribute('sandbox', ''); i.srcdoc = o.text; return [bar, i]; }
  if (o.kind === 'markdown' && !f.raw && !f.line) { bar.append(btn('Izvorni tekst', () => { P.file = { ...f, raw: true }; draw(); })); const m = md(o.text); m.style.padding = '4px 16px 24px'; return [bar, m]; }
  const paint = painter(f.path), t = el('table'), L = o.text.split('\n'), code = el('div', 'code', t); let i = 0; const add = n => { for (; i < Math.min(n, L.length); i++) t.append(el('tr', i + 1 === f.line ? 'hit' : '', el('td', 'n', String(i + 1)), el('td', '', ...paint(L[i].slice(0, 5000))))); }; add(Math.max(3000, f.line + 200)); if (i < L.length) { const m = btn('Prikaži ostatak', () => { m.remove(); add(Infinity); }, 'bare'); code.append(m); }
  if (f.line) setTimeout(() => code.querySelector('.hit')?.scrollIntoView({ block: 'center' }), 0); return [bar, code];
}

// ---------- istorija sa grafom grana ----------
export function lanes(commits) { // za svaki commit: kolona, i linije ka sledecem redu
  const cols = [], out = [];
  for (const c of commits) {
    let at = cols.indexOf(c.hash); if (at < 0) { at = cols.indexOf(null); if (at < 0) at = cols.length; cols[at] = c.hash; }
    const before = cols.slice(), next = cols.map(h => h === c.hash ? null : h);
    c.parents.forEach((p, i) => { if (next.includes(p)) return; if (i === 0) next[at] = p; else { let f = next.indexOf(null); if (f < 0) f = next.length; next[f] = p; } });
    while (next.length && next.at(-1) == null) next.pop();
    const up = before.flatMap((h, i) => h == null ? [] : h === c.hash ? [[i, at]] : [[i, i]]).filter(([i]) => out.length && out.at(-1).next[i] != null), down = [];
    next.forEach((h, i) => { if (h != null && before[i] === h) down.push([i, i]); }); for (const p of c.parents) { const i = next.indexOf(p); if (i >= 0 && !(before[i] === p && i === at)) down.push([at, i]); }
    out.push({ at, up, down, next }); cols.length = 0; cols.push(...next);
  }
  return out;
}
const HUES = ['var(--busy)', 'var(--idle)', 'var(--wait)', 'var(--bad)', 'var(--mut)'];
async function logView(quiet) {
  if (quiet) return null; const dir = cwd(), { commits } = await api('gitLog', { cwd: dir, limit: P.logN || 200 }), g = lanes(commits), out = [folderBar(btn('Osveži', () => draw()))], NS = 'http://www.w3.org/2000/svg', w = Math.min(9, Math.max(1, ...g.map(x => Math.max(x.at, ...x.next.map((_, i) => i)) + 1))) * 14 + 8;
  if (!commits.length) return [...out, el('p', 'pempty', 'Još nema commit-a.')];
  commits.forEach((c, n) => {
    const r = g[n], svg = document.createElementNS(NS, 'svg'), x = i => 10 + i * 14; svg.setAttribute('width', w); svg.setAttribute('height', 40); svg.setAttribute('aria-hidden', 'true');
    const line = (a, b, y1, y2, h) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', `M${x(a)} ${y1}C${x(a)} ${(y1 + y2) / 2} ${x(b)} ${(y1 + y2) / 2} ${x(b)} ${y2}`); p.setAttribute('fill', 'none'); p.setAttribute('stroke', HUES[h % 5]); p.setAttribute('stroke-width', 2); svg.append(p); };
    for (const [a, b] of r.up) line(a, b, 0, 20, a); for (const [a, b] of r.down) line(a, b, 20, 40, b); const d = document.createElementNS(NS, 'circle'); d.setAttribute('cx', x(r.at)); d.setAttribute('cy', 20); d.setAttribute('r', 4.5); d.setAttribute('fill', HUES[r.at % 5]); svg.append(d);
    const b = btn('', async () => { const nx = b.nextElementSibling; if (nx?.dataset.show) return nx.remove(); try { const { text } = await api('gitShow', { cwd: dir, hash: c.hash }), at = text.indexOf('\ndiff --git'), box = el('div', '', el('pre', 'small', (at < 0 ? text : text.slice(0, at)).trim()), at < 0 ? '' : diffView(text.slice(at + 1))); box.dataset.show = 1; box.firstChild.style.cssText = 'margin:0;padding:8px 12px;white-space:pre-wrap;font-family:inherit'; b.after(box); } catch (e) { toast(e.message); } }, 'log', c.subject);
    b.oncontextmenu = e => { e.preventDefault(); const go = (x, ask) => { if (!confirm(ask)) return; api('gitAct', { cwd: dir, ...x }).then(o => { if (o.doing) { toast('Ima konflikata. Reši ih ovde.'); P.tab = 'changes'; } draw(); }, e => toast(e.message)); }, one = c.parents.length < 2;
      menu(e.clientX, e.clientY, [['Kopiraj oznaku', () => navigator.clipboard.writeText(c.hash).then(() => toast('Kopirano.'), () => toast('Kopiranje nije uspelo.'))],
        ['Nova grana odavde', () => form('Nova grana', [{ name: 'b', label: 'Ime grane', required: true }], 'Napravi', async v => { await api('gitAct', { cwd: dir, op: 'branchAt', branch: v.b.trim(), hash: c.hash }); draw(); })],
        one && ['Prenesi na trenutnu granu (cherry-pick)', () => go({ op: 'cherry-pick', hash: c.hash }, 'Preneti „' + c.subject + '“ na trenutnu granu?')],
        one && ['Poništi novim commit-om (revert)', () => go({ op: 'revert', hash: c.hash }, 'Napraviti commit koji poništava „' + c.subject + '“?')]]); };
    b.append(svg, el('span', '', el('span', 'line', c.refs.slice(0, 3).map(f => el('span', 'ref cut', f.replace('HEAD -> ', ''))), el('span', 'cut grow', c.subject)), el('span', 'mut small line', el('span', 'cut grow', c.author), ago(c.at)))); out.push(b);
  });
  if (commits.length === (P.logN || 200)) out.push(btn('Prikaži još', () => { P.logN = (P.logN || 200) + 300; draw(); }, 'bare')); return out;
}

// ---------- worktree ----------
async function treesView(quiet) {
  if (quiet) return null; const dir = cwd(), o = await api('worktrees', { cwd: dir }), out = [folderBar(btn('Novi worktree', () => form('Novi worktree', [{ name: 'branch', label: 'Grana', required: true, placeholder: 'popravka-korpe', help: 'Nova grana, ili postojeća ako već ima to ime. Folder: ' + short(o.suggest) + '/ime-grane' }, { name: 'copyEnv', type: 'check', label: 'Kopiraj .env fajlove', value: true }, { name: 'setup', label: 'Komanda posle pravljenja', value: o.setup, placeholder: 'npm ci', help: 'Nije obavezna. Pamti se za ovaj repozitorijum i pokreće se u novom folderu, u terminalu.' }, { name: 'go', type: 'check', label: 'Odmah pokreni sesiju u njemu', value: true }], 'Napravi', async v => { const r = await api('worktreeAdd', { cwd: dir, branch: v.branch.trim(), copyEnv: v.copyEnv, setup: v.setup, ...size() }); if (r.term) adopt(r.term); toast('Napravljeno: ' + short(r.path)); draw(); if (v.go) setTimeout(() => newSession({ cwd: r.path }), 50); })))];
  for (const w of o.worktrees) { const here = S.sessions.filter(s => s.group !== 'past' && (s.cwd === w.path || s.cwd.startsWith(w.path + '/'))).length;
    out.push(el('div', 'pbar', el('span', 'grow', el('div', 'cut', w.branch || 'bez grane', w.main ? ' (glavni)' : ''), el('div', 'mut small cut', short(w.path)), el('div', 'small mut', [w.missing && 'folder ne postoji', w.changes && 'izmenjeno fajlova: ' + w.changes, w.ahead && 'za slanje: ' + w.ahead, w.behind && 'za preuzimanje: ' + w.behind, here && 'aktivne sesije: ' + here, w.locked && 'zaključan'].filter(Boolean).join(', ') || 'bez izmena')),
      !w.missing && btn('Izmene', () => { P.pick = w.path; P.tab = 'changes'; draw(); }), !w.missing && btn('Nova sesija', () => newSession({ cwd: w.path })), !w.main && btn('Ukloni', () => form('Ukloni worktree', [{ name: 'b', type: 'check', label: 'Obriši i granu ' + (w.branch || ''), help: (w.changes ? 'PAŽNJA: izmene u njemu koje nisu u commit-u (fajlova: ' + w.changes + ') brišu se zauvek. ' : '') + 'Grana koja nije spojena se ne briše.' }], 'Ukloni', async v => { try { await api('worktreeRemove', { cwd: dir, path: w.path, force: w.changes > 0, branch: v.b }); } finally { if (cwd() === w.path) P.pick = o.worktrees[0].path; draw(); } }), 'bare mut'))); }
  return out;
}

// ---------- komande ----------
async function cmdsView(quiet) {
  const dir = cwd(), o = await api('commands', { cwd: dir }), of = k => [...S.terms.values()].find(t => t.info.kind === 'cmd' && t.info.cmdKey === k && t.info.cwd.startsWith(dir)), n = JSON.stringify([dir, o, o.list.map(c => of(c.key)?.info)]); if (quiet && n === sig) return null; sig = n;
  const go = (c, restart) => api('commandRun', { cwd: dir, key: c.key, restart, ...size() }).then(r => { r.terms.forEach(adopt); draw(); if (r.terms.length === 1) bus.go({ type: 'term', id: r.terms[0].id }); }, e => toast(e.message));
  const out = [folderBar(btn('Nov terminal', () => api('open', { mode: 'shell', cwd: dir, ...size() }).then(t => { adopt(t); bus.go({ type: 'term', id: t.id }); }, e => toast(e.message)))), ...o.errors.map(e => el('p', 'pempty err', e))];
  for (const src of ['tasks.json', 'package.json']) { const l = o.list.filter(c => c.source === src); if (l.length) out.push(el('h3', '', src === 'tasks.json' ? 'VS Code komande' : 'Skripte iz package.json'));
    for (const c of l) { const t = of(c.key), on = t?.info.exit === null; out.push(el('div', 'pbar', el('span', 'grow', el('div', 'line', el('span', 'cut', c.label), t && el('span', 'small ' + (on ? 'plus' : t.info.exit ? 'minus' : 'mut'), on ? 'radi' : t.info.exit ? 'greška' : 'gotovo')), el('div', 'mut small cut', c.detail)), t && btn('Izlaz', () => bus.go({ type: 'term', id: t.info.id })), on ? btn('Zaustavi', () => closeTerm(t)) : null, btn(on ? 'Ponovo' : 'Pokreni', () => go(c, true)))); } }
  if (!o.list.length && !o.errors.length) out.push(el('p', 'pempty', 'Ovaj folder nema .vscode/tasks.json ni skripte u package.json.')); return out;
}
const VIEWS = { review: reviewView, changes, files: filesView, log: logView, trees: treesView, cmds: cmdsView };
setInterval(() => { if (!$('#panel').hidden && !document.hidden && cwd() && !$('dialog[open]') && !getSelection()?.toString()) draw(true); }, 4000);
