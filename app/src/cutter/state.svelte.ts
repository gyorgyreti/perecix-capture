// What is open in the cutter: the cuts and the drawings, what is selected, the player and the part of the time line that is seen.
// Everything is counted in pictures.
import { api, type AppItem, type FilmDoc, type Part } from '../lib/api';
import { FPS } from '../lib/time';
import { cutAt, ends, kept, length, moved, piece, readCuts, split, take, trimmed, type Cuts } from './cuts';
import { blank, shifted, stretched, swapped } from './draws';
import { rekeyed } from './motion';
import { Pen } from './pen.svelte';

/** At the largest zoom this many pictures are seen. */
const CLOSEST = FPS;
/** Before and after a cut this much is played. */
const AROUND = 2 * FPS;

export class Film {
  item: AppItem;
  all: number;
  c = $state.raw<Cuts>({ cuts: [], splits: [], draws: [] });
  /** The picture that is seen. */
  t = $state(0);
  sel = $state.raw<Part | null>(null);
  /** The cut that is picked. */
  picked = $state(-1);
  /** 1: the whole video is seen. */
  zoom = $state(1);
  /** The first picture that is seen on the time line. */
  view = $state(0);
  playing = $state(false);
  saved = $state(false);
  past = $state.raw<Cuts[]>([]);
  next = $state.raw<Cuts[]>([]);
  player: HTMLVideoElement | null = null;
  /** What draws on it. */
  readonly pen: Pen;
  #zoom = 1;
  /** Playing stops here, and `whole`: it does not jump over the cuts. */
  #stop: number | null = null;
  #whole = false;
  #frame = 0;
  #timer = 0;
  #unsaved = false;
  #tag = '';
  #time = 0;

  constructor(item: AppItem, doc: FilmDoc) {
    this.item = item;
    this.all = item.film!.pictures;
    this.#zoom = doc?.zoom ?? 1;
    this.c = readCuts(doc, this.all);
    this.t = this.ends[0];
    this.pen = new Pen(this, this.unit);
    this.pen.follow();
  }

