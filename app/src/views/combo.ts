// A pressed combination as the Rust side reads it (app/src-tauri/src/hotkeys.rs): `ctrl+shift+1`.

const CODES: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`', Minus: '-', Equal: '=',
};
const NAMED = ['Space', 'Enter', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PrintScreen'];

/** The key by its place, because with Shift or on a Hungarian keyboard the character is another one. */
export function comboOf(e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>, mac = navigator.platform.startsWith('Mac')): string | null {
  const c = e.code || e.key;
  const key = /^Key[A-Z]$/.test(c) ? c[3].toLowerCase()
    : /^Digit\d$/.test(c) ? c[5]
    : /^F\d{1,2}$/.test(c) || /^Numpad\d$/.test(c) || NAMED.includes(c) ? c.toLowerCase()
    : CODES[c];
  if (!key) return null;
  const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', e.metaKey && (mac ? 'cmd' : 'win')];
  return [...mods.filter(Boolean), key].join('+');
}
