// The app's own windows in a browser, with a made up Rust side: `npm run dev`, then
// /demo/app.html?window=main&view=settings&lang=hu&theme=dark, or window=overlay-0&kind=any&bar=1, preview, countdown, rec-bar
// (&stage=live). The cutter: window=main&view=editor&id=film&film=12 (a video of 12 seconds; it is recorded first, so it takes that long).
import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { newDoc } from '../src/editor/doc';
import type { AppItem, Info } from '../src/lib/api';
import { film } from './film';
import { samples } from './samples';

const ask = new URLSearchParams(location.search), get = (k: string, or = '') => ask.get(k) ?? or;
mockWindows(get('window', 'main'));

const bytes = async (c: HTMLCanvasElement) => new Promise<ArrayBuffer>((ok) => c.toBlob(async (b) => ok(await b!.arrayBuffer()), 'image/png'));
const now = Date.now(), hour = 3.6e6;
const pictures = {
  orders: samples.orders(1), map: samples.map(1), chart: samples.chart(1), phone: samples.phone(1), article: samples.article(1),
};
const item = (id: keyof typeof pictures, name: string, ago: number, more = {}) =>
  ({ id: `2026-12/${id}.pcapture`, name, version: 1, at: now - ago * hour, w: pictures[id].width, h: pictures[id].height, app: '', title: '', url: '', ...more });
let items: AppItem[] = get('empty') ? [] : [
  item('orders', '2026-12-25 14.02 Chrome', 0.1, { app: 'Chrome', title: 'Sample Shop, orders' }),
  item('map', 'Map of the trip', 1, { app: 'Maps' }),
  item('chart', 'Visitors', 26, { app: 'Numbers' }),
  item('phone', 'Shopping list', 27, { app: 'Notes' }),
  item('article', 'Sample Magazine', 200, { app: 'Chrome', url: 'https://example.com/magazine', title: 'Sample Magazine' }),
];
const seconds = Number(get('film')), made = seconds ? await film(seconds) : null;
if (made) items = [{ ...item('orders', '2026-12-25 15.10 Chrome', 0.05, { app: 'Chrome' }), id: '2026-12/film.pcapture', w: made.w, h: made.h, film: { pictures: seconds * 30, sound: true, size: 9e6 } }, ...items];
const png = Object.fromEntries(await Promise.all(Object.entries(pictures).map(async ([k, c]) => [`2026-12/${k}.pcapture`, await bytes(c)])));
const urls = Object.fromEntries(Object.entries(png).map(([k, b]) => [k, URL.createObjectURL(new Blob([b as ArrayBuffer]))]));

const lang = get('lang', 'en') as 'hu' | 'en';
let info: Info = {
  version: '0.1.0', platform: get('platform', 'macos') as Info['platform'], lang, taken: get('print') === 'taken' ? ['area'] : get('taken') ? ['window'] : [], snipping: get('print') === 'snipping', spare: get('print') ? 'ctrl+shift+1' : null, folder: '/Users/sample/Pictures/Perecix Capture', allowed: !get('missing'), notes: !get('no-notes'), films: '/Users/sample/Movies/Perecix Capture',
  settings: {
    language: lang, theme: get('theme', 'light') as 'light', format: 'png', pattern: '{date} {time} {app}', after: 'editor', also_copy: false, quick: true, delay: 5, pdf_notes: true, leave_notes: true,
    tab: { visible: true, edge: 'right', monitor: '', ratio: 0.25, moved: 0 },
    hotkeys: { area: get('print') ? 'printscreen' : 'ctrl+shift+1', window: 'ctrl+shift+2', screen: 'ctrl+shift+3', again: 'ctrl+shift+4', bar: 'ctrl+shift+5', clipboard: '', video: 'ctrl+shift+7' },
    video: { microphone: true, sound: true, clicks: true, count: true }, film: { gif: false, small: false, sound: true },
  },
};

