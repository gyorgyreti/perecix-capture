// The extension's pictures, in the browser's own database on this computer.
import type { Doc } from '../../src/editor/doc';
import type { Item } from '../../src/editor/host';

export interface Meta extends Item {
  thumb: Blob;
  version: number;
  /** The page was longer than the longest possible picture. */
  cut?: boolean;
}
interface Data { id: string; doc: Doc; assets: Map<string, Blob> }

let base: Promise<IDBDatabase> | null = null;
const db = () => (base ??= new Promise((ok, no) => {
  const r = indexedDB.open('pictures', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('meta', { keyPath: 'id' }).createIndex('at', 'at');
    r.result.createObjectStore('data', { keyPath: 'id' });
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
}));
const said = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function both(f: (meta: IDBObjectStore, data: IDBObjectStore) => void) {
  const t = (await db()).transaction(['meta', 'data'], 'readwrite');
  f(t.objectStore('meta'), t.objectStore('data'));
  await new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); });
  news.postMessage(0);
}

/** Tells the other open editors that something changed. */
const news = new BroadcastChannel('pictures');
export function onChange(f: () => void): () => void {
  const c = new BroadcastChannel('pictures');
  c.onmessage = f;
  return () => c.close();
}

export const list = async (): Promise<Meta[]> => (await said<Meta[]>((await db()).transaction('meta').objectStore('meta').index('at').getAll())).reverse();

export async function get(id: string): Promise<Meta & Data> {
  const t = (await db()).transaction(['meta', 'data']);
  const [m, d] = await Promise.all([said<Meta | undefined>(t.objectStore('meta').get(id)), said<Data | undefined>(t.objectStore('data').get(id))]);
  if (!m || !d) throw new Error('this picture is not there any more');
  return { ...m, ...d };
}

export async function add(item: Item, doc: Doc, base: Blob, thumb: Blob) {
  await both((meta, data) => {
    meta.put({ ...item, thumb, version: 1 });
    data.put({ id: item.id, doc, assets: new Map([[doc.base.asset, base]]) });
  });
}

export async function store(id: string, doc: Doc, fresh: Map<string, Blob>, used: Set<string>, thumb: Blob, [w, h]: [number, number]) {
  const { assets, doc: _, ...meta } = await get(id);
  const all = new Map([...assets, ...fresh].filter(([k]) => used.has(k)));
  await both((m, d) => {
    m.put({ ...meta, w: Math.round(w), h: Math.round(h), thumb, version: meta.version + 1 });
    d.put({ id, doc, assets: all });
  });
}

export const remove = (id: string) => both((m, d) => { m.delete(id); d.delete(id); });
