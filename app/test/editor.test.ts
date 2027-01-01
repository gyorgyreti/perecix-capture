// The editor's rules without a browser: `npm test`
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addSpace, contentToOut, crop, hasEmpty, isCropped, layout, makeFx, moveShape, newDoc, nextStep, outToContent, place, readDoc, savedSize, segments, takeOut, turn, uncrop, withShapes,
  type Doc, type Point, type Shape,
} from '../src/editor/doc.ts';
import { clickedAt, dragHandle, hits, straightened } from '../src/editor/hit.ts';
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
  d = { ...d, shapes: [...d.shapes, { id: 'a', k: 'arrow', x1: 10, y1: 20, x2: 200, y2: 90, ends: ['ring', 'sharp'], bend: [[60, 20], [150, 30]] }, { id: 's', k: 'stamp', t: 'check', x1: 50, y1: 60, x2: 90, y2: 100 }] };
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

test('a click with a drawing tool selects what is there', () => {
  const box = (k: string, x1: number, y1: number, x2: number, y2: number): Shape => ({ id: k, k, x1, y1, x2, y2, w: 4 });
  const d = { ...doc(), shapes: [box('img', 0, 0, 400, 400), box('rect', 100, 100, 300, 300), box('hi', 120, 120, 200, 140), box('spot', 500, 0, 700, 200)] };
  const at = (tool: string, x: number, y: number) => clickedAt(d, [x, y], 4, tool)?.k ?? null;
  assert.equal(at('arrow', 100, 200), 'rect');
  assert.equal(at('arrow', 150, 130), 'hi');
  assert.equal(at('arrow', 200, 200), 'img', 'the inside of a frame is not the frame');
  assert.equal(at('pen', 600, 100), 'spot');
  assert.equal(at('arrow', 900, 500), null);
  // Numbers and texts are put on pictures and into spotlights.
  for (const tool of ['step', 'text', 'bubble', 'stamp']) {
    assert.equal(at(tool, 200, 200), null);
    assert.equal(at(tool, 600, 100), null);
    assert.equal(at(tool, 100, 200), 'rect');
  }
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

test('a picture over the edge makes room for itself, and gives it back', () => {
  const pic = { asset: 'pic', w: 400, h: 200 }, { doc: d, id } = place(doc(), pic, 'on', [1000, 600]);
  assert.deepEqual(d.rect, [0, 0, 1200, 700]);
  assert.equal(d.paper, '', 'what is empty is transparent');
  assert.ok(hasEmpty(d));
  const moved = (dx: number, dy: number) => withShapes(d, (l) => l.map((s) => (s.id === id ? moveShape(s, dx, dy) : s)));
  assert.deepEqual(moved(-1000.4, -600).rect, [-200, -100, 1200, 700], 'on the other side too, on whole pixels');
  assert.deepEqual(moved(-400, -200).rect, [0, 0, 1000, 600]);
  assert.deepEqual(withShapes(d, () => []).rect, [0, 0, 1000, 600]);
  // Inside it keeps its own size, and nothing grows.
  const inside = place(doc(), pic, 'on', [500, 300]).doc;
  assert.deepEqual([inside.rect, inside.paper, hasEmpty(inside)], [[0, 0, 1000, 600], '#ffffff', false]);
  // A size chosen by the user is not taken back.
  assert.deepEqual(withShapes(crop(d, [0, 0, 1100, 650])!, () => []).rect, [0, 0, 1100, 650]);
  assert.deepEqual(withShapes(addSpace(d, 0, 50, 0, 0), () => []).rect, [0, 0, 1250, 700]);
});

test('what a crop has hidden does not come back when a picture is moved', () => {
  const { doc: d, id } = place(doc(), { asset: 'pic', w: 400, h: 200 }, 'on', [500, 300]);
  const c = crop(d, [0, 0, 500, 600])!, m = withShapes(c, (l) => l.map((s) => (s.id === id ? moveShape(s, 50, 0) : s)));
  assert.deepEqual(m.rect, [0, 0, 550, 600]);
});

test('where something was cut out it is empty', () => {
  const hole: Shape = { id: 'h', k: 'hole', x1: 10, y1: 10, x2: 60, y2: 40 }, d = withShapes(doc(), (l) => [...l, hole]);
  assert.deepEqual([hasEmpty(d), d.paper, d.rect], [true, '', [0, 0, 1000, 600]]);
  // The colour chosen for the empty parts stays.
  assert.equal(withShapes({ ...d, paper: '#D43D2A' }, (l) => [...l, { ...hole, id: 'i' }]).paper, '#D43D2A');
});

test('two points bend an arrow', () => {
  const a: Shape = { id: 'a', k: 'arrow', x1: 0, y1: 0, x2: 300, y2: 0, w: 4 };
  assert.ok(hits(a, [150, 0], 3));
  const b = dragHandle(a, 'c1', [100, 200]);
  assert.deepEqual(b.bend, [[100, 200], [200, 0]]);
  assert.ok(!hits(b, [150, 0], 3) && hits(b, [150, 75], 3), 'the curve is a Bézier');
  const c = dragHandle(b, 'b', [300, 100]);
  assert.deepEqual([c.x2, c.y2, c.bend], [300, 100, b.bend], 'an end takes along neither of them');
  assert.equal(dragHandle(b, 'c1', [100, 1]).bend, undefined, 'near the straight it is straight again');
});

test('pictures of the first version look the same', () => {
  const old = { ...doc(), style: 'torn', shapes: [
    { id: 'l', k: 'line', x1: 0, y1: 0, x2: 200, y2: 0 },
    { id: 'a', k: 'arrow', x1: 0, y1: 0, x2: 200, y2: 0, mid: [100, 50] },
  ] };
  const d = readDoc(JSON.parse(JSON.stringify(old)))!, [l, a] = d.shapes;
  assert.ok(!('style' in d) && !('mid' in a));
  assert.deepEqual([l.k, l.ends, a.ends], ['arrow', ['none', 'none'], ['none', 'arrow']]);
  assert.ok(hits(a, [100, 50], 1), 'the curve still goes through its middle');
});