// The screen: a window with the orders over a coloured desktop.
const screen = document.createElement('canvas');
screen.width = innerWidth * devicePixelRatio;
screen.height = innerHeight * devicePixelRatio;
const g = screen.getContext('2d')!, p = devicePixelRatio;
g.fillStyle = '#7d978c';
g.fillRect(0, 0, screen.width, screen.height);
const windows = [
  { id: '2', name: 'Numbers – Visitors', rect: { x: 640 * p, y: 330 * p, w: 560 * p, h: 360 * p } },
  { id: '1', name: 'Chrome – Sample Shop, orders', rect: { x: 60 * p, y: 50 * p, w: 820 * p, h: 520 * p } },
];
for (const [i, c] of [[1, pictures.orders], [0, pictures.chart]] as const) {
  const r = windows[i].rect;
  g.drawImage(c, 0, 0, c.width, Math.min(c.height, (c.width * r.h) / r.w), r.x, r.y, r.w, r.h);
}

const extensionFolder = info.platform === 'windows' ? 'C:\\Users\\sample\\AppData\\Roaming\\Perecix Capture\\Chrome extension' : '/Users/sample/Library/Application Support/Perecix Capture/Chrome extension';
const calls: [string, unknown][] = [];
Object.assign(window, { calls, emit });
mockIPC(async (cmd, a) => {
  const args = a as Record<string, any>;
  if (!cmd.startsWith('plugin:')) calls.push([cmd, a instanceof Uint8Array ? a.length : a]);
  switch (cmd) {
    case 'get_info': return info;
    case 'extension': return { folder: extensionFolder, ready: !!get('extension') };
    case 'extension_unpack': return { folder: extensionFolder, ready: true };
    case 'set_settings': return (info = { ...info, settings: { ...info.settings, ...args.patch } });
    case 'start_view': return { name: get('view', 'library'), id: get('id') ? `2026-12/${get('id')}.pcapture` : null };
    case 'items': return items;
    case 'item_get': return items.find((i) => i.id === args.id) ?? null;
    case 'item_open': return { ...items.find((i) => i.id === args.id), doc: newDoc('base', items.find((i) => i.id === args.id)!.w, items.find((i) => i.id === args.id)!.h), assets: ['base'] };
    case 'item_asset': return args.name === 'wave' ? Uint8Array.from({ length: 50 * seconds }, (_, n) => 60 + 120 * Math.abs(Math.sin(n / 5) * Math.sin(n / 23) * Math.sin(n / 61))).buffer : png[args.id];
    case 'video_view': return { stage: get('stage', 'setup'), microphone: get('microphone', 'ready'), window: false, hole: null };
    case 'video_level': return { seconds: 65, level: 0.2, paused: !!get('paused'), ended: false };
    case 'item_rename': items = items.map((i) => (i.id === args.id ? { ...i, name: args.name } : i)); return void emit('library');
    case 'item_trash': items = items.filter((i) => i.id !== args.id); return void emit('library');
    case 'preview_item': return items[0];
    case 'sample_name': return args.pattern.replace('{date}', '2026-12-25').replace('{time}', '14.02').replace('{app}', 'Chrome').replace('{title}', 'Perecix').replace('{n}', '12');
    case 'hotkey_ok': return args.combo.includes('+') || args.combo === 'printscreen';
    case 'permission': return info.allowed;
    case 'tab_look': return { edge: get('edge', 'right'), dragging: !!get('drag') };
    case 'countdown_left': return 5000;
    case 'save_file': return 'Orders.png';
    case 'capture_begin':
      return { index: 0, kind: get('kind', 'any'), bar: !!get('bar'), w: screen.width, h: screen.height, zoom: p, screens: Number(get('screens', '1')), windows, last: { x: 100, y: 100, w: 300, h: 200 }, again: true, quick: !!get('quick'), delay: 5, active: true, pointer: get('at') ? get('at').split(',').map((n) => Number(n) * p) : null, video: !!get('video') };
    case 'capture_frame': return g.getImageData(0, 0, screen.width, screen.height).data.buffer;
    default: return null;
  }
}, { shouldMockEvents: true });
Object.assign((window as any).__TAURI_INTERNALS__, { convertFileSrc: (id: string) => (id.startsWith('@film/') ? made!.url : id.startsWith('@frame/') ? made!.frame(Number(id.split('/')[1])) : `${urls[id.replace('film', 'orders')]}#`) });

await import('../src/main');
