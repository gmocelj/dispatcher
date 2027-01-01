// Texts name the keys as on a Mac; on other computers the same shortcuts work with Ctrl.
export const MAC = /Mac/.test(globalThis.navigator?.platform || '');
export const keys = (s, mac = MAC) => mac ? s : s.replace(/[⌘⌃](?=[^\s`])/g, 'Ctrl+').replace(/[⌘⌃]/g, 'Ctrl').replace(/⇧/g, 'Shift+').replace(/↵/g, 'Enter');
