// What runs in the page. Chrome sends these functions there as text, so each has to stand alone: nothing from outside of it.
// They share `perecixCapture`, a variable that only the extension's own scripts see, not the page's.

export interface Found {
  /** Size of the page in points; `view`: the part seen at once. */
  w: number;
  h: number;
  dpr: number;
  /** Where the scrolled part is in the window. */
  box: [x: number, y: number, w: number, h: number];
  /** What has to be on the picture, in the scrolled part. */
  want: [x: number, y: number, w: number, h: number];
  title: string;
  url: string;
}

/** Gets the page ready: finds what scrolls, loads the late pictures, stops the movements. `whole`: the full page, else the picked element. */
export async function prepare(whole: boolean): Promise<Found> {
  const root = document.scrollingElement ?? document.documentElement, all = globalThis as any;
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  const picked: Element | null = whole ? null : all.perecixPicked ?? null;
  const scrolls = (e: Element) => /(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 60;

  let part: Element = root;
  if (picked) {
    for (let p = picked.parentElement; p && p !== document.body && p !== root; p = p.parentElement) if (scrolls(p)) { part = p; break; }
  } else if (root.scrollHeight <= innerHeight + 4) {
    // The page itself does not scroll: the largest part that does is what the reader means.
    let most = innerWidth * innerHeight * 0.25;
    for (const e of document.querySelectorAll('body *')) {
      const area = e.clientWidth * e.clientHeight;
      if (area > most && scrolls(e)) [part, most] = [e, area];
    }
  }

  const style = document.createElement('style');
  style.textContent = `*, *::before, *::after { scroll-behavior: auto !important; scroll-snap-type: none !important; overflow-anchor: none !important; transition: none !important; animation-play-state: paused !important; caret-color: transparent !important; }
    html, [data-perecix-part] { scrollbar-width: none !important; }`;
  document.documentElement.append(style);
  part.setAttribute('data-perecix-part', '');
  const state = (all.perecixCapture = { part, top: part.scrollTop, left: part.scrollLeft, style, changed: new Map<HTMLElement, string | null>(), stop: false });

  const seen = part === root ? innerHeight : part.clientHeight;
  if (!picked || picked.getBoundingClientRect().height > seen) {
    // Pictures that load only when they come into view. A page that grows without end is not followed.
    const end = Math.min(part.scrollHeight * 2, 60_000);
    for (let y = 0; y < Math.min(part.scrollHeight, end) && !state.stop; y += seen * 0.8) {
      part.scrollTop = y;
      await wait(60);
    }
    part.scrollTop = 0;
    const late = [...document.images].filter((i) => !i.complete);
    await Promise.race([Promise.all(late.map((i) => new Promise((ok) => { i.onload = i.onerror = ok; }))), wait(2500)]);
  }

  const r = part.getBoundingClientRect(), inside = part !== root;
  const box: Found['box'] = inside ? [r.left + part.clientLeft, r.top + part.clientTop, part.clientWidth, part.clientHeight] : [0, 0, document.documentElement.clientWidth || innerWidth, innerHeight];
  const h = Math.max(part.scrollHeight, inside ? 0 : document.documentElement.scrollHeight);
  let want: Found['want'] = [0, 0, box[2], h];
  if (picked) {
    const p = picked.getBoundingClientRect(), x = Math.max(0, p.left - box[0]);
    want = [x, Math.max(0, p.top - box[1] + part.scrollTop), Math.min(p.width, box[2] - x), p.height];
  }
  return { w: box[2], h, dpr: devicePixelRatio, box, want, title: document.title, url: location.href };
}

/** Scrolls there, and hides what would be repeated: a header that moves along is seen only at the top, a footer at the bottom. */
export async function scroll(y: number, first: boolean, last: boolean): Promise<number | null> {
  const s = (globalThis as any).perecixCapture;
  if (!s || s.stop) return null;
  const { part, changed } = s as { part: Element; changed: Map<HTMLElement, string | null> };
  const frame = () => new Promise((ok) => { requestAnimationFrame(() => ok(0)); setTimeout(ok, 200); });
  part.scrollTop = y;
  await frame();
  for (const [e, css] of changed) css === null ? e.removeAttribute('style') : e.setAttribute('style', css);
  changed.clear();
  const set = (e: HTMLElement, css: Record<string, string>) => {
    if (!changed.has(e)) changed.set(e, e.getAttribute('style'));
    for (const [k, v] of Object.entries(css)) e.style.setProperty(k, v, 'important');
  };
  if (!(first && last)) {
    for (const e of document.querySelectorAll<HTMLElement>('body *')) {
      const c = getComputedStyle(e);
      if (c.position === 'sticky') set(e, { position: 'relative', inset: 'auto' });
      else if (c.position === 'fixed' && c.display !== 'none') {
        const r = e.getBoundingClientRect(), low = r.top > innerHeight / 2;
        // Behind the page, over the whole window: that is a background.
        if (r.height >= innerHeight && Number(c.zIndex) < 0) continue;
        if (low ? !last : !first) set(e, { opacity: '0' });
      }
    }
  }
  part.scrollTop = y;
  await frame();
  await frame();
  return part.scrollTop;
}

export function restore() {
  const all = globalThis as any, s = all.perecixCapture;
  if (!s) return;
  for (const [e, css] of s.changed as Map<HTMLElement, string | null>) css === null ? e.removeAttribute('style') : e.setAttribute('style', css);
  s.part.removeAttribute('data-perecix-part');
  s.part.scrollTop = s.top;
  s.part.scrollLeft = s.left;
  s.style.remove();
  delete all.perecixCapture;
  delete all.perecixPicked;
}

/** Lets the user drag an area or click an element, then sends a message: `{ picked: kind, rect }`; nothing if Esc was pressed. */
export function pick(kind: 'area' | 'element', help: string) {
  const all = globalThis as any;
  all.perecixStop?.();
  const host = document.createElement('div'), shade = host.attachShadow({ mode: 'closed' });
  host.style.cssText = 'all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; cursor: crosshair !important;';
  shade.innerHTML = `<style>
    .hole { position: fixed; box-shadow: 0 0 0 99999px rgba(14, 18, 16, .5); outline: 2px solid #1fa971; pointer-events: none; }
    .all { position: fixed; inset: 0; background: rgba(14, 18, 16, .4); }
    p { position: fixed; left: 50%; bottom: 36px; transform: translateX(-50%); margin: 0; padding: 8px 16px; border-radius: 10px; background: #141414; color: #fff; font: 14px/1.4 system-ui, sans-serif; white-space: nowrap; pointer-events: none; }
  </style><div class="all"></div><div class="hole" hidden></div><p role="status"></p>`;
  const hole = shade.querySelector<HTMLElement>('.hole')!, dim = shade.querySelector<HTMLElement>('.all')!;
  shade.querySelector('p')!.textContent = help;
  let from: [number, number] | null = null, target: Element | null = null, rect: DOMRect | null = null;

  const show = (r: DOMRect | null) => {
    rect = r;
    hole.hidden = !r;
    dim.hidden = !!r;
    if (r) hole.style.cssText = `left: ${r.x}px; top: ${r.y}px; width: ${r.width}px; height: ${r.height}px`;
  };
  const at = (e: PointerEvent) => {
    host.style.setProperty('pointer-events', 'none', 'important');
    const t = document.elementFromPoint(e.clientX, e.clientY);
    host.style.setProperty('pointer-events', 'auto', 'important');
    return t && t !== document.documentElement ? t : null;
  };
  const aim = (t: Element | null) => { target = t; show(t?.getBoundingClientRect() ?? null); };
  const move = (e: PointerEvent) => {
    if (kind === 'element') return aim(at(e));
    if (from) show(new DOMRect(Math.min(from[0], e.clientX), Math.min(from[1], e.clientY), Math.abs(e.clientX - from[0]), Math.abs(e.clientY - from[1])));
  };
  const down = (e: PointerEvent) => {
    e.preventDefault();
    if (e.button === 0) from = [e.clientX, e.clientY];
    host.setPointerCapture(e.pointerId);
  };
  const up = () => {
    if (!from) return;
    from = null;
    if (kind === 'area' && (!rect || rect.width < 4 || rect.height < 4)) return show(null);
    if (!rect) return;
    const r = rect;
    stop();
    all.perecixPicked = target;
    // Two frames later this cover is not on the screen any more.
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
      void chrome.runtime.sendMessage({ picked: kind, rect: [r.x, r.y, r.width, r.height], dpr: devicePixelRatio, title: document.title, url: location.href });
    }, 30)));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') stop();
    // The element around it, or the first one in it.
    else if (kind === 'element' && e.key === 'ArrowUp' && target?.parentElement && target.parentElement !== document.documentElement) aim(target.parentElement);
    else if (kind === 'element' && e.key === 'ArrowDown' && target?.firstElementChild) aim(target.firstElementChild);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  function stop() {
    host.remove();
    removeEventListener('keydown', key, true);
    delete all.perecixStop;
  }
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerdown', down);
  host.addEventListener('pointerup', up);
  addEventListener('keydown', key, true);
  all.perecixStop = stop;
  document.documentElement.append(host);
}
