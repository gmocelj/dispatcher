// Warnings about a file that two sessions change. What was already shown or hidden is remembered in the browser,
// so a reload does not repeat it. No imports, so tests can use it without a page.
const AGAIN = 3600e3, KEEP = 864e5; // after an hour without new edits the same pair of sessions is a new conflict
const key = (a, b, file) => [a, b].sort().join(' ') + ' ' + file;
const pairs = s => (s.overlap || []).flatMap(o => o.with.map(id => ({ file: o.file, id, at: o.at, key: key(s.sessionId, id, o.file) })));

export function fresh(sessions, store) { // conflicts not reported yet, each once although both sessions have it
  const known = store.get('overlap', {}), was = JSON.stringify(known), out = [], done = new Set();
  for (const s of sessions) for (const p of pairs(s)) {
    if (done.has(p.key)) continue; done.add(p.key); const k = known[p.key];
    if (!k || p.at - k.at > AGAIN) { known[p.key] = { at: p.at }; out.push({ ...p, session: s }); } else if (p.at > k.at) k.at = p.at;
  }
  for (const [k, v] of Object.entries(known)) if (!done.has(k) && Date.now() - v.at > KEEP) delete known[k];
  if (JSON.stringify(known) !== was) store.set('overlap', known); return out;
}
export function warnings(s, sessions, store) { // the ones to show on a session, without the hidden ones
  if (!s?.overlap?.length) return []; const known = store.get('overlap', {});
  return pairs(s).filter(p => !known[p.key]?.hidden).map(p => ({ ...p, other: sessions.find(x => x.sessionId === p.id) })).filter(p => p.other);
}
export function hide(list, store) { const known = store.get('overlap', {}); for (const p of list) known[p.key] = { at: p.at, ...known[p.key], hidden: true }; store.set('overlap', known); }
const cut = t => t.length > 26 ? t.slice(0, 25).trimEnd() + '…' : t; // a long title must not push the file name out of sight
export const line = w => 'Same file as ' + cut(w[0].other.title) + ': ' + w[0].file.split('/').pop() + (w.length > 1 ? ', more: ' + (w.length - 1) : '');
