// An agent that stopped at start to ask whether to trust the folder. It has no record of that anywhere, so the question is read from the screen.
// Old output is not enough: after an answer the words are still in it. So the output is replayed onto a small grid, and only what is left there counts.
const LIMIT = 256 * 1024, QUIET = 600; // the question comes early; a half-drawn screen is not read

const PIECE = /\x1b\[([<-?]?)([\d;:]*)[ -/]*([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[PX^_][^\x1b]*\x1b\\|\x1b[ -/]*([0-~])|([\x00-\x1f\x7f])|[^\x00-\x1f\x7f\x1b]+/g;
export function screen(text, rows = 40, cols = 120) {
  const line = () => Array(cols).fill(' '), page = () => Array.from({ length: rows }, line), clamp = (v, max) => Math.max(0, Math.min(max, v));
  let g = page(), main = null, x = 0, y = 0, top = 0, end = rows - 1, kept = [0, 0];
  const up = (from, n) => { for (n = Math.min(n, end - from + 1); n > 0; n--) { g.splice(from, 1); g.splice(end, 0, line()); } };
  const down = (from, n) => { for (n = Math.min(n, end - from + 1); n > 0; n--) { g.splice(end, 1); g.splice(from, 0, line()); } };
  const feed = () => { if (y === end) up(top, 1); else if (y < rows - 1) y++; };
  const wipe = (r, a, b) => { for (let c = a; c < b; c++) g[r][c] = ' '; };
  for (const m of text.matchAll(PIECE)) {
    const [all, mark, args, op, esc, ctl] = m;
    if (op) {
      const p = args.split(';').map(v => parseInt(v) || 0), n = p[0] || 1, cx = Math.min(x, cols - 1);
      if (mark) { // the second screen of full-screen programs
        if (mark === '?' && (op === 'h' || op === 'l') && p.some(v => v === 47 || v === 1047 || v === 1049)) { if (op === 'h' && !main) { main = [g, x, y]; g = page(); } else if (op === 'l' && main) { [g, x, y] = main; main = null; } top = 0; end = rows - 1; }
        continue;
      }
      switch (op) {
        case 'A': y = clamp(y - n, rows - 1); break; case 'B': case 'e': y = clamp(y + n, rows - 1); break;
        case 'C': case 'a': x = clamp(cx + n, cols - 1); break; case 'D': x = clamp(cx - n, cols - 1); break;
        case 'E': y = clamp(y + n, rows - 1); x = 0; break; case 'F': y = clamp(y - n, rows - 1); x = 0; break;
        case 'G': case '`': x = clamp(n - 1, cols - 1); break; case 'd': y = clamp(n - 1, rows - 1); break;
        case 'H': case 'f': y = clamp(n - 1, rows - 1); x = clamp((p[1] || 1) - 1, cols - 1); break;
        case 'J': if (p[0] === 0) { wipe(y, cx, cols); for (let r = y + 1; r < rows; r++) g[r] = line(); } else if (p[0] === 1) { wipe(y, 0, cx + 1); for (let r = 0; r < y; r++) g[r] = line(); } else if (p[0] === 2) g = page(); break;
        case 'K': wipe(y, p[0] ? 0 : cx, p[0] === 1 ? cx + 1 : cols); break;
        case 'X': wipe(y, cx, Math.min(cols, cx + n)); break;
        case 'P': g[y].splice(cx, n); while (g[y].length < cols) g[y].push(' '); break;
        case '@': g[y].splice(cx, 0, ...Array(Math.min(n, cols)).fill(' ')); g[y].length = cols; break;
        case 'L': if (y >= top && y <= end) down(y, n); break; case 'M': if (y >= top && y <= end) up(y, n); break;
        case 'S': up(top, n); break; case 'T': down(top, n); break;
        case 'r': { const a = n - 1, b = Math.min(p[1] || rows, rows) - 1; if (a < b) { top = a; end = b; x = y = 0; } break; }
        case 's': kept = [x, y]; break; case 'u': [x, y] = kept; break;
      }
    } else if (esc) {
      if (all.length > 2) continue; // choice of a character set
      if (esc === '7') kept = [x, y]; else if (esc === '8') [x, y] = kept; else if (esc === 'D') feed(); else if (esc === 'E') { x = 0; feed(); }
      else if (esc === 'M') { if (y === top) down(top, 1); else if (y) y--; } else if (esc === 'c') { g = page(); main = null; x = y = top = 0; end = rows - 1; }
    } else if (ctl) {
      if (ctl === '\r') x = 0; else if (ctl === '\n' || ctl === '\v' || ctl === '\f') feed(); else if (ctl === '\b') x = Math.max(0, Math.min(x, cols - 1) - 1); else if (ctl === '\t') x = Math.min(cols - 1, (x >> 3) + 1 << 3);
    } else if (all[0] !== '\x1b') for (const c of all) { if (x >= cols) { x = 0; feed(); } g[y][x++] = c; }
  }
  return g.map(l => l.join(''));
}

const QUESTION = /(?:is\s+this\s+an?\s+[\w ]{1,20}\s+you\s+created\s+or\s+one\s+you\s+trust|trust\s+(?:the\s+(?:files|contents)\s+(?:in|of)\s+)?this\s+(?:folder|directory|project))\s*\?/gi;
const MARK = /^[❯›>](?:\s+|$)/, YES = /^(?:yes\b|trust and continue\b)/i, NO = /^(?:no\b|back to\b)/i;
// The question, then its answers with one of them marked, and nothing else below but a line or two of help.
// In a conversation the same words are followed by the input box, which has a mark of its own.
export function trustQuestion(lines) {
  const L = lines.map(l => l.replace(/[\u2500-\u259f]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean), all = L.join('\n'), q = [...all.matchAll(QUESTION)].at(-1); if (!q) return false;
  const rest = all.slice(q.index + q[0].length).split('\n').slice(1), marked = [], yes = [], no = [];
  rest.forEach((l, i) => { if (MARK.test(l)) marked.push(i); const o = l.replace(MARK, '').replace(/^\d+[.)] ?/, ''); if (YES.test(o)) yes.push(i); if (NO.test(o)) no.push(i); });
  const last = Math.max(...yes, ...no), near = a => a.find(i => last - i <= 6) ?? -1, first = Math.min(near(yes), near(no));
  return marked.length === 1 && first >= 0 && first <= 12 && marked[0] >= first && marked[0] <= last && rest.length - 1 - last <= 2;
}

// Answers of the terminal itself (colours, focus, size) and arrow keys are also input, but they answer nothing.
const REPLY = /\x1b\[[<-?]?[\d;:]*[ -/]*[@-~]|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bO[ -~]/g;
export const answers = s => /[\r\n\x1b\x03\d]/.test(s.replace(REPLY, ''));

// t: the terminal, h: the record of its conversation, if there is one
export function asksTrust(t, h, now = Date.now()) {
  if (h && h.updated > t.created) t.begun = true; // the conversation goes on, so the start is over
  if (t.begun || t.exit !== null || !t.size || t.size > LIMIT || t.answered >= t.lastOut) return t.asks = false;
  if (!t.asks && now - t.lastOut < QUIET) return false;
  const key = [t.lastOut, t.size, t.rows, t.cols].join(); if (t.asksKey === key) return t.asks;
  const out = Buffer.concat(t.chunks).toString(); // most terminals never contain the word, so they cost only this search
  t.asksKey = key; return t.asks = /trust/i.test(out) && trustQuestion(screen(out, t.rows || 40, t.cols || 120));
}
