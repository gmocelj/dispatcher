// Runs inside Claude Code as a hook. On any problem it prints nothing, so the normal question in the terminal stays.
import http from 'node:http';
let body = ''; process.stdin.setEncoding('utf8');
for await (const c of process.stdin) body += c;
// the second names are for sessions opened before the app was renamed
const env = process.env, key = env.DISPATCHER_HOOK_KEY || env.DISPECER_HOOK_KEY, port = env.DISPATCHER_HOOK_PORT || env.DISPECER_HOOK_PORT;
if (key && port) {
  const req = http.request({ host: '127.0.0.1', port, path: '/hook/' + (process.argv[2] === 'done' ? 'done' : 'review'), method: 'POST', headers: { 'x-hook-key': key, 'content-type': 'application/json' } }, res => {
    let out = ''; res.setEncoding('utf8'); res.on('data', d => { out += d; }); res.on('error', () => {});
    res.on('end', () => { if (res.statusCode === 200 && out.trim() !== '{}') process.stdout.write(out); });
  });
  req.on('error', () => {}); req.end(body);
}
