// How a long page becomes one picture: where to stop while scrolling, and how large the picture may be.

/** Chrome's canvas can't be longer or wider than this, nor larger than the second. */
export const LONGEST = 32767, LARGEST = 268_000_000;

export interface Size {
  /** Pixels of the picture in a point of the page. */
  scale: number;
  w: number;
  h: number;
  /** Points of the page that fit. */
  shown: number;
}

/** A very long page is first made less sharp, and cut only if it does not fit even so. */
export function sizeOf(w: number, h: number, dpr: number): Size {
  const fits = (scale: number) => h * scale <= LONGEST && w * scale * h * scale <= LARGEST;
  let scale = dpr;
  if (!fits(scale) && dpr > 1) scale = Math.max(1, Math.min(dpr, LONGEST / h, Math.sqrt(LARGEST / (w * h))));
  const most = Math.floor(Math.min(LONGEST / scale, LARGEST / (w * scale * scale)) + 1e-6);
  const shown = Math.min(h, most);
  return { scale, w: Math.round(w * scale), h: Math.min(LONGEST, Math.round(shown * scale)), shown };
}

/** The scroll positions that together show everything from `from` to `to`; `view` is seen at once, `end` is the last possible. */
export function stops(from: number, to: number, view: number, end: number): number[] {
  const out: number[] = [];
  for (let y = from; y < to; y += view) {
    out.push(Math.max(0, Math.min(y, end)));
    if (y >= end) break;
  }
  return out;
}

/** A file or picture name out of the page's title. */
export function nameOf(title: string, url: string): string {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    // Without an address the title is enough.
  }
  // eslint-disable-next-line no-control-regex
  return (title || host || 'Perecix Capture').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '').slice(0, 100) || 'Perecix Capture';
}
