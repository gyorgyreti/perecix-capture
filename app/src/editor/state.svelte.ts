// The editor's state: the document with its history, the chosen tool and its settings, and saving.

import {
  assetsOf, corners, crop, intersect, makeFx, moveShape, newId, nextStep, place, readDoc, savedSize, STYLES, takeOut, turn, uncrop,
  type CoverMode, type Doc, type Fx, type Point, type Rect, type Shape, type Zone,
} from './doc';
import { a4Pages, blobOf, makeFile, thumbnail, type Format, type Notes, type PdfKind } from './export';
import type { Host, Item, Settings } from './host';
import { Asset, renderSaved, turned, type Assets } from './render';
import { t, ui } from '../lib/ui.svelte';

export const DRAWING = ['arrow', 'line', 'rect', 'ellipse', 'text', 'bubble', 'step', 'stamp', 'hi', 'pen', 'spot', 'cover'] as const;
export type Drawing = (typeof DRAWING)[number];
export type Tool = 'cursor' | Drawing | 'crop' | 'band' | 'size' | 'fx';

export const WIDTHS = [2.5, 4, 7];
export const TEXT_SIZES = [14, 20, 30];
export const STEP_SIZES = [12, 15, 21];
const MARK = 'perecix-capture-shape:';

export const isColored = (k: string) => ['arrow', 'line', 'rect', 'ellipse', 'text', 'bubble', 'step', 'hi', 'pen'].includes(k);
export const hasWidth = (k: string) => ['arrow', 'line', 'rect', 'ellipse', 'pen'].includes(k);
export const canBeHand = (k: string) => ['arrow', 'line', 'rect', 'ellipse'].includes(k);

export async function toAsset(blob: Blob): Promise<Asset> {
  return new Asset(await createImageBitmap(blob));
}

export class Editor {
  doc = $state.raw<Doc | null>(null);
  item = $state.raw<Item | null>(null);
  tool = $state<Tool>('cursor');
  sel = $state<string | null>(null);
  /** The text being written. */
  writing = $state<string | null>(null);
  color = $state<Record<string, string>>({ hi: '#F5B301' });
  width = $state(1);
  size = $state(1);
  hand = $state(false);
  cover = $state<CoverMode>('solid');
  stamp = $state('check');
  bandDir = $state<'h' | 'v'>('h');
  recent = $state.raw<Item[]>([]);
  settings = $state.raw<Settings>({ format: 'png', pdfNotes: false, styles: [] });
  /** A short message at the bottom. */
  note = $state<{ text: string; bad?: boolean } | null>(null);
  busy = $state(false);
  canUndo = $state(false);
  canRedo = $state(false);

  assets: Assets = new Map();
  private blobs = new Map<string, Blob>();
  private stored = new Set<string>();
  private past: Doc[] = [];
  private future: Doc[] = [];
  private lastTag = '';
  private lastTime = 0;
  private timer = 0;
  private saving: Promise<void> = Promise.resolve();
  private dirty = false;
  private clip: string | null = null;
  private noteTimer = 0;

  constructor(readonly host: Host) {}

  get shape(): Shape | null {
    return this.doc?.shapes.find((s) => s.id === this.sel) ?? null;
  }
  /** Whose settings the side panel shows: the selected shape's, or the tool's. */
  get kind(): string {
    return this.shape?.k ?? this.tool;
  }

