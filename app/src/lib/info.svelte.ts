// The app's settings and state, the same in every window.
import { listen } from '@tauri-apps/api/event';
import { api, type AppSettings, type Info } from './api';
import { setLook } from './ui.svelte';

export const app = $state<{ info: Info }>({ info: null! });

export function use(info: Info) {
  app.info = info;
  setLook(info.lang, info.settings.theme);
}

export async function startInfo() {
  void listen<Info>('info', (e) => use(e.payload));
  use(await api.info());
}

export async function set(patch: Partial<AppSettings>) {
  use(await api.set(patch));
}

const SIGNS: Record<string, string> = { ctrl: '⌃', alt: '⌥', shift: '⇧', cmd: '⌘', win: '⊞' };
const KEYS: Record<string, string> = {
  arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', printscreen: 'PrtSc', escape: 'Esc', enter: 'Enter', space: 'Space',
};

/** `ctrl+shift+1` as the system writes it. */
export function keyLabel(combo: string): string {
  const mac = app.info.platform === 'macos';
  const one = (p: string) => (mac && SIGNS[p]) || KEYS[p] || p[0].toUpperCase() + p.slice(1);
  return combo.split('+').map(one).join(mac ? '' : '+');
}
