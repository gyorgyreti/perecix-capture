// Drawing on the video: the picture editor's own state, with the picture that is seen as its document. What it changes goes
// into the film, which keeps when each drawing is seen, and which has the one history of the cutter.
import { newDoc, nextStep, type Doc, type Shape } from '../editor/doc';
import { Asset } from '../editor/render';
import { DRAWING, Editor, type Tool } from '../editor/state.svelte';
import { appHost } from '../lib/app-host';
import type { Part } from '../lib/api';
import { changed, seenAt, spanOf, type Drawn } from './draws';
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
  #like: Part | null = null;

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
    const film = this.#film, now = () => seenAt(film.c.draws, film.t).map((d) => d.s);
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
  }

  // ---- What the picture editor does otherwise

  override change(next: Doc | null, tag = '') {
    const was = this.doc!, film = this.#film, c = film.c;
    if (!next || next === was) return;
    // A copy made by dragging has the name of the first one with something after it.
    const span = (s: Shape) => this.#like ?? c.draws.find((d) => s.id.startsWith(`${d.s.id}c`))?.at ?? spanOf(s.k, film.t, c.cuts, film.all);
    film.keep({ ...c, draws: changed(c.draws, was.shapes, next.shapes, span) }, c, tag);
    this.doc = next;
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
  /** A copy is seen as long as the one it was made of. */
  override duplicate() {
    this.#like = this.drawn?.at ?? null;
    super.duplicate();
    this.#like = null;
  }
  /** Only drawings: there are no pictures on a video. */
  override paste(text: string | undefined) {
    return super.paste(text, undefined);
  }
}
