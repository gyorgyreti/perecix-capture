// Drawing on the video: the picture editor's own state, with the picture that is seen as its document. What it changes goes
// into the film, which keeps when each drawing is seen, and which has the one history of the cutter.
import { newDoc, nextStep, type Doc, type Shape } from '../editor/doc';
import { Asset } from '../editor/render';
import { DRAWING, Editor, type Tool } from '../editor/state.svelte';
import { appHost } from '../lib/app-host';
import { kept } from './cuts';
import { changed, copyOf, seenAt, spanOf, swapped, type Drawn } from './draws';
import { eased, keyed, keyNear, lookAt, stands, still, without, type Ease, type Key } from './motion';
import type { Film } from './state.svelte';

export const TOOLS: Tool[][] = [['cursor'], [...DRAWING]];

/** A picture that changes: no smaller copies of it are kept. */
class Moving extends Asset {
  override at() {
    return this.image;
  }
}

export class Pen extends Editor {
  /** The tools are out. */
  on = $state(false);
  /** The player has shown a picture. */
  ready = $state(false);
  #film: Film;
  #ground = document.createElement('canvas');
  /** A copy is being made of this one. */
  #like: Drawn | null = null;
  /** The point that is picked, or the section that begins with it. */
  #mark = $state.raw<{ id: string; what: 'key' | 'section'; i: number } | null>(null);

