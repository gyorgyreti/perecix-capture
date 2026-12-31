// The built extension in a real Chrome, on made up pages: `npm run build:extension && node test/extension.mjs [folder for pictures]`.
// Chrome runs without a window, with an empty profile of its own.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find(existsSync);
const out = process.argv[2], tmp = mkdtempSync(join(tmpdir(), 'perecix-extension-')), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Chrome gives `activeTab` only for a real click on the toolbar, so the tested copy may see the test pages.
cpSync(fileURLToPath(new URL('../extension/dist', import.meta.url)), join(tmp, 'extension'), { recursive: true });
const manifest = JSON.parse(readFileSync(join(tmp, 'extension/manifest.json'), 'utf8'));
writeFileSync(join(tmp, 'extension/manifest.json'), JSON.stringify({ ...manifest, host_permissions: ['<all_urls>'] }));

// ---- The pages: every 100 points have a colour of their own, so the finished picture tells where each row came from.

const color = (i) => [(i * 37) % 200 + 40, (i * 91) % 200 + 40, (i * 53) % 200 + 40];
const rows = (n) => Array.from({ length: n }, (_, i) => `<div style="height:100px;background:rgb(${color(i)})"></div>`).join('');
const pages = {
  '/long': `<title>Long: page</title><body style="margin:0"><header style="position:fixed;top:0;left:0;width:300px;height:40px;background:#ff0000"></header>
    <div style="position:sticky;top:0;height:30px;width:200px;margin-left:320px;background:#0000ff"></div>${rows(29)}<div style="height:70px;background:#eee"></div>
    <footer style="position:fixed;bottom:0;right:0;width:200px;height:50px;background:#00ff00"></footer>`,
  '/inner': `<title>Inner</title><body style="margin:0;height:100vh;display:flex"><nav style="width:200px;background:#222"></nav><main style="flex:1;overflow-y:auto">${rows(25)}</main>`,
  '/element': `<title>Element</title><body style="margin:0"><p style="height:150px;margin:0">before</p><section id="tall" style="width:400px;margin-left:50px">${rows(18)}</section><p style="height:900px">after</p>`,
  '/short': `<title>Short</title><body style="margin:0">${rows(3)}`,
};
const server = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(pages[q.url] ?? ''); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const site = `http://127.0.0.1:${server.address().port}`;

// ---- Chrome's own protocol, over a pipe