  /**
   * What a line and a letter are measured in: how many pixels of it one point of the screen is, but more on a large one. A
   * video is seen smaller than the screen it was made of, and what is drawn on it still has to be read.
   */
  get unit() {
    return Math.max(this.#zoom || 1, Math.min(this.item.w / 1280, this.item.h / 720));
  }

  ends = $derived.by(() => ends(this.c.cuts, this.all));
  kept = $derived.by(() => kept(this.c.cuts, this.all));
  finished = $derived.by(() => length(this.kept));
  span = $derived.by(() => this.all / this.zoom);
  most = $derived.by(() => Math.max(1, this.all / CLOSEST));
  cut = $derived.by((): Part | null => this.c.cuts[this.picked] ?? null);
  left = $derived.by(() => !this.playing && cutAt(this.c.cuts, this.t) >= 0);

  // ---- Changes

  /**
   * A change that can be undone. `before`: what it was, if it has been changing while something was dragged. One with the
   * same `tag` soon after the last is the same step (typing, a slider).
   */
  keep(next: Cuts | null, before = this.c, tag = '') {
    if (!next) return false;
    const now = Date.now();
    if (!tag || tag !== this.#tag || now - this.#time > 1200) this.past = [...this.past.slice(-199), before];
    [this.#tag, this.#time] = [tag, now];
    this.next = [];
    this.c = next;
    this.#store();
    return true;
  }
  #store() {
    this.#unsaved = true;
    clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => void this.flush(), 400);
  }
  async flush() {
    clearTimeout(this.#timer);
    if (!this.#unsaved) return;
    this.#unsaved = false;
    try {
      await api.filmStore(this.item.id, { v: 1, zoom: this.#zoom, ...this.c });
      this.saved = true;
    } catch (e) {
      console.error(e);
      this.#unsaved = true;
    }
  }
  /** Steps with a text that has nothing in it yet are not kept, neither one that changed nothing. */
  forget() {
    const past = this.past.filter((c) => !blank(c.draws)), { c } = this, last: Cuts | undefined = past[past.length - 1];
    if (last && last.cuts === c.cuts && last.splits === c.splits && last.draws.length === c.draws.length && last.draws.every((d, i) => d === c.draws[i])) past.pop();
    this.past = past;
    this.#tag = '';
  }
  undo() {
    this.pen.stopWriting();
    const c: Cuts | undefined = this.past[this.past.length - 1];
    if (!c) return;
    [this.past, this.next, this.c] = [this.past.slice(0, -1), [...this.next, this.c], c];
    this.#turned();
  }
  redo() {
    const c: Cuts | undefined = this.next[this.next.length - 1];
    if (!c) return;
    [this.next, this.past, this.c] = [this.next.slice(0, -1), [...this.past, this.c], c];
    this.#turned();
  }
  #turned() {
    this.#tag = '';
    this.clear();
    this.pen.unmark();
    this.pen.follow();
    this.#store();
  }
  clear() {
    this.sel = null;
    this.picked = -1;
  }
  remove() {
    const s = this.sel;
    if (!s || !this.keep(take(this.c, s, this.all))) return;
    this.clear();
    this.go(Math.max(this.ends[0], Math.min(s[0] - 1, this.ends[1] - 1)));
  }
  back() {
    const cut = this.cut;
    if (!cut) return;
    this.keep({ ...this.c, cuts: this.c.cuts.filter((c) => c !== cut) });
    this.clear();
  }
  split() {
    if (this.keep(split(this.c, this.t, this.all))) this.clear();
  }
  restore() {
    if (this.c.cuts.length || this.c.splits.length || this.c.draws.length) this.keep({ cuts: [], splits: [], draws: [] });
    this.clear();
  }
  pick(t: number) {
    this.picked = cutAt(this.c.cuts, t);
    this.sel = this.picked < 0 ? piece(this.c, t, this.all) : null;
  }
  /** The beginning or the end of what is selected is the picture that is seen; that of a drawing, if one is selected. */
  mark(side: 'start' | 'end') {
    const { t, sel } = this, drawn = !sel && this.pen.drawn;
    if (drawn) return void this.keep({ ...this.c, draws: stretched(this.c.draws, drawn.s.id, side === 'start' ? 0 : 1, side === 'start' ? t : t + 1, this.all) });
    this.picked = -1;
    if (side === 'start') this.sel = [t, sel && sel[1] > t ? sel[1] : Math.min(this.all, t + FPS)];
    // The picture that is seen is the last one selected.
    else this.sel = [sel && sel[0] <= t ? sel[0] : Math.max(0, t + 1 - FPS), t + 1];
    if (this.sel[1] <= this.sel[0]) this.sel = null;
  }
  trim(from: Cuts, side: 'start' | 'end', t: number) {
    const r = trimmed(from, side, t, this.all);
    this.c = { ...this.c, cuts: r.cuts };
    this.clear();
    this.go(side === 'start' ? r.at : r.at - 1);
  }
  shift(from: Cuts, which: Part, side: 0 | 1, t: number) {
    const r = moved(from, which, side, t, this.all);
    this.c = { ...this.c, cuts: r.cuts };
    this.sel = null;
    this.picked = cutAt(r.cuts, side ? r.at - 1 : r.at);
    this.go(side ? r.at : r.at - 1);
  }
  /** An end of a drawing's time is dragged (0 or 1), or all of it by `t`; `stops` and `near`: where it is held. */
  retime(from: Cuts, id: string, how: 0 | 1 | 'whole', t: number, stops: number[] = [], near = 0) {
    this.c = { ...this.c, draws: how === 'whole' ? shifted(from.draws, id, t, this.all, stops, near) : stretched(from.draws, id, how, t, this.all) };
    const [a, b] = this.c.draws.find((d) => d.s.id === id)!.at;
    this.go(how === 1 ? b - 1 : how === 0 ? a : Math.max(a, Math.min(b - 1, this.t)));
  }
  /** A point of a drawing that moves is dragged. */
  rekey(from: Cuts, id: string, i: number, t: number) {
    this.c = { ...this.c, draws: swapped(from.draws, id, (d) => rekeyed(d, i, t)) };
    this.go(this.c.draws.find((d) => d.s.id === id)!.keys![i].t);
  }

  // ---- The player

  /** Shows this picture. */
  go(t: number, stay = false) {
    this.stop();
    this.t = Math.round(Math.max(0, Math.min(this.all - 1, t)));
    this.#seek(this.t);
    if (!stay) this.follow();
  }
  /** Between two pictures a player may show either: the middle of one is sure. */
  #seek(t: number) {
    if (this.player) this.player.currentTime = (t + 0.5) / FPS;
  }
  stop() {
    this.playing = false;
    this.#stop = null;
    this.#whole = false;
    cancelAnimationFrame(this.#frame);
    this.player?.pause();
  }
  toggle() {
    if (this.playing) {
      this.stop();
      return this.go(this.t);
    }
    const [a, b] = this.ends;
    this.#play(this.t >= b - 1 || this.t < a ? a : this.t);
  }
  playPart(part: Part) {
    this.#play(part[0], part[1], true);
  }
  playJoin(cut: Part) {
    const [a, b] = this.ends;
    this.#play(Math.max(a, cut[0] - AROUND), Math.min(b, cut[1] + AROUND));
  }
  #play(from: number, stop: number | null = null, whole = false) {
    const v = this.player;
    if (!v) return;
    this.stop();
    this.t = from;
    this.#stop = stop;
    this.#whole = whole;
    this.#seek(from);
    this.playing = true;
    void v.play().catch(() => this.stop());
    const step = () => {
      if (!this.playing) return;
      this.#frame = requestAnimationFrame(step);
      if (v.seeking) return;
      const end = this.#stop ?? this.ends[1], t = Math.floor(v.currentTime * FPS + 0.01), at = this.#whole ? -1 : cutAt(this.c.cuts, t);
      if (t >= end || v.ended) {
        this.go(Math.min(end, this.all) - 1);
      } else if (at >= 0) {
        this.#seek(this.c.cuts[at][1]);
      } else {
        this.t = t;
        this.follow();
      }
    };
    this.#frame = requestAnimationFrame(step);
  }

  // ---- What is seen of the time line

  look(from: number) {
    this.view = Math.max(0, Math.min(this.all - this.span, from));
  }
  /** Turns the page if the time is not on it. */
  follow() {
    if (this.t < this.view) this.look(this.playing ? this.t : this.t - this.span / 2);
    else if (this.t >= this.view + this.span) this.look(this.playing ? this.t : this.t - this.span / 2);
  }
  /** `around` stays where it is on the time line. */
  zoomTo(zoom: number, around = Math.max(this.view, Math.min(this.view + this.span, this.t))) {
    const at = (around - this.view) / this.span;
    this.zoom = Math.max(1, Math.min(this.most, zoom));
    this.look(around - at * this.span);
  }
}
