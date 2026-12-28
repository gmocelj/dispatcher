// The last row of a terminal must not be cut off: the real fit addon, fed with the box that style.css gives to .term.
import { ROOT } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const { FitAddon } = createRequire(import.meta.url)('@xterm/addon-fit'), css = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8').replace(/\/\*.*?\*\//gs, '');
const rule = Object.fromEntries(css.match(/(?:^|\})\s*\.term\{([^}]*)\}/)[1].split(';').map(d => d.split(':').map(s => s.trim())));
const [top, right = top, bottom = top, left = right] = (rule.padding || '0').split(' ').map(parseFloat), content = rule['box-sizing'] === 'content-box', SCROLLBAR = 14;

test('all rows and columns fit inside the padding of the terminal', () => {
  assert.match(css, /\*\{box-sizing:border-box\}/); const parent = {}, element = { parentElement: parent };
  for (const cell of [13, 15, 15.33, 16, 19, 21]) for (let h = 300; h < 340; h += .5) {
    const w = h * 2, roomH = h - top - bottom, roomW = w - left - right, box = { height: (content ? roomH : h) + 'px', width: (content ? roomW : w) + 'px' };
    globalThis.window = { getComputedStyle: e => ({ getPropertyValue: k => e === parent ? box[k] : '0px' }) }; // the browser reports the padding as a part of a border-box
    const f = new FitAddon(); f.activate({ element, options: {}, _core: { _renderService: { dimensions: { css: { cell: { width: 7.5, height: cell } } } } } }); const { rows, cols } = f.proposeDimensions();
    assert.ok(rows * cell <= roomH, `${rows} rows of ${cell} px in ${roomH} px`); assert.ok(cols * 7.5 <= roomW - SCROLLBAR, `${cols} columns in ${roomW} px`);
    assert.ok((rows + 1) * cell > roomH - 1, 'no row is wasted');
  }
});
