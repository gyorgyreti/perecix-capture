// The editor's connection to the extension.
import { assetsOf, newDoc, newId } from '../../src/editor/doc';
import type { Host, Item, Settings } from '../../src/editor/host';
import { printPages } from '../../src/lib/print';
import { nameOf } from './plan';
import * as store from './store';

const urls = new Map<string, string>();
const defaults: Settings = { format: 'png', pdfNotes: true, styles: [] };
const settings = async (): Promise<Settings> => ({ ...defaults, ...(await chrome.storage.local.get('settings')).settings });

export const host: Host = {
  settings,
  keep: async (change) => chrome.storage.local.set({ settings: { ...(await settings()), ...change } }),
  recent: async () => {
    const all = await store.list();
    for (const m of all) {
      const key = `${m.id} ${m.version}`;
      if (!urls.has(key)) urls.set(key, URL.createObjectURL(m.thumb));
    }
    return all;
  },
  thumb: (i: Item) => urls.get(`${i.id} ${(i as store.Meta).version}`) ?? '',
  load: (id) => store.get(id),
  add: async (picture, name) => {
    const b = await createImageBitmap(picture), item = { id: newId(), name: nameOf(name, ''), at: Date.now(), w: b.width, h: b.height };
    const c = new OffscreenCanvas(Math.min(480, b.width), 1);
    c.height = Math.max(1, Math.round((c.width / b.width) * Math.min(b.height, b.width * 1.2)));
    c.getContext('2d')!.drawImage(b, 0, 0, c.width, (b.height * c.width) / b.width);
    await store.add(item, newDoc('base', b.width, b.height), picture, await c.convertToBlob({ type: 'image/png' }));
    return item;
  },
  store: (id, doc, assets, thumb, size) => store.store(id, doc, assets, new Set(assetsOf(doc)), thumb, size),
  save: async (item, file, format) => {
    const a = document.createElement('a'), name = `${nameOf(item.name, '')}.${format}`;
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    return name;
  },
  copy: (png) => navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]),
  print: (pages, title) => printPages(pages, title, () => window.print()),
  writeText: (text) => navigator.clipboard.writeText(text),
  remove: (item) => store.remove(item.id),
  onRecentChange: (f) => store.onChange(f),
};
