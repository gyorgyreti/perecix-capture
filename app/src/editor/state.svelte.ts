// The editor's state: the document with its history, the chosen tool and its settings, and saving.

import {
  assetsOf, contentToOut, corners, crop, hasEmpty, intersect, layout, makeFx, moveShape, newId, nextStep, place, readDoc, readShape, ROUGH, savedSize,
  takeOut, turn, uncrop, withShapes, type CoverMode, type Doc, type End, type Fx, type Point, type Rect, type Shape, type Zone,
} from './doc';
import { a4Pages, blobOf, makeFile, thumbnail, type Format, type Notes, type PdfKind } from './export';
import type { Host, Item, Settings } from './host';
import { Asset, cutPart, drawnIn, renderSaved, turned, type Assets } from './render';
import { isText } from './text';
import { usable } from './fonts';
import { t, ui } from '../lib/ui.svelte';

export const DRAWING = ['arrow', 'rect', 'ellipse', 'text', 'bubble', 'step', 'stamp', 'hi', 'pen', 'spot', 'cover'] as const;
export type Drawing = (typeof DRAWING)[number];
export type Tool = 'cursor' | 'select' | Drawing | 'crop' | 'band' | 'size' | 'fx';

export const WIDTHS = [2.5, 4, 7];
export const TEXT_SIZES = [14, 20, 30];
export const STEP_SIZES = [12, 15, 21];
export type TextLook = Pick<Shape, 'font' | 'bold' | 'italic' | 'under' | 'align' | 'valign' | 'pad' | 'line' | 'shade' | 'op'> & { size: number };
const MARK = 'perecix-capture-shape:';

