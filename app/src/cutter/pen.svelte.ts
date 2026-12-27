// Drawing on the video: the picture editor's own state, with the picture that is seen as its document. What it changes goes
// into the film, which keeps when each drawing is seen, and which has the one history of the cutter.
import { newDoc, nextStep, type Doc, type Shape } from '../editor/doc';
import { Asset } from '../editor/render';
import { DRAWING, Editor, type Tool } from '../editor/state.svelte';
import { appHost } from '../lib/app-host';
import { changed, copyOf, fresh, goneAt, pointAt, seenAt, stops, swapped, unpointed, type Drawn, type Stop, type Which } from './draws';
import { eased, keyNear, lookAt, plain, type Coming, type Ease } from './motion';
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
  /** Its points in their order. */
  get stops(): Stop[] {
    return this.drawn ? stops(this.drawn, this.#film.all) : [];
  }
  /** The one that is picked: it is at the picture that is seen. */
  get stop(): Stop | null {
    return (!this.#film.playing && this.stops.filter((p) => p.t === this.#film.t).pop()) || null;
  }
  /** Is the selected drawing on the picture that is seen? */
  get seen() {
    const d = this.drawn, { t } = this.#film;
    return !!d && t >= d.at[0] && t < d.at[1];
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
  /**
   * The document has what is drawn on the picture that is seen now. While the video stands and is drawn on, all of them
   * are seen fully, also where they are just appearing. The selected one stays selected where it is not seen: its row still
   * shows its points.
   */
  follow() {
    const film = this.#film, now = () => seenAt(film.c.draws, film.t).map((d) => lookAt(d, film.t, !film.playing && this.on));
    if (this.writing && !now().some((s) => s.id === this.writing)) this.stopWriting();
    const shapes = now(), was = this.doc!.shapes;
    if (shapes.length !== was.length || shapes.some((s, i) => s !== was[i])) this.doc = { ...this.doc!, shapes };
    if (this.sel && !this.drawn) this.sel = null;
  }

  begin() {
    this.on = true;
  }
  end() {
    this.pick('cursor');
    this.on = false;
  }
  /** Picks a drawing on the time line. The video stays where it is. */
  choose(id: string) {
    const film = this.#film;
    if (this.writing !== id) this.stopWriting();
    film.clear();
    if (film.playing) film.go(film.t);
    this.on = true;
    this.tool = 'cursor';
    this.sel = id;
    this.follow();
  }

  // ---- The points of the selected one

  /** `f` gives `null` if there is nothing to change. */
  #swap(f: (d: Drawn, all: number) => Drawn | null) {
    const film = this.#film, d = this.drawn, next = d && f(d, film.all);
    if (!next || next === d) return;
    this.stopWriting();
    film.keep({ ...film.c, draws: swapped(film.c.draws, d.s.id, () => next) });
    this.follow();
  }
  /** Shows the picture of a point. */
  toStop(which: Which) {
    const film = this.#film, p = this.stops.find((q) => q.which === which);
    if (!p) return;
    this.stopWriting();
    film.clear();
    film.go(p.t);
    this.follow();
  }
  addStop() {
    this.#swap((d) => pointAt(d, this.#film.t));
  }
  /** It is on this picture for the last time. */
  disappear() {
    const { t } = this.#film, d = this.drawn;
    if (d && t > d.at[0]) this.#swap((q, all) => goneAt(q, t, all));
    this.toStop('out');
  }
  /** The picked point is taken away. If it is the only one, that is the whole drawing. */
  removeStop() {
    const p = this.stop;
    if (!p) return;
    if (this.stops.length === 1) return this.remove();
    this.#swap((d, all) => unpointed(d, p.which, all));
  }
  setIn(how?: Coming) {
    this.#swap(({ in: _, ...d }) => ({ ...d, ...(how && { in: how }) }));
  }
  setOut(how?: 'fade') {
    this.#swap(({ out: _, ...d }) => ({ ...d, ...(how && { out: how }) }));
  }
  /** Which of its `keys` is picked, if there is another one after it. */
  get leaving(): number {
    const p = this.stop, d = this.drawn, i = p?.which === 'in' ? 0 : p?.which;
    return typeof i === 'number' && d?.keys?.[i + 1] && d.keys[i + 1].t < d.at[1] ? i : -1;
  }
  setEase(ease: Ease) {
    const i = this.leaving;
    if (i >= 0) this.#swap((d) => eased(d, i, ease));
  }

  // ---- What the picture editor does otherwise

  override change(next: Doc | null, tag = '') {
    const was = this.doc!, film = this.#film, c = film.c;
    if (!next || next === was) return;
    // A copy made by dragging has the name of the first one with something after it.
    const made = (s: Shape): Drawn => {
      const from = this.#like ?? c.draws.find((d) => s.id.startsWith(`${d.s.id}c`));
      return from ? copyOf(from, s, film.t) : fresh(s, film.t, film.all);
    };
    const keys = this.drawn?.keys;
    film.keep({ ...c, draws: changed(c.draws, was.shapes, next.shapes, film.t, made) }, c, tag);
    this.doc = next;
    // It was put to another place: that is the place of a point, which is seen at once.
    const now = this.drawn?.keys;
    if (now && now !== keys && !this.writing) this.toStop(keyNear(now, film.t) || 'in');
  }
  /** While it is dragged all of it is seen. */
  override show(next: Doc) {
    super.show({ ...next, shapes: next.shapes.map((s) => (s.id === this.sel ? plain(s) : s)) });
  }
  /** Also where it is not seen. */
  override remove() {
    const film = this.#film, id = this.sel;
    if (!id) return;
    this.writing = null;
    film.keep({ ...film.c, draws: film.c.draws.filter((d) => d.s.id !== id) });
    this.sel = null;
    this.follow();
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
