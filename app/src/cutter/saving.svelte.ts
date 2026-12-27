// Saving goes on while the cutter shows something else.
import { listen } from '@tauri-apps/api/event';
import { api, type Part } from '../lib/api';
import { length } from './cuts';
import type { Drawn } from './draws';
import { layersOf } from './layers';

export interface Job {
  state: 'run' | 'done' | 'failed';
  gif: boolean;
  /** 0 to 1 */
  done: number;
  /** Seconds, once it can be told. */
  left: number | null;
  file: string;
  size: number;
  problem: string;
}

export const jobs = $state<Record<string, Job>>({});

/** A GIF has every third picture, see `GIF_EVERY` in export.rs. */
const GIF_EVERY = 3;
const began = new Map<string, number>();
/** Of those being saved: how much of the work was to draw what moves on them. */
const drawing = new Map<string, number>();
const stopped = new Set<string>();

function progress(id: string, done: number) {
  const j = jobs[id], ms = Date.now() - (began.get(id) ?? Date.now());
  if (j?.state !== 'run') return;
  j.done = done;
  j.left = done > 0.03 && ms > 400 ? Math.max(1, Math.round((ms / 1000) * (1 / done - 1))) : null;
}
void listen<{ id: string; done: number }>('film', ({ payload: { id, done } }) => {
  const first = drawing.get(id) ?? 0;
  progress(id, first + (1 - first) * done);
  // It was stopped before the saving itself began.
  if (stopped.has(id)) void api.filmStop(id);
});

export function stop(id: string) {
  stopped.add(id);
  void api.filmStop(id);
}

/** `drawn`: what is drawn on it, on pictures of this size. */
export async function save(order: { id: string; keep: Part[]; gif: boolean; small: boolean; sound: boolean; name: string }, drawn: { draws: Drawn[]; w: number; h: number; unit: number }) {
  const { id, gif } = order;
  jobs[id] = { state: 'run', gif, done: 0, left: null, file: '', size: 0, problem: '' };
  began.set(id, Date.now());
  stopped.delete(id);
  drawing.set(id, 0);
  const goOn = (done: number, layers: number) => {
    const first = Math.min(0.5, layers / length(order.keep));
    drawing.set(id, first);
    progress(id, first * done);
    return !stopped.has(id);
  };
  try {
    const made = await layersOf(drawn.draws, order.keep, drawn.w, drawn.h, drawn.unit, gif ? GIF_EVERY : 1, goOn);
    if (!made) throw 'stopped';
    const { over, parts } = made;
    for (const [name, picture] of parts) await api.part(id, name, picture);
    const r = await api.filmSave({ ...order, over });
    Object.assign(jobs[id], { state: 'done', done: 1, file: r.name, size: r.size });
  } catch (e) {
    if (e === 'stopped') delete jobs[id];
    else Object.assign(jobs[id], { state: 'failed', problem: typeof e === 'string' ? e : '' });
  }
}
