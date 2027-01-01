// Notifications that open Dispatcher when they are clicked. macOS starts the program that sent a notification again after a click,
// so a tiny one is made here with tools that come with macOS. It knows no key and no address: it shows what is in the file
// `notice` next to it, and when there is none, it was started by a click and leaves the file `clicked` for the server.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store.mjs';
import { HOME, run, openPage } from './util.mjs';

export const DIR = path.join(DATA, 'notifications'), APP = path.join(DIR, 'Dispatcher.app'), ID = 'local.dispatcher.notifications';
// the time it stays open is in tenths of a second, because a decimal point depends on the language of the system
export const SOURCE = `on run
	set d to do shell script "/usr/bin/dirname " & quoted form of (POSIX path of (path to me))
	try
		set t to paragraphs of (read POSIX file (d & "/notice") as «class utf8»)
	on error
		do shell script "/usr/bin/touch " & quoted form of (d & "/clicked")
		return
	end try
	do shell script "/bin/rm -f " & quoted form of (d & "/notice")
	display notification (item 3 of t) with title (item 2 of t)
	delay ((item 1 of t) as integer) / 10
end run
`;
const VERSION = '1', stamp = path.join(DIR, 'version'), have = () => { try { return fs.readFileSync(stamp, 'utf8') === VERSION && fs.existsSync(APP); } catch { return false; } };
export async function build(icon) {
  if (have()) return; fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); const tmp = fs.mkdtempSync(path.join(DIR, 'new-')), app = path.join(tmp, 'Dispatcher.app'), at = (...p) => path.join(app, 'Contents', ...p), set = path.join(tmp, 'i.iconset');
  try {
    fs.writeFileSync(path.join(tmp, 'n.applescript'), SOURCE); await run('/usr/bin/osacompile', ['-o', app, path.join(tmp, 'n.applescript')]);
    fs.mkdirSync(set); for (const n of [16, 32, 128, 256, 512]) await run('/usr/bin/sips', ['-z', String(n), String(n), icon, '--out', path.join(set, `icon_${n}x${n}.png`)]);
    await run('/usr/bin/iconutil', ['-c', 'icns', set, '-o', at('Resources', 'applet.icns')]); fs.rmSync(at('Resources', 'Assets.car'), { force: true });
    const plist = (...a) => run('/usr/bin/plutil', [...a, at('Info.plist')]); await plist('-remove', 'CFBundleIconName').catch(() => {}); // not in every version of macOS
    await plist('-replace', 'CFBundleIdentifier', '-string', ID); await plist('-replace', 'LSUIElement', '-bool', 'true'); // no icon in the Dock
    await run('/usr/bin/codesign', ['--force', '-s', '-', app]); // the changes above break the signature made by osacompile
    fs.rmSync(APP, { recursive: true, force: true }); fs.renameSync(app, APP); fs.writeFileSync(stamp, VERSION);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
const line = s => String(s).replace(/[\0-\x1f\x7f\u0085\u2028\u2029]+/g, ' ').slice(0, 300);
export const notice = (title, body, stay = 5) => [stay, line(title), line(body), ''].join('\n');
let queue = Promise.resolve(); // one at a time: started while it still runs, it would not read the next one
export function show(title, body, stay) {
  return queue = queue.then(async () => {
    fs.writeFileSync(path.join(DIR, 'notice'), notice(title, body, stay), { mode: 0o600 });
    try { await run('/usr/bin/open', ['-g', '-W', APP], { timeout: 25000 }); return !fs.existsSync(path.join(DIR, 'notice')); }
    catch { return false; } finally { fs.rmSync(path.join(DIR, 'notice'), { force: true }); } // a file left behind would turn the next click into a notification
  });
}

// the web app that Safari made for this address, when there is one
export async function dockApp(port, dir = path.join(HOME, 'Applications')) {
  for (const f of await fs.promises.readdir(dir).catch(() => [])) if (f.endsWith('.app')) {
    const app = path.join(dir, f), get = k => run('/usr/bin/plutil', ['-extract', k, 'raw', '-o', '-', path.join(app, 'Contents/Info.plist')]).then(s => s.trim(), () => '');
    if ((await get('CFBundleIdentifier')).startsWith('com.apple.Safari.WebApp') && (await get('Manifest.start_url')).startsWith(`http://localhost:${port}/`)) return app;
  }
  return '';
}
export async function openWindow(port, key) { const app = await dockApp(port); if (app && await run('/usr/bin/open', [app]).then(() => true, () => false)) return; await openPage(`http://localhost:${port}/#${key}`); }

// Which session a click is about. macOS does not say which notification was clicked: right after one was shown it is that one,
// later it can be any that is still in the list, so only a session that is the only possible one is opened.
export function about(told, now, waits) {
  const last = told.at(-1); if (!last) return { key: null }; if (now - last.at < 20000) return { key: last.key };
  const keys = [...new Set(told.map(t => t.key))], w = keys.filter(k => k && waits(k)), one = keys.length === 1 ? keys : w; return one.length === 1 ? { key: one[0] } : { key: null, many: true };
}

// calls back once per click; “Show” and the notification itself can both report the same one
export function listen(on, dir = DIR, now = Date.now) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const f = path.join(dir, 'clicked'); let last = -1e9; fs.rmSync(f, { force: true });
  const take = () => { if (!fs.existsSync(f)) return; fs.rmSync(f, { force: true }); if (now() - last < 4000) return; last = now(); on(); };
  const w = fs.watch(dir, take); w.on('error', () => {}); w.unref(); return () => w.close();
}
