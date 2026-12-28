// Rules for the source itself: nothing that turns text into code or HTML, and no address outside this computer.
import { ROOT } from './helper.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const files = ['server.mjs', ...['lib', 'public'].flatMap(d => fs.readdirSync(path.join(ROOT, d)).map(f => d + '/' + f))].filter(f => /\.(m?js)$/.test(f)), src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
test('every script parses', () => { for (const f of files) execFileSync(process.execPath, ['--check', path.join(ROOT, f)]); });
test('no HTML from text and no code from text', () => { for (const f of files) assert.doesNotMatch(src(f), /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment)\b|\beval\(|new Function\(/, f); });
test('no requests to other computers', () => { for (const f of files) for (const m of src(f).matchAll(/(?:fetch|request|connect)\(\s*['"`](?:https?:)?\/\/(?!127\.0\.0\.1[:/]|localhost[:/])[^'"`]*/g)) assert.fail(f + ': ' + m[0]); });
test('only the two known dependencies', () => assert.deepEqual(Object.keys(JSON.parse(src('package.json')).dependencies), ['@xterm/addon-fit', '@xterm/xterm']));
test('the key is not passed to programs as an argument', () => { for (const f of files) assert.doesNotMatch(src(f), /(spawn|execFile(Sync)?|run)\([^\n]*\[[^\]\n]*(TOKEN|token|key\(\))/, f); });
