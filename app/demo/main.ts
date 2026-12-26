// The editor in a browser, with sample pictures and everything in memory: `npm run dev`, then /demo/?lang=hu&theme=dark
import { mount } from 'svelte';
import 'perecix-common/base.css';
import '../src/lib/base.css';
import { newDoc, type Doc } from '../src/editor/doc';
import type { Host, Item, Opened, Settings } from '../src/editor/host';
import Editor from '../src/editor/Editor.svelte';
import type { Lang } from '../src/lib/messages';
import { setLook } from '../src/lib/ui.svelte';
import { samples } from './samples';

const ask = new URLSearchParams(location.search);
setLook((ask.get('lang') as Lang) ?? 'en', ask.get('theme') ?? 'light');

const png = (c: HTMLCanvasElement) => new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'));
const items = new Map<string, Opened & { thumb: string }>();
let settings: Settings = { format: 'png', pdfNotes: true };
const changed = new Set<() => void>();
const saved: { name: string; blob: Blob }[] = [];

async function put(id: string, name: string, blob: Blob, unit: number, more: Partial<Item> = {}) {
  const b = await createImageBitmap(blob), doc: Doc = newDoc('base', b.width, b.height, unit);
  items.set(id, { id, name, at: Date.now() - items.size * 3.6e6, w: b.width, h: b.height, doc, assets: new Map([['base', blob]]), thumb: URL.createObjectURL(blob), ...more });
}

const host: Host = {
  settings: async () => settings,
  keep: async (c) => void (settings = { ...settings, ...c }),
  recent: async () => [...items.values()].sort((a, b) => b.at - a.at),
  thumb: (i) => items.get(i.id)!.thumb,
  load: async (id) => ({ ...items.get(id)!, assets: new Map(items.get(id)!.assets) }),
  add: async (blob, name) => {
    const id = `new${items.size}`;
    await put(id, name || 'Clipboard', blob, 1);
    items.get(id)!.at = Date.now();
    return items.get(id)!;
  },
  store: async (id, doc, assets, thumb) => {
    const i = items.get(id)!;
    i.doc = structuredClone(doc);
    for (const [k, v] of assets) i.assets.set(k, v);
    i.thumb = URL.createObjectURL(thumb);
  },
  save: async (item, blob, format) => {
    saved.push({ name: `${item.name}.${format}`, blob });
    return `${item.name}.${format}`;
  },
  copy: async (blob) => void saved.push({ name: 'clipboard.png', blob }),
  print: async (pages) => void saved.push({ name: `print ${pages.length}`, blob: await png(pages[0]) }),
  writeText: async () => {},
  library: () => {},
  onRecentChange: (f) => (changed.add(f), () => changed.delete(f)),
};

const k = Number(ask.get('k') ?? 1);
await put('orders', 'Orders', await png(samples.orders(k)), k, { app: 'Chrome', title: 'Sample Shop, orders' });
await put('map', 'Map', await png(samples.map(k)), k);
await put('chart', 'Visitors', await png(samples.chart(k)), k);
await put('phone', 'Shopping list', await png(samples.phone(k)), k);
await put('article', 'Sample Magazine', await png(samples.article(1)), 1, { url: 'https://example.com/magazine', title: 'Sample Magazine' });

mount(Editor, { target: document.getElementById('app')!, props: { host, id: ask.get('open') ?? 'orders', ready: (ed) => Object.assign(window, { ed, saved, items }) } });
