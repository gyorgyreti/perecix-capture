// Drawing on the video: the picture editor's own state, with the picture that is seen as its document. What it changes goes
// into the film, which keeps when each drawing is seen, and which has the one history of the cutter.
import { newDoc, nextStep, type Doc, type Shape } from '../editor/doc';
import { Asset } from '../editor/render';
import { DRAWING, Editor, type Tool } from '../editor/state.svelte';
import { appHost } from '../lib/app-host';
import { changed, copyOf, fresh, LONGEST, pointAt, repointed, seenAt, stops, swapped, unpointed, type Drawn, type Stop, type Which } from './draws';
import { eased, goesOn, keyNear, lasts, LASTS, lookAt, plain, stands, type Coming, type Ease } from './motion';
import type { Film } from './state.svelte';

export const TOOLS: Tool[][] = [['cursor'], [...DRAWING]];

/** A picture that changes: no smaller copies of it are kept. */
class Moving extends Asset {
  override at() {
    return this.image;
  }
}

/** In pictures, whole tenths of a second; the same if it can't be more or less. */
export function longer(d: Drawn, side: 'in' | 'out', by: 1 | -1): number {
  const now = lasts(d, side), to = (Math.round(now / 3) + by) * 3;
  return to < 3 || to > Math.min(LONGEST, (d.at[1] - d.at[0]) >> 1) ? now : to;
}

export class Pen extends Editor {
  /** The tools are out. */
  on = $state(false);
  /** The player has shown a picture. */
  ready = $state(false);
  #film: Film;
  /** The point whose settings are shown, and of which drawing. */
  #picked = $state.raw<{ id: string; which: Which } | null>(null);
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
  /** The one that was picked; only while its picture is seen. */
  get stop(): Stop | null {
    const p = this.#picked, { t, playing } = this.#film;
    return (!playing && p?.id === this.sel && this.stops.find((q) => q.which === p?.which && q.t === t)) || null;
  }
  leaveStop() {
    this.#picked = null;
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
    if (this.#picked && !this.stop) this.#picked = null;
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
  /** Picks a point, and shows its picture. */
  toStop(which: Which) {
    const film = this.#film, p = this.stops.find((q) => q.which === which), id = this.sel;
    if (!p || !id) return;
    this.stopWriting();
    film.clear();
    film.go(p.t);
    this.#picked = { id, which };
    this.follow();
  }
  addStop() {
    const { t } = this.#film;
    this.#swap((d) => pointAt(d, t));
    this.toStop(this.stops.find((p) => p.t === t)?.which ?? 'in');
  }
  /** It is on this picture for the last time. */
  disappear() {
    const { t } = this.#film, d = this.drawn;
    if (!d || t <= d.at[0]) return;
    this.#swap((q, all) => repointed(q, 'out', t, all));
    this.toStop('out');
  }
  /** The picked point is taken away. A drawing that only appears and disappears is removed as a whole. */
  removeStop() {
    const p = this.stop, d = this.drawn;
    if (p && p.which !== 'in') this.#swap((q, all) => unpointed(q, p.which, all));
    else if (d && !d.keys && d.at[1] === this.#film.all) this.remove();
  }
  setIn(how?: Coming) {
    this.#swap((d) => {
      const { in: was, inFor, ...rest } = d;
      return was === how ? d : { ...rest, ...(how && { in: how, inFor: (was && inFor) ?? LASTS }) };
    });
  }
  setOut(how?: 'fade') {
    this.#swap((d) => {
      const { out: was, outFor: _, ...rest } = d;
      return was === how ? d : { ...rest, ...(how && { out: how, outFor: LASTS }) };
    });
  }
  /** It appears or disappears longer or shorter, by tenths of a second. */
  last(side: 'in' | 'out', by: 1 | -1) {
    this.#swap((d) => (longer(d, side, by) === lasts(d, side) ? d : { ...d, [side === 'in' ? 'inFor' : 'outFor']: longer(d, side, by) }));
  }
  setEase(ease: Ease) {
    const which = this.stop?.which, i = which === 'in' ? 0 : which;
    if (typeof i === 'number') this.#swap((d) => (goesOn(d, i) && !stands(d, i) ? eased(d, i, ease) : d));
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
    // It was put to another place: that is the place of a point, and its picture is seen at once.
    const now = this.drawn?.keys, i = now && now !== keys && !this.writing ? keyNear(now, film.t) : -1;
    if (i >= 0) film.go(now![i].t);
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
