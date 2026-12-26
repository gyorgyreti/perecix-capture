/** Pictures in a second of a video. */
export const FPS = 30;

/** `1:05`, or `1:01:05`. */
export function clock(seconds: number): string {
  const s = Math.floor(seconds + 1e-6), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