  say(text: string, bad = false) {
    this.note = { text, bad };
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => (this.note = null), bad ? 6000 : 2200);
  }

  // ---- Opening

  async start(id: string | null) {
    this.settings = await this.host.settings();
    await this.refresh();
    if (id) await this.open(id);
  }

  async refresh() {
    this.recent = await this.host.recent();
  }

  async open(id: string) {
    if (this.item?.id === id) return;
    await this.flush();
    try {
      const o = await this.host.load(id), doc = readDoc(o.doc);
      if (!doc) throw new Error('unknown document');
      const assets: Assets = new Map();
      for (const [key, blob] of o.assets) assets.set(key, await toAsset(blob));
      if (!assets.has(doc.base.asset)) throw new Error('the original is missing');
      this.assets = assets;
      this.blobs = o.assets;
      this.stored = new Set(o.assets.keys());
      this.past = [];
      this.future = [];
      this.sel = this.writing = null;
      if (this.tool !== 'fx') this.tool = 'cursor';
      this.doc = doc;
      this.item = { id: o.id, name: o.name, at: o.at, w: o.w, h: o.h, app: o.app, title: o.title, url: o.url };
      this.flags();
    } catch (e) {
      console.error(e);
      this.say(t('loadFailed'), true);
    }
  }

  async openFile(file: Blob, name: string) {
    try {
      await createImageBitmap(file);
    } catch {
      return this.say(t('loadFailed'), true);
    }
    const item = await this.host.add(file, name);
    await this.refresh();
    await this.open(item.id);
  }

  // ---- Changes and history

  private flags() {
    this.canUndo = this.past.length > 0;
    this.canRedo = this.future.length > 0;
  }

  /** A change with the same tag soon after the last one is one step of the history (a slider, typing). */
  change(next: Doc | null, tag = '') {
    if (!next || !this.doc || next === this.doc) return;
    const now = Date.now();
    if (!tag || tag !== this.lastTag || now - this.lastTime > 1200) this.past.push(this.doc);
    if (this.past.length > 200) this.past.shift();
    this.lastTag = tag;
    this.lastTime = now;
    this.future = [];
    this.doc = next;
    this.touched();
  }

  /** While something is dragged: only shown. `settle` makes it one step. */
  show(next: Doc) {
    this.doc = next;
  }
  settle(from: Doc) {
    if (this.doc === from || !this.doc) return;
    const now = this.doc;
    this.doc = from;
    this.change(now);
  }

  private touched() {
    this.flags();
    this.dirty = true;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 700);
  }

  undo() {
    this.stopWriting();
    const d = this.past.pop();
    if (!d || !this.doc) return;
    this.future.push(this.doc);
    this.go(d);
  }
  redo() {
    const d = this.future.pop();
    if (!d || !this.doc) return;
    this.past.push(this.doc);
    this.go(d);
  }
  private go(d: Doc) {
    this.doc = d;
    this.lastTag = '';
    if (!this.shape) this.sel = null;
    this.touched();
  }

  /** Saves the document now, if it changed. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.dirty || !this.doc || !this.item) return this.saving;
    this.dirty = false;
    const doc = this.doc, item = this.item, { assets, blobs, stored } = this, used = new Set(assetsOf(doc));
    this.saving = this.saving.then(async () => {
      try {
        const fresh = new Map([...blobs].filter(([k]) => used.has(k) && !stored.has(k)));
        await this.host.store(item.id, doc, fresh, await thumbnail(doc, assets), savedSize(doc));
        // What this document does not use is not in the file any more; after an undo it has to be sent again.
        stored.clear();
        for (const k of used) stored.add(k);
        await this.refresh();
      } catch (e) {
        console.error(e);
        if (this.item?.id === item.id) this.dirty = true;
        this.say(t('unsaved'), true);
      }
    });
    return this.saving;
  }

  // ---- Shapes

  update(id: string, change: Partial<Shape>, tag = '') {
    if (this.doc) this.change({ ...this.doc, shapes: this.doc.shapes.map((s) => (s.id === id ? { ...s, ...change } : s)) }, tag && `${id}${tag}`);
  }

  colorOf = (k: string) => this.color[k] ?? this.color.all ?? '#D43D2A';

  /** The new shape a tool makes, with the tool's settings. */
  make(k: Drawing, [x, y]: Point): Shape {
    const u = this.doc!.unit, s: Shape = { id: newId(), k, x1: x, y1: y, x2: x, y2: y };
    if (isColored(k)) s.c = this.colorOf(k);
    if (hasWidth(k)) s.w = WIDTHS[this.width] * u;
    if (canBeHand(k) && this.hand) s.hand = true;
    if (k === 'pen') s.pts = [[x, y]];
    if (k === 'text' || k === 'bubble') { s.t = ''; s.size = TEXT_SIZES[this.size] * u; }
    if (k === 'step') { s.t = nextStep(this.doc!); s.size = STEP_SIZES[this.size] * u; }
    if (k === 'cover') s.mode = this.cover;
    if (k === 'stamp') s.t = this.stamp;
    return s;
  }

  setColor(c: string) {
    const s = this.shape, k = this.kind;
    // The highlighter keeps its own colour, everything else shares one.
    this.color[k === 'hi' ? 'hi' : 'all'] = c;
    if (s && isColored(s.k)) this.update(s.id, { c }, 'color');
  }
  setWidth(i: number) {
    this.width = i;
    const s = this.shape;
    if (s && hasWidth(s.k)) this.update(s.id, { w: WIDTHS[i] * this.doc!.unit });
  }
  setSize(i: number) {
    this.size = i;
    const s = this.shape;
    if (s?.size) this.update(s.id, { size: (s.k === 'step' ? STEP_SIZES : TEXT_SIZES)[i] * this.doc!.unit });
  }
  setHand(on: boolean) {
    this.hand = on;
    const s = this.shape;
    if (s && canBeHand(s.k)) this.update(s.id, { hand: on });
  }
  setCover(mode: CoverMode) {
    this.cover = mode;
    const s = this.shape;
    if (s?.k === 'cover') this.update(s.id, { mode });
  }
  setStamp(v: string) {
    this.stamp = v;
    const s = this.shape;
    if (s?.k === 'stamp') this.update(s.id, { t: v });
  }

  pick(tool: Tool) {
    this.stopWriting();
    this.tool = tool;
    this.sel = null;
  }

  stopWriting() {
    const id = this.writing;
    if (!id) return;
    this.writing = null;
    const s = this.doc?.shapes.find((q) => q.id === id);
    if (s && !s.t?.trim()) {
      this.sel = null;
      this.change({ ...this.doc!, shapes: this.doc!.shapes.filter((q) => q.id !== id) }, `${id}text`);
    }
  }

  remove() {
    if (!this.doc || !this.sel) return;
    this.writing = null;
    this.change({ ...this.doc, shapes: this.doc.shapes.filter((s) => s.id !== this.sel) });
    this.sel = null;
  }

  private addCopy(s: Shape) {
    const d = 14 * this.doc!.unit, copy = moveShape({ ...s, id: newId() }, d, d);
    if (s.k === 'step') copy.t = nextStep(this.doc!);
    this.change({ ...this.doc!, shapes: [...this.doc!.shapes, copy] });
    this.sel = copy.id;
    return copy;
  }
  duplicate() {
    if (this.shape) this.addCopy(this.shape);
  }
  copyShape() {
    if (!this.shape) return;
    this.clip = MARK + JSON.stringify(this.shape);
    this.host.writeText(this.clip).catch(() => {});
  }

  async paste(text: string | undefined, picture: Blob | undefined) {
    const mark = text?.startsWith(MARK) ? text : !picture && !text ? this.clip : null;
    if (mark && this.doc) {
      try {
        const s = JSON.parse(mark.slice(MARK.length)) as Shape;
        if (s.pic && !this.assets.has(s.pic)) return;
        // The next paste goes a bit further.
        const copy = this.addCopy(s);
        this.clip = MARK + JSON.stringify(copy);
        this.host.writeText(this.clip).catch(() => {});
        this.tool = 'cursor';
      } catch {
        // Not one of ours.
      }
    } else if (picture) {
      if (this.doc) await this.putBlob(picture, 'on');
      else await this.openFile(picture, '');
    }
  }

  // ---- Another picture on this one, or beside it

  private async putBlob(blob: Blob, zone: Zone, at?: Point) {
    if (!this.doc) return;
    let a: Asset;
    try {
      a = await toAsset(blob);
    } catch {
      return this.say(t('loadFailed'), true);
    }
    const key = newId();
    this.assets.set(key, a);
    this.blobs.set(key, blob);
    const r = place(this.doc, { asset: key, w: a.w, h: a.h }, zone, at);
    this.change(r.doc);
    this.tool = 'cursor';
    this.sel = r.id;
  }
  async putFile(file: Blob, zone: Zone, at?: Point) {
    await this.putBlob(file, zone, at);
  }
  /** An earlier picture goes on as it looks now, with its drawings and effects. */
  async putItem(id: string, zone: Zone, at?: Point) {
    try {
      const o = await this.host.load(id), doc = readDoc(o.doc);
      if (!doc) throw new Error('unknown document');
      const assets: Assets = new Map();
      for (const [key, blob] of o.assets) assets.set(key, await toAsset(blob));
      await this.putBlob(await blobOf(renderSaved(doc, assets), 'image/png'), zone, at);
    } catch (e) {
      console.error(e);
      this.say(t('loadFailed'), true);
    }
  }

  // ---- The whole picture

  crop(area: Rect) {
    if (this.doc) this.change(crop(this.doc, area));
  }
  uncrop() {
    if (this.doc) this.change(uncrop(this.doc));
  }
  takeOut(a: number, b: number) {
    if (this.doc) this.change(takeOut(this.doc, this.bandDir, a, b));
  }

  async turn(how: 'right' | 'left' | 'mirror') {
    const doc = this.doc;
    if (!doc) return;
    const names: Record<string, string> = {};
    for (const key of new Set(assetsOf(doc))) {
      const a = this.assets.get(key);
      if (!a) return;
      const made = turned(a, how), id = newId();
      names[key] = id;
      this.assets.set(id, made);
      this.blobs.set(id, await blobOf(made.image as HTMLCanvasElement, 'image/png'));
    }
    this.sel = null;
    this.change(turn(doc, how, names));
  }

  /** The effects the panel edits: the selected picture's, or the whole's. */
  get fx(): Fx {
    return this.shape?.k === 'img' ? this.shape.fx ?? makeFx() : this.doc!.fx;
  }
  setFx<K extends keyof Fx>(k: K, change: Partial<Fx[K]>) {
    if (!this.doc) return;
    const fx = { ...this.fx, [k]: { ...this.fx[k], ...change } }, tag = `fx-${k}-${Object.keys(change).join()}`;
    if (this.shape?.k === 'img') this.update(this.shape.id, { fx }, tag);
    else this.change({ ...this.doc, fx, style: undefined }, tag);
  }
  setStyle(name: string, fx: Fx) {
    if (!this.doc) return;
    if (this.shape?.k === 'img') this.update(this.shape.id, { fx });
    else this.change({ ...this.doc, fx, style: name });
  }
  ready(key: string): Fx {
    return makeFx(structuredClone(STYLES.find((s) => s[0] === key)?.[1] ?? {}));
  }
  async keepStyle() {
    const taken = this.settings.styles.map((s) => s.name);
    let n = 1;
    while (taken.includes(`${t('ownStyle')} ${n}`)) n++;
    const name = `${t('ownStyle')} ${n}`, styles = [...this.settings.styles, { name, fx: structuredClone(this.doc!.fx) }];
    this.settings = { ...this.settings, styles };
    this.doc = { ...this.doc!, style: name };
    await this.host.keep({ styles });
  }
  async dropStyle(name: string) {
    const styles = this.settings.styles.filter((s) => s.name !== name);
    this.settings = { ...this.settings, styles };
    await this.host.keep({ styles });
  }

  // ---- Files

  private notes(): Notes {
    const i = this.item!, date = new Intl.DateTimeFormat(ui.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(i.at);
    return { title: i.title || i.name, url: i.url, date };
  }

  private async work(f: () => Promise<string | null | void>) {
    if (!this.doc || !this.item || this.busy) return;
    this.stopWriting();
    this.busy = true;
    try {
      const said = await f();
      if (said) this.say(said);
    } catch (e) {
      console.error(e);
      this.say(t('failed'), true);
    } finally {
      this.busy = false;
    }
  }

  save(format: Format = this.settings.format, ask = false, pdf: PdfKind = 'one') {
    return this.work(async () => {
      await this.flush();
      const file = await makeFile(this.doc!, this.assets, format, this.notes(), { kind: pdf, notes: this.settings.pdfNotes });
      const name = await this.host.save(this.item!, file, format, ask);
      return name && `${t('saved')}: ${name}`;
    });
  }
  copy() {
    return this.work(async () => {
      await this.host.copy(await makeFile(this.doc!, this.assets, 'png', this.notes()));
      return t('copied');
    });
  }
  print() {
    return this.work(() => this.host.print(a4Pages(this.doc!, this.assets, this.settings.pdfNotes ? this.notes() : null), this.item!.name));
  }

  /** Is the selected shape outside of what is seen? */
  get hidden() {
    return !!this.shape && !!this.doc && !intersect(corners(this.shape), this.doc.rect);
  }
}
