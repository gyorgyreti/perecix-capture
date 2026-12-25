// The editor's rules without a browser: `npm test`
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addSpace, contentToOut, crop, isCropped, layout, makeFx, newDoc, nextStep, outToContent, place, readDoc, savedSize, segments, takeOut, turn, uncrop,
  type Doc, type Point,
} from '../src/editor/doc.ts';
import { dragHandle, hits, straightened } from '../src/editor/hit.ts';
import { messages } from '../src/lib/messages.ts';
import { outline } from '../src/editor/paper.ts';
import { filtered } from '../src/editor/pdf.ts';

const doc = () => newDoc('base', 1000, 600);
const near = (a: Point, b: Point) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001, `${a} is not ${b}`);

test('cropping hides and can be taken back', () => {
  const d = crop(doc(), [100, 50, 300, 200])!;
  assert.deepEqual(savedSize(d), [300, 200]);
  assert.ok(isCropped(d));
  assert.deepEqual(uncrop(d).rect, [0, 0, 1000, 600]);
  assert.equal(crop(doc(), [2000, 0, 50, 50]), null);
  assert.equal(crop(doc(), [10, 10, 2, 2]), null);
});

test('a band taken out moves the parts together', () => {
  const d = takeOut({ ...doc(), cut: { st: 'straight', z: 12 } }, 'h', 200, 300)!;
  assert.deepEqual(savedSize(d), [1000, 500]);
  const l = layout(d);
  near(contentToOut(l, [10, 350]), [10, 250]);
  near(outToContent(l, [10, 250]), [10, 350]);
  // With a shaped edge there is a gap between them.
  assert.equal(savedSize({ ...d, cut: { st: 'torn', z: 12 } })[1], 508);
  assert.equal(takeOut(doc(), 'v', 0, 1000), null, 'not everything can be taken out');
  const two = takeOut(d, 'h', 250, 400)!;
  assert.equal(segments(two, 'h').length, 2, 'overlapping bands are one');
  assert.equal(savedSize(two)[1], 400);
});

test('points stay where they are through margins, frames and bands', () => {
  let d: Doc = takeOut(takeOut(crop(doc(), [100, 100, 800, 400])!, 'v', 300, 400)!, 'h', 200, 260)!;
  d = { ...d, fx: makeFx({ back: { on: true, ratio: 1, pad: 40 }, device: { on: true }, shadow: { on: true } }) };
  const l = layout(d);
  for (const p of [[120, 130], [500, 150], [850, 480], [250, 400]] as Point[]) near(outToContent(l, contentToOut(l, p)), p);
  assert.ok(Math.abs(l.outW / l.outH - 16 / 9) < 0.001);
});

test('what was cropped away stays hidden when a picture is put beside', () => {
  const d = crop(doc(), [100, 100, 400, 300])!, r = place(d, { asset: 'other', w: 200, h: 100 }, 'r').doc;
  assert.deepEqual(r.keep, [100, 100, 400, 300]);
  assert.deepEqual(r.shapes[0] && [r.shapes[0].x1, r.shapes[0].y2 - r.shapes[0].y1], [516, 300]);
  assert.equal(r.rect[2], 400 + 16 + 600);
  assert.ok(!isCropped(r));
  assert.deepEqual(addSpace(d, 0, 50, 0, 0).keep, [100, 100, 400, 300]);
});

test('four turns give back the same, two mirrors too', () => {
  let d = takeOut(crop(doc(), [100, 50, 700, 500])!, 'h', 200, 260)!;
  d = place(d, { asset: 'pic', w: 100, h: 80 }, 'on', [300, 300]).doc;
  d = { ...d, shapes: [...d.shapes, { id: 'a', k: 'arrow', x1: 10, y1: 20, x2: 200, y2: 90, mid: [100, 30] }, { id: 's', k: 'stamp', t: 'check', x1: 50, y1: 60, x2: 90, y2: 100 }] };
  const same = { base: 'base', pic: 'pic' };
  assert.deepEqual([1, 2, 3, 4].reduce((q) => turn(q, 'right', same), d), d);
  assert.deepEqual(turn(turn(d, 'left', same), 'right', same), d);
  assert.deepEqual(turn(turn(d, 'mirror', same), 'mirror', same), d);
  assert.deepEqual([turn(d, 'right', same).base.w, turn(d, 'right', same).base.h], [600, 1000]);
});

test('a saved document is read back, an unknown one is refused', () => {
  const d = doc();
  assert.deepEqual(readDoc(JSON.parse(JSON.stringify(d))), d);
  assert.equal(readDoc({ v: 2 }), null);
  assert.equal(readDoc(null), null);
  const old = JSON.parse(JSON.stringify(d));
  delete old.fx.device;
  assert.equal(readDoc(old)!.fx.device.on, false);
});

test('steps go on from the largest number', () => {
  const s = (t: string) => ({ id: t, k: 'step' as const, t, x1: 0, y1: 0, x2: 0, y2: 0 });
  assert.equal(nextStep(doc()), '1');
  assert.equal(nextStep({ ...doc(), shapes: [s('3'), s('b'), s('1')] }), '4');
});

test('handles and hits', () => {
  const rect = { id: 'r', k: 'rect' as const, x1: 0, y1: 0, x2: 100, y2: 100, w: 4 };
  assert.ok(hits(rect, [2, 50], 4));
  assert.ok(!hits(rect, [50, 50], 4), 'the inside of a frame can be clicked through');
  const n = dragHandle(rect, 'se', [50, 60], false);
  assert.deepEqual([n.x2, n.y2], [50, 60]);
  const img = dragHandle({ ...rect, k: 'img' }, 'se', [50, 60], false);
  assert.equal(img.x2, img.y2, 'a picture keeps its proportions');
  const turned = dragHandle(rect, 'e', [-40, 0], false);
  assert.deepEqual([turned.x1, turned.x2], [-40, 0]);
  near(straightened('arrow', [0, 0], [100, 8]), [Math.hypot(100, 8), 0]);
});

test('an outline closes around the piece and keeps to its depth', () => {
  for (const st of ['torn', 'wave', 'saw'] as const) {
    const e = { st, z: 10, seed: 1, at: 0 }, p = outline(200, 100, { t: e, r: e, b: e, l: e });
    for (const [x, y] of p) assert.ok(x >= -0.01 && x <= 200.01 && y >= -0.01 && y <= 100.01, `${st}: ${x} ${y}`);
    for (const [x, y] of p) assert.ok(x < 12 || x > 188 || y < 12 || y > 88);
  }
  assert.equal(outline(200, 100, {}, [10, 0, 0, 0]).length > 10, true);
});

test('the PDF filter can be undone', () => {
  const w = 3, h = 4, a = new Uint8ClampedArray(w * h * 4).map((_, i) => (i * 37) % 256), f = filtered(a, w, h), back: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w * 3; x++) back.push((f[y * (w * 3 + 1) + 1 + x] + (y ? back[(y - 1) * w * 3 + x] : 0)) & 255);
  assert.deepEqual(back, [...a].filter((_, i) => i % 4 < 3));
});

test('every text is there in both languages', () => {
  assert.deepEqual(Object.keys(messages.hu).sort(), Object.keys(messages.en).sort());
  for (const [k, en] of Object.entries(messages.en)) {
    const hu = messages.hu[k as keyof typeof messages.hu];
    assert.ok(hu.trim(), k);
    assert.deepEqual([...hu.matchAll(/\{\w+\}/g)].map(String).sort(), [...en.matchAll(/\{\w+\}/g)].map(String).sort(), k);
  }
});