const windows = process.platform === 'win32';
const flags = ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${tmp}/profile`, '--no-first-run', '--no-default-browser-check', '--window-size=1000,800',
  '--force-device-scale-factor=2', '--hide-scrollbars', '--lang=en', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'about:blank'];
const chrome = windows
  ? spawn('python', [fileURLToPath(new URL('./chrome-pipe.py', import.meta.url)), CHROME, ...flags], { stdio: ['pipe', 'pipe', 'inherit'] })
  : spawn(CHROME, flags, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const stop = () => windows ? chrome.stdin.end() : chrome.kill();
let id = 0, rest = '';
const waiting = new Map(), hears = new Set();
let closed = false;
function disconnected(error) {
  closed = true;
  for (const [, reject] of waiting.values()) reject(error);
  waiting.clear();
}
chrome.once('error', disconnected);
chrome.once('exit', code => disconnected(new Error('Chrome transport exited: ' + code)));
(windows ? chrome.stdin : chrome.stdio[3]).on('error', disconnected);
(windows ? chrome.stdout : chrome.stdio[4]).on('data', (d) => {
  rest += d;
  for (let i; (i = rest.indexOf('\0')) >= 0; rest = rest.slice(i + 1)) {
    const m = JSON.parse(rest.slice(0, i));
    if (m.id) {
      if (!waiting.has(m.id)) continue;
      const [ok, no] = waiting.get(m.id);
      waiting.delete(m.id);
      m.error ? no(new Error(m.error.message)) : ok(m.result);
    } else if (m.method === 'Target.detachedFromTarget') {
      // Its page is gone, there will be no more answers.
      for (const [i, w] of waiting) if (w[2] === m.params.sessionId) waiting.delete(i), w[1](new Error('the page has closed'));
    } else for (const h of hears) h(m);
  }
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
  if (closed) return no(new Error('Chrome transport closed before ' + method));
  waiting.set(++id, [ok, no, sessionId, method]);
  (windows ? chrome.stdin : chrome.stdio[3]).write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
async function until(what, f, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(60)) {
    const r = await f();
    if (r) return r;
  }
  throw new Error(`never happened: ${what}`);
}
const targets = async () => (await send('Target.getTargets')).targetInfos;
const attach = async (targetId) => (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
async function run(session, expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function open(url) {
  const { targetId } = await send('Target.createTarget', { url }), s = await attach(targetId);
  await until(url, () => run(s, 'document.readyState === "complete" && location.href !== "about:blank"'));
  return { targetId, s };
}

let passed = 0;
const ok = (name) => (passed++, console.log(`ok: ${name}\nPROGRESS extension ${passed}`));  // Perecix Deploy counts these

async function main() {
  // Wait for the browser to answer and expose its first page before creating tabs.
  await send('Browser.getVersion');
  await until('initial Chrome page', async () => (await targets()).some(t => t.type === 'page'));
  // Without developer mode Chrome turns such an extension off when it is loaded again.
  const page = await open('chrome://extensions');
  await run(page.s, 'chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })');
  await send('Target.closeTarget', { targetId: page.targetId });
  const { id: extension } = await send('Extensions.loadUnpacked', { path: join(tmp, 'extension') });
  {
    // The app refreshes the folder while Chrome is running.
    const version = async () => {
      const t = (await targets()).find((q) => q.type === 'service_worker' && q.url.includes(extension));
      if (!t) return null;
      // While it is being loaded again it may never answer.
      return Promise.race([attach(t.targetId).then((s) => run(s, 'chrome.runtime.getManifest().version')).catch(() => null), wait(2000)]);
    };
    const popup = async () => {
      const p = await open(`chrome-extension://${extension}/popup.html`);
      await until('the popup', () => run(p.s, 'document.querySelectorAll(".kind").length === 5'));
      await send('Target.closeTarget', { targetId: p.targetId });
    };
    await until('the version', async () => (await version()) === manifest.version);
    const e = await open(`chrome-extension://${extension}/editor.html`);
    writeFileSync(join(tmp, 'extension/manifest.json'), JSON.stringify({ ...manifest, version: '99.0.0', host_permissions: ['<all_urls>'] }));
    await popup();
    await wait(1000);
    assert.equal(await version(), manifest.version);
    await send('Target.closeTarget', { targetId: e.targetId });
    await popup();
    await until('the newer version', async () => (await version()) === '99.0.0');
    ok('a newer version in its folder is taken over, but not while the editor is open');
  }
  const worker = await until('the background', async () => (await targets()).find((t) => t.type === 'service_worker' && t.url.includes(extension)));
  const bg = await attach(worker.targetId);
  await until('the background is ready', () => run(bg, 'typeof start === "function"'));

  /** Waits for the editor to open; gives its session and a way to ask for the colour of a point of the original picture. */
  async function editor(before) {
    const t = await until('the editor', async () => (await targets()).find((q) => q.type === 'page' && q.url.includes('editor.html#') && !before.has(q.targetId)));
    const s = await attach(t.targetId);
    await until('the picture', () => run(s, '!!document.querySelector("main canvas")?.width'));
    const info = await run(s, `(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open('pictures', 1); r.onsuccess = () => ok(r.result); });
      const get = (n) => new Promise((ok) => { const r = db.transaction(n).objectStore(n).get(location.hash.slice(1)); r.onsuccess = () => ok(r.result); });
      const meta = await get('meta'), data = await get('data'), b = await createImageBitmap(data.assets.get('base')), c = new OffscreenCanvas(b.width, b.height);
      globalThis.g = c.getContext('2d'); g.drawImage(b, 0, 0);
      return { w: b.width, h: b.height, name: meta.name, url: meta.url, unit: data.doc.unit };
    })()`);
    const at = (x, y) => run(s, `[...g.getImageData(${x}, ${y}, 1, 1).data].slice(0, 3)`);
    if (out) writeFileSync(join(out, `extension-${info.name.replace(/\W+/g, '-')}.png`), Buffer.from((await send('Page.captureScreenshot', {}, s)).data, 'base64'));
    return { s, info, at, close: () => send('Target.closeTarget', { targetId: t.targetId }) };
  }
  const known = async () => new Set((await targets()).map((t) => t.targetId));
  const near = (a, b, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 3), `${what}: ${a} instead of ${b}`);

  {
    const p = await open(`${site}/long`), before = await known(), width = await run(p.s, 'innerWidth');
    await run(p.s, 'scrollTo(0, 333)');
    await run(bg, 'start("full")');
    const e = await editor(before);
    assert.deepEqual([e.info.w, e.info.h, e.info.unit, e.info.name], [width * 2, 6000, 2, 'Long page']);
    assert.equal(e.info.url, `${site}/long`);
    for (let i = 0; i < 29; i++) near(await e.at(1400, (30 + i * 100 + 50) * 2), color(i), `row ${i}`);
    near(await e.at(100, 40), [255, 0, 0], 'the fixed header at the top');
    near(await e.at(700, 20), [0, 0, 255], 'the sticky part at the top');
    near(await e.at(width * 2 - 100, 5950), [0, 255, 0], 'the footer at the bottom');
    for (let y = 100; y < 5800; y += 40) {
      const [a, b] = [await e.at(100, y), await e.at(700, y)];
      assert.ok(!(a[0] === 255 && a[1] === 0), `the header again at ${y}`);
      assert.ok(!(b[2] === 255 && b[0] === 0), `the sticky part again at ${y}`);
    }
    ok('a full page: every row once, the fixed parts once');
    assert.equal(await run(p.s, 'scrollY'), 333);
    assert.equal(await run(p.s, 'document.querySelectorAll("style, [data-perecix-part]").length + document.querySelector("header").style.opacity'), '0');
    ok('the page is left as it was');
    await e.close();
  }
  {
    await open(`${site}/inner`);
    const before = await known();
    await run(bg, 'start("full")');
    const e = await editor(before);
    assert.equal(e.info.h, 5000);
    for (let i = 0; i < 25; i++) near(await e.at(60, i * 200 + 100), color(i), `row ${i}`);
    ok('a page whose inner part scrolls');
    await e.close();
  }
  {
    const p = await open(`${site}/element`), before = await known();
    const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: 1 }, p.s);
    await run(bg, 'start("element")');
    await wait(300);
    await mouse('mouseMoved', 100, 200);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp' }, p.s);
    await mouse('mousePressed', 100, 200, 1);
    await mouse('mouseReleased', 100, 200);
    const e = await editor(before);
    assert.deepEqual([e.info.w, e.info.h], [800, 3600]);
    for (let i = 0; i < 18; i++) near(await e.at(400, i * 200 + 100), color(i), `row ${i}`);
    ok('an element longer than the window');
    await e.close();

    await send('Target.activateTarget', { targetId: p.targetId });
    const again = await known();
    await run(bg, 'start("area")');
    await wait(300);
    await mouse('mousePressed', 60, 160, 1);
    await mouse('mouseMoved', 200, 300, 1);
    await mouse('mouseMoved', 260, 360, 1);
    await mouse('mouseReleased', 260, 360);
    const a = await editor(again);
    assert.deepEqual([a.info.w, a.info.h], [400, 400]);
    near(await a.at(200, 20), color(0), 'the first row');
    near(await a.at(200, 380), color(2), 'the third row');
    ok('a dragged area');

    // Drawing in the editor is kept.
    await run(a.s, `[...document.querySelectorAll('.tools button')].find((b) => b.textContent === 'Step').click()`);
    const c = await run(a.s, '(() => { const r = document.querySelector("main canvas").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()');
    const press = (type, b) => send('Input.dispatchMouseEvent', { type, x: c[0], y: c[1], button: 'left', buttons: b, clickCount: 1 }, a.s);
    await press('mousePressed', 1);
    await press('mouseReleased', 0);
    const shapes = () => run(a.s, `new Promise((ok) => { const r = indexedDB.open('pictures', 1); r.onsuccess = () => { const q = r.result.transaction('data').objectStore('data').get(location.hash.slice(1)); q.onsuccess = () => ok(q.result.doc.shapes.length); }; })`);
    await until('the drawing is stored', async () => (await shapes()) === 1, 5000);
    await send('Page.reload', {}, a.s);
    await wait(300);
    await until('the picture again', () => run(a.s, '!!document.querySelector("main canvas")?.width'));
    assert.equal(await shapes(), 1);
    assert.equal(await run(a.s, 'document.querySelectorAll(".item").length'), 4);
    ok('what is drawn is kept, the earlier pictures are in the strip');

    // A part of it is selected and dragged away: it is cut out, and its place is empty, also after opening it again.
    await run(a.s, `[...document.querySelectorAll('.tools button')].find((b) => b.textContent === 'Select').click()`);
    const box = await run(a.s, '(() => { const r = document.querySelector("main canvas").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()');
    const drag = async (from, to) => {
      for (const [type, [x, y], buttons] of [['mousePressed', from, 1], ['mouseMoved', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], 1], ['mouseMoved', to, 1], ['mouseReleased', to, 0]]) {
        await send('Input.dispatchMouseEvent', { type, x: box[0] + x, y: box[1] + y, button: 'left', buttons, clickCount: 1 }, a.s);
      }
    };
    await drag([-60, -60], [-20, -20]);
    await drag([-40, -40], [30, 30]);
    const kinds = () => run(a.s, `new Promise((ok) => { const r = indexedDB.open('pictures', 1); r.onsuccess = () => { const q = r.result.transaction('data').objectStore('data').get(location.hash.slice(1)); q.onsuccess = () => ok(q.result.doc.shapes.map((s) => s.k).join()); }; })`);
    await until('the cut out part is stored', async () => (await kinds()) === 'step,hole,img', 5000);
    await send('Page.reload', {}, a.s);
    await wait(300);
    await until('the picture once more', () => run(a.s, '!!document.querySelector("main canvas")?.width && !document.querySelector(".toast.bad")'));
    ok('a selected part is cut out and moved');

    // A spotlight darkens the picture, but not a place where nothing is.
    const seen = (x, y) => run(a.s, `(() => { const c = document.querySelector("main canvas"), k = c.width / c.getBoundingClientRect().width; return [...c.getContext('2d').getImageData((c.width / 2) + ${x} * k, (c.height / 2) + ${y} * k, 1, 1).data].slice(0, 3); })()`);
    const light = await seen(60, -60);
    await run(a.s, `[...document.querySelectorAll('.tools button')].find((b) => b.textContent === 'Spotlight').click()`);
    await drag([-60, 40], [-20, 70]);
    await until('the darker picture', async () => (await seen(60, -60))[0] < light[0] * 0.7, 3000);
    assert.ok(Math.min(...(await seen(-45, -45))) > 200, `the empty part is clean: ${await seen(-45, -45)}`);
    ok('a spotlight leaves the empty part clean');

    // Text, in a dragged box, with a font of the computer. The setting is changed while it is written.
    await run(a.s, `[...document.querySelectorAll('.tools button')].find((b) => b.textContent === 'Text').click()`);
    await drag([-150, 90], [150, 150]);
    const tap = async (what) => {
      const [x, y] = await run(a.s, `(() => { const r = ${what}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }, a.s);
      await wait(100);
    };
    await tap(`document.querySelector('aside .head')`);
    await until('the fonts', () => run(a.s, `document.querySelectorAll('aside .list button').length > 3`));
    await tap(`document.querySelectorAll('aside .list button')[1]`);
    await send('Input.insertText', { text: 'Several words in a box of their own' }, a.s);
    const last = () => run(a.s, `new Promise((ok) => { const r = indexedDB.open('pictures', 1); r.onsuccess = () => { const q = r.result.transaction('data').objectStore('data').get(location.hash.slice(1)); q.onsuccess = () => ok(q.result.doc.shapes.at(-1)); }; })`);
    await until('the text is stored', async () => { const s = await last(); return s.t === 'Several words in a box of their own' && !!s.font && s.box[0] > 0; }, 5000);
    ok('a text in a box, with another font');

    // Printing: only the pages get on the paper, not the editor around them.
    await run(a.s, 'globalThis.printed = 0; window.print = () => printed++; document.dispatchEvent(new KeyboardEvent("keydown", { key: "p", code: "KeyP", ctrlKey: true, metaKey: navigator.platform.startsWith("Mac"), bubbles: true })) || true');
    await until('the printing', () => run(a.s, 'printed === 1'));
    const pdf = Buffer.from((await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true }, a.s)).data, 'base64');
    if (out) writeFileSync(join(out, 'printed.pdf'), pdf);
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length, 1);
    ok('printing puts the picture on one page');
    await a.close();
  }
  {
    const p = await open(`${site}/short`), before = await known(), size = await run(p.s, '[innerWidth * 2, innerHeight * 2]');
    await run(bg, 'start("visible")');
    const e = await editor(before);
    assert.deepEqual([e.info.w, e.info.h], size);
    near(await e.at(200, 500), color(2), 'the third row');
    ok('the visible part');
    await e.close();
  }
  {
    await open('chrome://version');
    await run(bg, 'start("full")');
    assert.equal(await run(bg, 'chrome.action.getBadgeText({})'), '!');
    const p = await open(`chrome-extension://${extension}/popup.html`);
    await until('the reason', () => run(p.s, 'document.querySelector(".error")?.textContent.includes("Chrome")'));
    assert.equal(await run(p.s, 'document.querySelectorAll(".kind").length'), 5);
    if (out) writeFileSync(join(out, 'extension-popup.png'), Buffer.from((await send('Page.captureScreenshot', { clip: { x: 0, y: 0, width: 340, height: 460, scale: 1 } }, p.s)).data, 'base64'));
    ok('a page that Chrome does not show: the popup says so');
  }
  console.log(`${passed} checks passed`);
}

const late = setTimeout(() => { console.error('too long, after', passed, 'checks; no answer to:', [...waiting.values()].map((w) => w[3]).join() || '-'); stop(); process.exit(1); }, 90_000);
try {
  await main();
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  clearTimeout(late);
  stop();
  server.close();
  await wait(windows ? 2500 : 500);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