export const isColored = (k: string) => ['arrow', 'rect', 'ellipse', 'text', 'bubble', 'step', 'hi', 'pen'].includes(k);
export const hasWidth = (k: string) => ['arrow', 'rect', 'ellipse', 'pen'].includes(k);
export const canBeHand = (k: string) => ['arrow', 'rect', 'ellipse'].includes(k);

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
  /** Something is being set in the side panel: the writing does not end, although the field is left. */
  setting = false;
  /** Goes on when the picture itself has changed (a video), so that it is drawn again. */
  beat = $state(0);
  /** What a new text and a new bubble will be like; the sizes in points of the screen. */
  looks = $state.raw<Record<'text' | 'bubble', TextLook>>({ text: { size: TEXT_SIZES[1] }, bubble: { size: TEXT_SIZES[1] } });
  /** The fonts of this computer, once they were needed. */
  fonts = $state.raw<string[] | null>(null);
  color = $state<Record<string, string>>({ hi: '#F5B301' });
  width = $state(1);
  size = $state(1);
  hand = $state(false);
  rough = $state(ROUGH);
  ends = $state.raw<[End, End]>(['none', 'arrow']);
  oval = $state(false);
  /** The selected part of the picture. */
  area = $state.raw<Rect | null>(null);
  cover = $state<CoverMode>('solid');
  stamp = $state('check');
  bandDir = $state<'h' | 'v'>('h');
  recent = $state.raw<Item[]>([]);
  settings = $state.raw<Settings>({ format: 'png', pdfNotes: false });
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
  /** The picture being opened. */
  private opening = '';
  /** Pictures that are still being written into a file. */
  private making: Promise<unknown> = Promise.resolve();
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
    // Asked for twice (at the start and by a message), it would be loaded over what was already done on it.
    if ((this.opening || this.item?.id) === id) return;
    this.opening = id;
    if (this.tool !== 'fx') this.tool = 'cursor';
    await this.flush();
    try {
      const o = await this.host.load(id), doc = readDoc(o.doc);
      if (!doc) throw new Error('unknown document');
      const assets: Assets = new Map();
      for (const [key, blob] of o.assets) assets.set(key, await toAsset(blob));
      if (!assets.has(doc.base.asset)) throw new Error('the original is missing');
      if (this.opening !== id) return;
      // A picture with transparent parts stays so, unless paper was put under it.
      if (doc.paper === '#ffffff' && !hasEmpty(doc) && assets.get(doc.base.asset)!.clear) doc.paper = '';
      this.assets = assets;
      this.blobs = o.assets;
      this.stored = new Set(o.assets.keys());
      this.making = Promise.resolve();
      this.past = [];
      this.future = [];
      this.sel = this.writing = this.area = null;
      this.doc = doc;
      this.item = { id: o.id, name: o.name, at: o.at, w: o.w, h: o.h, app: o.app, title: o.title, url: o.url };
      this.flags();
    } catch (e) {
      console.error(e);
      this.say(t('loadFailed'), true);
    } finally {
      if (this.opening === id) this.opening = '';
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
    this.area = null;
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
        await this.making;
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
    this.reshape(id, (s) => ({ ...s, ...change }), tag);
  }
  reshape(id: string, f: (s: Shape) => Shape, tag = '') {
    if (this.doc) this.change(withShapes(this.doc, (l) => l.map((s) => (s.id === id ? f(s) : s))), tag && `${id}${tag}`);
  }

  protected nextNumber() {
    return nextStep(this.doc!);
  }

  colorOf = (k: string) => this.color[k] ?? this.color.all ?? '#D43D2A';

  /** The new shape a tool makes, with the tool's settings. */
  make(k: Drawing, [x, y]: Point): Shape {
    const u = this.doc!.unit, s: Shape = { id: newId(), k, x1: x, y1: y, x2: x, y2: y };
    if (isColored(k)) s.c = this.colorOf(k);
    if (hasWidth(k)) s.w = WIDTHS[this.width] * u;
    if (canBeHand(k) && this.hand) Object.assign(s, { hand: true, rough: this.rough });
    if (k === 'arrow') s.ends = this.ends;
    if (k === 'spot' && this.oval) s.oval = true;
    if (k === 'pen') s.pts = [[x, y]];
    if (isText(k)) Object.assign(s, { t: '' }, this.inPixels(this.looks[k]));
    if (k === 'step') { s.t = this.nextNumber(); s.size = STEP_SIZES[this.size] * u; }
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
    if (s?.k === 'step') this.update(s.id, { size: STEP_SIZES[i] * this.doc!.unit });
  }
  private inPixels(l: Partial<TextLook>): Partial<Shape> {
    const u = this.doc!.unit;
    return { ...l, ...(l.size && { size: l.size * u }), ...(l.pad !== undefined && { pad: l.pad * u }) };
  }
  /** What the panel shows of the letters. */
  get look(): TextLook {
    const s = this.shape, k = this.kind, u = this.doc!.unit;
    if (s && isText(s.k)) return { ...s, size: (s.size ?? 16) / u, pad: (s.pad ?? 0) / u };
    return this.looks[isText(k) ? k : 'text'];
  }
  setLook(change: Partial<TextLook>, tag = '') {
    const s = this.shape, k = this.kind;
    if (!isText(k)) return;
    this.looks = { ...this.looks, [k]: { ...this.looks[k], ...change } };
    if (s) this.update(s.id, this.inPixels(change), tag);
  }
  async findFonts() {
    this.fonts ??= usable(await this.host.fonts?.().catch(() => undefined));
  }
  setHand(on: boolean) {
    this.hand = on;
    const s = this.shape;
    if (s && canBeHand(s.k)) this.update(s.id, { hand: on, rough: s.rough ?? this.rough });
  }
  setRough(rough: number) {
    this.rough = rough;
    const s = this.shape;
    if (s && canBeHand(s.k)) this.update(s.id, { rough }, 'rough');
  }
  setEnd(i: 0 | 1, end: End) {
    const s = this.shape, [a, b] = (s?.k === 'arrow' && s.ends) || this.ends;
    this.ends = i ? [a, end] : [end, b];
    if (s?.k === 'arrow') this.update(s.id, { ends: this.ends });
  }
  setOval(oval: boolean) {
    this.oval = oval;
    const s = this.shape;
    if (s?.k === 'spot') this.update(s.id, { oval });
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
    this.sel = this.area = null;
  }

  stopWriting() {
    const id = this.writing;
    if (!id) return;
    this.writing = null;
    const s = this.doc?.shapes.find((q) => q.id === id);
    this.setting = false;
    if (s && !s.t?.trim()) {
      this.sel = null;
      this.change({ ...this.doc!, shapes: this.doc!.shapes.filter((q) => q.id !== id) }, `${id}text`);
    }
  }

  remove() {
    if (!this.doc || !this.sel) return;
    this.writing = null;
    this.change(withShapes(this.doc, (l) => l.filter((s) => s.id !== this.sel)));
    this.sel = null;
  }

  private addCopy(s: Shape) {
    const d = 14 * this.doc!.unit, copy = moveShape({ ...s, id: newId() }, d, d);
    if (s.k === 'step') copy.t = this.nextNumber();
    this.change(withShapes(this.doc!, (l) => [...l, copy]));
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
        const s = readShape(JSON.parse(mark.slice(MARK.length)));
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

  // ---- The selected part of the picture

  /** What is left when a part is taken out: nothing is there any more, neither the drawings that were wholly in it. */
  private without(area: Rect, taken: Shape[]): Doc {
    const [x1, y1, w, h] = area, hole: Shape = { id: newId(), k: 'hole', x1, y1, x2: x1 + w, y2: y1 + h };
    return withShapes(this.doc!, (l) => [...l.filter((s) => !taken.some((q) => q.id === s.id)), hole]);
  }
  /** Makes the selected part a picture that can be moved; `leave`: a copy of it, the original stays too. Not a step of the history yet. */
  lift(leave: boolean): { doc: Doc; id: string } | null {
    if (!this.doc || !this.area) return null;
    const area = this.area, { part, taken } = cutPart(this.doc, this.assets, area), key = newId(), id = newId(), [x1, y1, w, h] = area, { blobs } = this;
    this.assets.set(key, new Asset(part));
    this.making = Promise.all([this.making, blobOf(part, 'image/png').then((b) => blobs.set(key, b))]);
    const doc = leave ? this.doc : this.without(area, taken), piece: Shape = { id, k: 'img', pic: key, fx: makeFx(), x1, y1, x2: x1 + w, y2: y1 + h };
    this.area = null;
    return { id, doc: withShapes(doc, (l) => [...l, piece]) };
  }
  erase() {
    if (!this.doc || !this.area) return;
    this.change(this.without(this.area, drawnIn(this.doc, this.area)));
    this.area = null;
  }
  fillHoles() {
    if (this.doc) this.change({ ...this.doc, shapes: this.doc.shapes.filter((s) => s.k !== 'hole') });
  }
  selectAll() {
    if (!this.doc) return;
    this.pick('select');
    this.area = this.doc.rect;
  }
  /** Exactly what is seen there, with the drawings and effects. */
  copyArea() {
    return this.work(async () => {
      const doc = this.doc!, area = this.area, l = layout(doc);
      if (!area) return;
      const k = doc.scale, a = contentToOut(l, [area[0], area[1]]), b = contentToOut(l, [area[0] + area[2], area[1] + area[3]]);
      const x = Math.round(a[0] * k), y = Math.round(a[1] * k);
      await this.host.copy(await blobOf(renderSaved(doc, this.assets, [x, y, Math.max(1, Math.round(b[0] * k) - x), Math.max(1, Math.round(b[1] * k) - y)]), 'image/png'));
      return t('copied');
    });
  }
  async cutArea() {
    const area = this.area;
    await this.copyArea();
    // Only if it is really on the clipboard.
    if (area && this.area === area && !this.note?.bad) this.erase();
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
    this.area = null;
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
    else this.change({ ...this.doc, fx }, tag);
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
