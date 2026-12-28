#!/usr/bin/env node
// Keeps secrets and personal data out of the repository. Modes: staged (before a commit), push (before a push,
// reads the refs from git), all (every tracked file and the whole history). Any doubt stops the operation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const mode = process.argv[2] || 'all', problems = [];
const git = (...a) => { const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 256e6 }); if (r.status !== 0) stop('git ' + a[0] + ': ' + r.stderr.trim()); return r.stdout; };
function stop(m) { console.error('\n✖ ' + m + '\n'); process.exit(1); }
const has = c => spawnSync(c, ['--version'], { stdio: 'ignore' }).status === 0 || spawnSync(c, ['version'], { stdio: 'ignore' }).status === 0;
process.chdir(git('rev-parse', '--show-toplevel').trim());

// ---------- what may never be published ----------
const FILES = /(^|\/)(\.env(\..+)?|token|data\.json|auth\.json|oauth_creds\.json|\.credentials\.json|id_(rsa|ed25519|ecdsa)|\.private-words|\.npmrc|\.netrc)$|\.(pem|key|p12|pfx|jsonl|db|sqlite3?|log|sock|mobileprovision)$/i;
const NOREPLY = /@users\.noreply\.github\.com$|^noreply@github\.com$/, SAFE = /@(example\.(com|org)|users\.noreply\.github\.com)$|^git@github\.com$/;
const own = [os.userInfo().username, ...(fs.existsSync('.private-words') ? fs.readFileSync('.private-words', 'utf8').split('\n') : [])].map(s => s.trim()).filter(s => s.length > 3 && !s.startsWith('#') && !/^(root|runner|user|admin)$/.test(s));
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), WORDS = own.length ? new RegExp(own.map(esc).join('|'), 'i') : null;
function text(where, line) {
  if (/\/(Users|home)\/(?!(me|you|user|name|runner)\b)[a-z][\w.-]*/i.test(line)) problems.push(where + ': path of a home folder');
  for (const m of line.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) if (!SAFE.test(m[0]) && !/^\d/.test(m[0].split('@')[1])) problems.push(where + ': e-mail address');
  if (WORDS?.test(line) && !where.startsWith('LICENSE')) problems.push(where + ': a word from .private-words, or your user name'); // the word itself is not printed
}
function patch(out) { // added lines of a diff or of `git log -p`
  let file = '', n = 0;
  for (const l of out.split('\n')) {
    if (l.startsWith('+++ ')) file = l.slice(4).replace(/^b\//, ''); else if (l.startsWith('@@')) n = +/\+(\d+)/.exec(l)[1] - 1;
    else if (l[0] === '+') { n++; text(file + ':' + n, l.slice(1)); } else if (l[0] === ' ') n++;
  }
}
const names = out => { for (const f of out.split('\0').filter(Boolean)) if (FILES.test(f)) problems.push(f + ': this kind of file is not published'); };
function gitleaks(...a) {
  if (!has('gitleaks')) stop('gitleaks is not installed, so nothing can be checked: brew install gitleaks');
  const r = spawnSync('gitleaks', [...a, '--redact', '--no-banner', '--verbose', '--config', '.gitleaks.toml'], { encoding: 'utf8' }); if (r.status !== 0) problems.push('gitleaks:\n' + (r.stdout + r.stderr).trim());
}
function commits(range) { // the files, texts, messages and authors of commits
  names(git('log', '--format=', '--name-only', '--diff-filter=d', '-z', ...range).replace(/\n/g, '')); patch(git('log', '-p', '-m', '--format=', '--no-color', '--no-ext-diff', '--no-textconv', '-U0', ...range));
  for (const c of git('log', '--format=%h%x1f%ae%x1f%ce%x1f%B%x1e', ...range).split('\x1e')) {
    const [h, a, b, m] = c.trim().split('\x1f'); if (!h) continue;
    if (![a, b].every(e => NOREPLY.test(e))) problems.push('commit ' + h + ': personal e-mail address of the author; use the noreply address from GitHub > Settings > Emails'); text('message of ' + h, m.replace(/\n/g, ' '));
  }
  gitleaks('git', '--log-opts=' + range.join(' '));
}
const step = (what, cmd, args) => { console.log('• ' + what); const r = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))) }); if (r.status !== 0) problems.push(what + ' failed:\n' + (r.stdout + r.stderr).trim().split('\n').slice(-60).join('\n')); };

if (mode === 'staged') {
  names(git('diff', '--cached', '--name-only', '--diff-filter=d', '-z')); patch(git('diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv', '-U0')); gitleaks('git', '--pre-commit', '--staged');
} else if (mode === 'push') {
  const refs = fs.readFileSync(0, 'utf8').trim().split('\n').filter(Boolean).map(l => l.split(' ')).filter(r => !/^0+$/.test(r[1]));
  if (!refs.length) process.exit(0);
  console.log('• secrets and personal data'); for (const [, sha] of refs) if (git('rev-list', '-n1', sha, '--not', '--remotes').trim()) commits([sha, '--not', '--remotes']);
  step('tests', process.execPath, ['--test', ...fs.readdirSync('test').filter(f => f.endsWith('.test.mjs')).map(f => path.join('test', f))]);
  has('osv-scanner') ? step('known vulnerabilities', 'osv-scanner', ['scan', 'source', '--lockfile=package-lock.json']) : step('known vulnerabilities', 'npm', ['audit', '--omit=dev']);
} else if (mode === 'all') {
  names(git('ls-files', '-z')); for (const f of git('ls-files', '-z').split('\0').filter(Boolean)) { const b = fs.readFileSync(f); if (!b.includes(0)) b.toString('utf8').split('\n').forEach((l, i) => text(f + ':' + (i + 1), l)); }
  if (spawnSync('git', ['rev-parse', '-q', '--verify', 'HEAD'], { stdio: 'ignore' }).status === 0) commits(['--all']); gitleaks('dir', '.');
} else stop('Unknown mode: ' + mode);

if (problems.length) stop('Stopped, nothing was published.\n\n' + [...new Set(problems)].slice(0, 40).join('\n'));
console.log('✔ clean');
