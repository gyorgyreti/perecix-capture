// Searching and grouping the library.
import type { AppItem } from '../lib/api';

type Item = Pick<AppItem, 'name' | 'at' | 'app' | 'title' | 'url' | 'film'>;

export const SPANS = ['any', 'today', '7', '30'] as const;
export type Span = (typeof SPANS)[number];

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The programs that have pictures, the most used first. */
export function programs(items: Item[]): [string, number][] {
  const n = new Map<string, number>();
  for (const i of items) if (i.app && !i.url) n.set(i.app, (n.get(i.app) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** `group`: `all`, `picture`, `film`, `web`, or `app:<name>`. Every word must be somewhere in the name, the program, the title or the address. */
export function found<T extends Item>(items: T[], group: string, words: string, span: Span, now = Date.now()): T[] {
  const all = plain(words).split(/\s+/).filter(Boolean), from = span === 'any' ? 0 : midnight(now - (span === 'today' ? 0 : (Number(span) - 1) * 864e5));
  return items.filter((i) => {
    if (i.at < from || (group === 'web' && !i.url) || (group === 'film' && !i.film) || (group === 'picture' && i.film) || (group.startsWith('app:') && (i.url || i.app !== group.slice(4)))) return false;
    const text = plain([i.name, i.app, i.title, i.url].filter(Boolean).join(' '));
    return all.every((w) => text.includes(w));
  });
}

export function byDay<T extends Item>(items: T[]): [day: number, items: T[]][] {
  const days = new Map<number, T[]>();
  for (const i of items) {
    const d = midnight(i.at);
    days.get(d)?.push(i) ?? days.set(d, [i]);
  }
  return [...days].sort((a, b) => b[0] - a[0]);
}
