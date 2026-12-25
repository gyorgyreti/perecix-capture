// The editor's connection to the desktop app.
import { listen } from '@tauri-apps/api/event';
import { assetsOf } from '../editor/doc';
import type { Host, Item } from '../editor/host';
import { api, type AppItem } from './api';
import { app, set } from './info.svelte';
import { printPages } from './print';

const PNG = 'image/png';

/** The Rust side reads only PNG. */
async function asPng(picture: Blob): Promise<Blob> {
  if (picture.type === PNG) return picture;
  const b = await createImageBitmap(picture), c = document.createElement('canvas');
  c.width = b.width;
  c.height = b.height;
  c.getContext('2d')!.drawImage(b, 0, 0);
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('no picture'))), PNG));
}

export async function load(id: string) {
  const { assets, ...rest } = await api.open(id);
  const parts = await Promise.all(assets.map(async (n) => [n, new Blob([await api.asset(id, n)], { type: PNG })] as const));
  return { ...rest, assets: new Map(parts) };
}

export const appHost = (library: () => void): Host => ({
  settings: async () => {
    const s = app.info.settings;
    return { format: s.format, pdfNotes: s.pdf_notes, styles: s.styles };
  },
  keep: ({ format, pdfNotes, styles }) => set({ ...(format && { format }), ...(pdfNotes !== undefined && { pdf_notes: pdfNotes }), ...(styles && { styles }) }),
  recent: async () => (await api.items()).slice(0, 60),
  thumb: (i: Item) => api.thumb(i as AppItem),
  load,
  add: async (picture, name) => api.add(await asPng(picture), name),
  store: async (id, doc, assets, thumb, size) => {
    for (const [name, data] of assets) await api.part(id, name, await asPng(data));
    await api.part(id, 'thumb.png', thumb);
    await api.store(id, doc, [...new Set(assetsOf(doc))], [Math.round(size[0]), Math.round(size[1])]);
  },
  save: (item, file, format, ask) => api.save(file, item.id, format, ask),
  copy: (png) => api.copy(png),
  print: (pages, title) => printPages(pages, title, api.print),
  writeText: (text) => api.copyText(text),
  readClipboard: async () => {
    const p = await api.pasted();
    return { text: p.text ?? undefined, picture: p.picture ? new Blob([await api.pastedPicture()], { type: PNG }) : undefined };
  },
  library,
  onRecentChange: (f) => {
    const off = listen('library', f);
    return () => void off.then((g) => g());
  },
});
