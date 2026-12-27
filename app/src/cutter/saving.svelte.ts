// Saving goes on while the cutter shows something else.
import { listen } from '@tauri-apps/api/event';
import { api, type Part } from '../lib/api';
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

const began = new Map<string, number>();
void listen<{ id: string; done: number }>('film', ({ payload: { id, done } }) => {
  const j = jobs[id], ms = Date.now() - (began.get(id) ?? Date.now());
  if (j?.state !== 'run') return;
  j.done = done;
  j.left = done > 0.03 && ms > 400 ? Math.max(1, Math.round((ms / 1000) * (1 / done - 1))) : null;
});

/** `drawn`: what is drawn on it, on pictures of this size. */
export async function save(order: { id: string; keep: Part[]; gif: boolean; small: boolean; sound: boolean; name: string }, drawn: { draws: Drawn[]; w: number; h: number; unit: number }) {
  const { id, gif } = order;
  jobs[id] = { state: 'run', gif, done: 0, left: null, file: '', size: 0, problem: '' };
  began.set(id, Date.now());
  try {
    const { over, parts } = await layersOf(drawn.draws, order.keep, drawn.w, drawn.h, drawn.unit);
    for (const [name, picture] of parts) await api.part(id, name, picture);
    const r = await api.filmSave({ ...order, over });
    Object.assign(jobs[id], { state: 'done', done: 1, file: r.name, size: r.size });
  } catch (e) {
    if (e === 'stopped') delete jobs[id];
    else Object.assign(jobs[id], { state: 'failed', problem: typeof e === 'string' ? e : '' });
  }
}