  constructor(film: Film, unit: number) {
    super(appHost(() => {}));
    this.#film = film;
    const { w, h } = film.item;
    this.#ground.width = w;
    this.#ground.height = h;
    this.assets = new Map([['film', new Moving(this.#ground)]]);
    this.doc = newDoc('film', w, h, unit);
  }

  /** The drawing that is selected, with its time. */
  get drawn(): Drawn | null {
    return this.#film.c.draws.find((d) => d.s.id === this.sel) ?? null;
  }
  /** Its points, if it moves. */
  get keys(): Key[] | null {
    return this.drawn?.keys ?? null;
  }
  /** Which point is picked, or -1. As soon as another picture is seen, none is. */
  get key(): number {
    const m = this.#mark;
    return m?.what === 'key' && m.id === this.sel && this.keys?.[m.i]?.t === this.#film.t ? m.i : -1;
  }
  /** Which section is picked: the number of the point it begins with, or -1. */
  get section(): number {
    const m = this.#mark;
    return m?.what === 'section' && m.id === this.sel && this.keys?.[m.i + 1] ? m.i : -1;
  }
  get marked() {
    return this.key >= 0 || this.section >= 0;
  }
  unmark() {
    this.#mark = null;
  }
  /** Is there anything to draw over the player? */
  get needed() {
    return this.on || this.doc!.shapes.length > 0;
  }

  /** Takes the picture that the player shows. While it looks for another one it has none, so this one is kept. */
  see(player: HTMLVideoElement) {
    if (!this.needed || player.readyState < 2) return;
    this.#ground.getContext('2d')!.drawImage(player, 0, 0, this.#ground.width, this.#ground.height);
    this.ready = true;
    this.beat++;
  }
  /** The document has what is drawn on the picture that is seen now. */
  follow() {
    const film = this.#film, now = () => seenAt(film.c.draws, film.t).map((d) => lookAt(d, film.t));
    if (this.writing && !now().some((s) => s.id === this.writing)) this.stopWriting();
    const shapes = now(), was = this.doc!.shapes;
    if (shapes.length !== was.length || shapes.some((s, i) => s !== was[i])) this.doc = { ...this.doc!, shapes };
    if (this.sel && !this.shape) this.sel = null;
  }

  begin() {
    this.on = true;
  }
  end() {
    this.pick('cursor');
    this.on = false;
  }
  /** Picks a drawing on the time line, and shows it. */
  choose(id: string) {
    const film = this.#film, d = film.c.draws.find((q) => q.s.id === id);
    if (!d) return;
    if (this.writing !== id) this.stopWriting();
    film.clear();
    if (film.playing || film.t < d.at[0] || film.t >= d.at[1]) film.go(film.t >= d.at[0] && film.t < d.at[1] ? film.t : d.at[0]);
    this.follow();
    this.on = true;
    this.tool = 'cursor';
    this.sel = id;
    this.#mark = null;
  }

  // ---- Moving

  #swap(f: (d: Drawn) => Drawn) {
    const film = this.#film, id = this.sel;
    if (!id) return;
    this.stopWriting();
    film.keep({ ...film.c, draws: swapped(film.c.draws, id, f) });
    this.follow();
  }
  /** From now on it moves: its first point is at the beginning of its strip, which is shown. */
  startMoving() {
    const film = this.#film, d = this.drawn;
    if (!d || d.keys) return;
    const t = kept(film.c.cuts, film.all, d.at)[0]?.[0] ?? d.at[0];
    this.#swap((q) => ({ ...q, keys: keyed([], t, q.s) }));
    this.#mark = null;
    film.go(t);
    this.follow();
  }
  stopMoving() {
    if (this.keys) this.#swap((d) => still(d, this.#film.t));
    this.#mark = null;
  }
  /** A point where it is now: until here it does what it did, and goes on from here. */
  addKey() {
    const { t } = this.#film;
    if (!this.drawn) return;
    if (!this.keys) return this.startMoving();
    if (keyNear(this.keys, t) < 0) this.#swap((d) => ({ ...d, keys: keyed(d.keys!, t, lookAt(d, t)) }));
    this.toKey(this.sel!, keyNear(this.keys!, t));
  }
  /** Picks a point, and shows its picture. */
  toKey(id: string, i: number) {
    const film = this.#film, k = film.c.draws.find((d) => d.s.id === id)?.keys?.[i];
    if (!k) return;
    if (this.sel !== id) this.choose(id);
    this.stopWriting();
    film.clear();
    film.go(k.t);
    this.follow();
    this.#mark = { id, what: 'key', i };
  }
  toSection(id: string, i: number) {
    this.choose(id);
    this.#mark = { id, what: 'section', i };
  }
  removeKey() {
    const i = this.key;
    if (i < 0) return;
    this.#swap((d) => without(d, i));
    this.#mark = null;
  }
  setEase(ease: Ease) {
    const i = this.section;
    if (i >= 0) this.#swap((d) => eased(d, i, ease));
  }
  /** It stands still in the picked section. */
  get stands() {
    return this.section >= 0 && stands(this.drawn!, this.section);
  }

  // ---- What the picture editor does otherwise

  override change(next: Doc | null, tag = '') {
    const was = this.doc!, film = this.#film, c = film.c;
    if (!next || next === was) return;
    // A copy made by dragging has the name of the first one with something after it.
    const fresh = (s: Shape): Drawn => {
      const from = this.#like ?? c.draws.find((d) => s.id.startsWith(`${d.s.id}c`));
      return from ? copyOf(from, s, film.t) : { s, at: spanOf(s.k, film.t, c.cuts, film.all) };
    };
    const keys = this.keys;
    film.keep({ ...c, draws: changed(c.draws, was.shapes, next.shapes, film.t, fresh) }, c, tag);
    this.doc = next;
    // It was put to another place: that is the place of a point, which is seen at once.
    if (keys && this.keys && this.keys !== keys && !this.writing) this.toKey(this.sel!, keyNear(this.keys, film.t));
  }
  /** Beginning a text and writing it is one step, and one that was left empty is as if it had never been. */
  override stopWriting() {
    const wrote = !!this.writing;
    super.stopWriting();
    if (wrote) this.#film.forget();
  }
  override undo() {
    this.#film.undo();
  }
  override redo() {
    this.#film.redo();
  }
  override flush() {
    return this.#film.flush();
  }
  /** The numbers go on through the whole video. */
  protected override nextNumber() {
    return nextStep({ ...this.doc!, shapes: this.#film.c.draws.map((d) => d.s) });
  }
  /** A copy is seen as long as the one it was made of, and moves like that. */
  override duplicate() {
    this.#like = this.drawn;
    super.duplicate();
    this.#like = null;
  }
  /** Only drawings: there are no pictures on a video. */
  override paste(text: string | undefined) {
    return super.paste(text, undefined);
  }
}
