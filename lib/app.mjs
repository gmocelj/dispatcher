// Dispatcher.app, through which the service starts node. Without it macOS asks whether “node” may open a folder.
// It is made on this Mac with the developer tools and signed only for it; without them the service starts node directly.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './util.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), VERSION = '1'; // a new version makes macOS ask about every folder again
export const ID = 'local.dispatcher.service', exe = data => path.join(data, 'app/Dispatcher.app/Contents/MacOS/Dispatcher');
const WHY = 'A session in Dispatcher, or a program it started, wants to use this.';
const ASKS = ['DesktopFolder', 'DocumentsFolder', 'DownloadsFolder', 'RemovableVolumes', 'NetworkVolumes', 'FileProviderDomain', 'AppleEvents', 'Microphone', 'Camera', 'LocalNetwork', 'AppleMusic', 'BluetoothAlways', 'Contacts', 'CalendarsFullAccess', 'RemindersFullAccess', 'PhotoLibrary', 'SpeechRecognition', 'SystemAdministration'];
const plist = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries({ CFBundleIdentifier: ID, CFBundleName: 'Dispatcher', CFBundleDisplayName: 'Dispatcher', CFBundleExecutable: 'Dispatcher', CFBundlePackageType: 'APPL', CFBundleIconFile: 'icon', CFBundleShortVersionString: VERSION, CFBundleVersion: VERSION, ...Object.fromEntries(ASKS.map(k => [`NS${k}UsageDescription`, WHY])) }).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('\n')}
<key>LSUIElement</key><true/>
</dict></plist>
`;
// the path of the program, or null when it cannot be made
export async function build(data) {
  const dir = path.join(data, 'app'), app = path.join(dir, 'Dispatcher.app'), stamp = path.join(dir, 'version');
  try { if (fs.readFileSync(stamp, 'utf8') === VERSION && fs.existsSync(exe(data))) return exe(data); } catch {}
  let tmp; try {
    await run('/usr/bin/xcode-select', ['-p']); // without the tools /usr/bin/cc only opens a window that offers to install them
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); tmp = fs.mkdtempSync(path.join(dir, 'new-')); const made = path.join(tmp, 'Dispatcher.app'), at = (...p) => path.join(made, 'Contents', ...p), set = path.join(tmp, 'i.iconset');
    for (const d of [at('MacOS'), at('Resources'), set]) fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(at('Info.plist'), plist());
    await Promise.all([run('/usr/bin/cc', ['-O2', '-o', at('MacOS/Dispatcher'), path.join(HERE, 'launch.c')]), ...[16, 32, 128, 256, 512].map(n => run('/usr/bin/sips', ['-z', String(n), String(n), path.join(HERE, '../public/icon-512.png'), '--out', path.join(set, `icon_${n}x${n}.png`)]))]);
    await run('/usr/bin/iconutil', ['-c', 'icns', set, '-o', at('Resources/icon.icns')]); await run('/usr/bin/codesign', ['--force', '-s', '-', made]);
    fs.rmSync(app, { recursive: true, force: true }); fs.renameSync(made, app); fs.writeFileSync(stamp, VERSION); return exe(data);
  } catch { return null; } finally { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
}
