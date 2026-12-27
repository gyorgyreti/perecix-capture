// Takes the pictures. The popup, a shortcut or the page's own message starts it; when it is ready, the editor opens.
import { newDoc, newId } from '../../src/editor/doc';
import { translate, type Key } from '../../src/lib/messages';
import { pick, prepare, restore, scroll } from './page';
import { nameOf, sizeOf, stops } from './plan';
import * as store from './store';

export type Kind = 'full' | 'visible' | 'area' | 'element';
export type State = { busy?: { n: number; all: number }; error?: Key };

/** Chrome allows two pictures of a tab in a second. */
const PAUSE = 520;
let state: State = {}, cancelled = false, lastShot = 0, used = false;

const lang = navigator.language.toLowerCase().startsWith('hu') ? 'hu' : 'en';
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

function tell(next: State) {
  state = next;
  const { busy, error } = next;
  void chrome.action.setBadgeBackgroundColor({ color: error ? '#b91c1c' : '#4e7364' });
  void chrome.action.setBadgeText({ text: error ? '!' : busy ? `${Math.round((busy.n / busy.all) * 100)}%` : '' });
  // The popup may be closed.
  chrome.runtime.sendMessage({ state }).catch(() => {});
}

class Refused extends Error {}
async function inPage<A extends unknown[], R>(tabId: number, func: (...args: A) => R, ...args: A): Promise<Awaited<R>> {
  try {
    return (await chrome.scripting.executeScript({ target: { tabId }, func, args }))[0].result;
  } catch (e) {
    throw new Refused(String(e));
  }
}

async function shot(tab: chrome.Tab): Promise<ImageBitmap> {
  for (let tries = 0; ; tries++) {
    await wait(Math.max(0, lastShot + PAUSE - Date.now()));
    // Chrome takes a picture of whatever tab is in front.
    if (!(await chrome.tabs.get(tab.id!)).active) throw new Error('another tab came to the front');
    lastShot = Date.now();
    try {
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      if (!(await chrome.tabs.get(tab.id!)).active) throw new Error('another tab came to the front');
      return await createImageBitmap(await (await fetch(url)).blob());
    } catch (e) {
      if (tries > 3 || !String(e).includes('MAX_CAPTURE')) throw e;
    }
  }
}

async function keep(c: OffscreenCanvas, unit: number, title: string, url: string, cut = false) {
  const small = new OffscreenCanvas(480, Math.max(1, Math.round((480 / c.width) * Math.min(c.height, c.width * 1.2))));
  const g = small.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, c.width, (small.height * c.width) / 480, 0, 0, 480, small.height);
  const id = newId(), item = { id, name: nameOf(title, url), at: Date.now(), w: c.width, h: c.height, title, url, cut };
  await store.add(item, newDoc('base', c.width, c.height, unit), await c.convertToBlob({ type: 'image/png' }), await small.convertToBlob({ type: 'image/png' }));
  tell({});
  await chrome.tabs.create({ url: chrome.runtime.getURL(`editor.html#${id}`) });
}

/** One picture of what is seen, or a part of it. */
async function once(tab: chrome.Tab, rect: number[] | null, dpr: number, title: string, url: string) {
  const b = await shot(tab), k = rect ? dpr : 1;
  const [x, y, w, h] = rect ? rect.map((n) => Math.round(n * k)) : [0, 0, b.width, b.height];
  const c = new OffscreenCanvas(Math.max(1, Math.min(w, b.width - x)), Math.max(1, Math.min(h, b.height - y)));
  c.getContext('2d')!.drawImage(b, -x, -y);
  await keep(c, dpr, title, url);
}

/** Scrolls through the page, or through one long element. */
async function long(tab: chrome.Tab, whole: boolean) {
  const id = tab.id!;
  try {
    const f = await inPage(id, prepare, whole);
    const [wx, wy, ww, wh] = f.want, [bx, by, , view] = f.box, s = sizeOf(ww, wh, f.dpr), to = wy + s.shown;
    const all = stops(wy, to, view, Math.max(0, f.h - view)), c = new OffscreenCanvas(s.w, s.h), g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, s.w, s.h);
    g.imageSmoothingQuality = 'high';
    for (const [i, y] of all.entries()) {
      tell({ busy: { n: i, all: all.length } });
      if (cancelled) return tell({});
      const real = await inPage(id, scroll, y, i === 0, i === all.length - 1);
      if (real === null) return tell({});
      const b = await shot(tab), k = f.dpr;
      // The last step overlaps the one before it; what is drawn again is the same.
      const top = Math.max(real, wy), h = Math.min(real + view, to) - top;
      if (h > 0) g.drawImage(b, (bx + wx) * k, (by + top - real) * k, ww * k, h * k, 0, Math.round((top - wy) * s.scale), s.w, Math.round(h * s.scale));
      b.close();
    }
    tell({ busy: { n: 1, all: 1 } });
    await inPage(id, restore);
    if (!cancelled) await keep(c, s.scale, f.title, f.url, s.shown < Math.floor(wh));
    else tell({});
  } finally {
    await inPage(id, restore).catch(() => {});
  }
}

async function work(f: () => Promise<void>) {
  if (state.busy) return;
  cancelled = false;
  tell({ busy: { n: 0, all: 1 } });
  try {
    await f();
  } catch (e) {
    console.error(e);
    tell({ error: e instanceof Refused ? 'cantHere' : 'captureFailed' });
  }
}

export async function start(kind: Kind, given?: chrome.Tab) {
  const tab = given ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!tab?.id) return;
  used = true;
  await work(async () => {
    if (kind === 'full') return long(tab, true);
    if (kind === 'visible') {
      const [title, url, dpr] = await inPage(tab.id!, () => [document.title, location.href, devicePixelRatio] as const);
      return once(tab, null, dpr, title, url);
    }
    await inPage(tab.id!, pick, kind, translate(lang, kind === 'area' ? 'pickArea' : 'pickElement'));
    tell({});
  });
}

chrome.runtime.onMessage.addListener((m, sender, answer) => {
  if (m.start) void start(m.start, m.tab);
  else if (m.cancel) {
    cancelled = true;
  } else if (m.ask) {
    answer(state);
    // Seen now; the popup goes on showing it.
    if (state.error) {
      state = {};
      void chrome.action.setBadgeText({ text: '' });
    }
  } else if (m.picked && sender.tab) {
    const tab = sender.tab, [x, y, w, h] = m.rect as number[];
    void work(async () => {
      const seen = await inPage(tab.id!, () => [innerWidth, innerHeight]);
      // An element longer than the window is scrolled through.
      if (m.picked === 'element' && (y < 0 || y + h > seen[1])) return long(tab, false);
      await once(tab, [Math.max(0, x), Math.max(0, y), w + Math.min(0, x), h + Math.min(0, y)], m.dpr, m.title, m.url);
    });
  }
});
chrome.commands.onCommand.addListener((command, tab) => void start(command as Kind, tab));

/** The app has put a newer version into the folder Chrome has loaded this from: it is taken over when nothing is going on. */
async function refresh() {
  await wait(300);
  // A picture may be under way, or the user may still be choosing a part of the page.
  if (used || state.busy) return;
  const there = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
  if (there.version === chrome.runtime.getManifest().version) return;
  if (!used && !(await chrome.runtime.getContexts({ contextTypes: ['TAB', 'POPUP'] })).length) chrome.runtime.reload();
}
chrome.runtime.onConnect.addListener((popup) => popup.onDisconnect.addListener(() => void refresh().catch(console.error)));
Object.assign(globalThis, { start });
