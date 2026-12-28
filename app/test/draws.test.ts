import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCuts, take } from '../src/cutter/cuts.ts';
import { behind, blank, changed, copyOf, fresh, pointAt, readDraws, repointed, seenAt, SHORT, stops, unpointed, type Drawn, type Which } from '../src/cutter/draws.ts';
import { outwards, planned, together, turns, wanted } from '../src/cutter/layers.ts';
import { EASES, speed, keyed, lookAt, readKeys, same, stands, trailOf, goesOn, lasts, LASTS, type Ease, type Key } from '../src/cutter/motion.ts';
import { newDoc, type Shape } from '../src/editor/doc.ts';

const shape = (id: string, k = 'arrow', more: Partial<Shape> = {}) => ({ id, k, x1: 1, y1: 2, x2: 30, y2: 40, ...more }) as Shape;
const drawn = (id: string, a: number, b: number, k = 'arrow', more: Partial<Shape> = {}): Drawn => ({ s: shape(id, k, more), at: [a, b] });
const ids = (l: { s: Shape }[]) => l.map((d) => d.s.id);

test('a drawing is seen from its first picture until its last', () => {
  const l = [drawn('a', 10, 20), drawn('b', 15, 30)];
  assert.deepEqual([9, 10, 15, 19, 20, 30].map((t) => ids(seenAt(l, t)).join('')), ['', 'a', 'ab', 'ab', 'b', '']);
});

test('changing what is seen leaves the others alone', () => {
  const l = [drawn('a', 0, 10), drawn('b', 5, 20), drawn('c', 50, 60)], before = [l[0].s, l[1].s], other = { ...l[1].s, x1: 9 };
  const r = changed(l, before, [other, shape('d')], 7, (s) => ({ s, at: [5, 9] }));
  assert.deepEqual(ids(r), ['b', 'c', 'd']);
  assert.deepEqual([r[0].s.x1, r[0].at, r[1] === l[2], r[2].at], [9, [5, 20], true, [5, 9]]);
});

test('cutting keeps the drawings, and what was saved comes back', () => {
  const draws = [drawn('a', 10, 20)], c = take({ cuts: [], splits: [], draws }, [30, 40], 100)!;
  assert.equal(c.draws, draws);
  assert.deepEqual(readCuts(JSON.parse(JSON.stringify(c)), 100).draws.map((d) => [d.s.id, d.at]), [['a', [10, 20]]]);
});

test('a damaged drawing does no harm', () => {
  for (const bad of [null, 'x', [null], [{}], [{ s: shape('a') }], [{ s: { ...shape('a'), x1: 'x' }, at: [0, 9] }], [drawn('a', 9, 9)], [drawn('a', 0, 9, 'img')], [drawn('a', 0, 9, 'text', { t: ' ' })]]) assert.deepEqual(readDraws(bad, 100), []);
  assert.deepEqual(readDraws([drawn('a', -5, 500), drawn('a', 1, 9)], 100).map((d) => d.at), [[0, 100]]);
  assert.deepEqual([blank([drawn('a', 0, 9, 'text', { t: 'x' })]), blank([drawn('a', 0, 9, 'bubble')])], [false, true]);
});

test('spotlights that are seen together are one', () => {
  const r = together([drawn('a', 0, 20, 'spot'), drawn('b', 10, 30, 'spot'), drawn('c', 40, 50, 'spot')]);
  assert.deepEqual(r.map((x) => [x.shapes.map((s) => s.id).join(''), x.at]), [['a', [0, 10]], ['ab', [10, 20]], ['b', [20, 30]], ['c', [40, 50]]]);
});

test('coverings are the lowest, and what is only on a part taken out is not made', () => {
  const l = [drawn('t', 0, 50, 'text', { t: 'x' }), drawn('s', 0, 50, 'cover', { mode: 'solid' }), drawn('b', 0, 50, 'cover', { mode: 'blur' }), drawn('gone', 60, 70), drawn('edge', 60, 71)];
  assert.deepEqual(planned(l, [[0, 60], [70, 100]], newDoc('', 100, 100, 1)).map((p) => p.shapes[0].id), ['b', 's', 't', 'edge']);
});

test('a covering has whole pixels, outwards', () => {
  assert.deepEqual(outwards([1.5, 2, 3, 3.2], 100, 100), [1, 2, 4, 4]);
  assert.deepEqual(outwards([-5.5, 90.1, 20, 30], 100, 100), [0, 90, 15, 10]);
  assert.equal(outwards([200, 0, 10, 10], 100, 100), null);
});

const key = (t: number, x: number, ease: Ease = 'even'): Key => ({ t, s: { x1: x, y1: 0, x2: x + 10, y2: 20 }, ease });
const moving = (id: string, a: number, b: number, keys: Key[], k = 'rect', more: Partial<Shape> = {}): Drawn => ({ ...drawn(id, a, b, k, more), keys });
const xs = (d: Drawn, ...ts: number[]) => ts.map((t) => Math.round(lookAt(d, t).x1 * 100) / 100);

test('all motion curves survive saving and land on the next point', () => {
  for (const ease of EASES) {
    const keys = [key(0, 0, ease), key(100, 100)];
    assert.equal(readKeys(keys, 'arrow')[0].ease, ease);
    const d = moving('a', 0, 120, keys);
    assert.deepEqual(xs(d, 0, 100), [0, 100]);
    assert.equal(speed[ease](0), 0);
    assert.equal(speed[ease](1), 1);
    for (let i = 1; i < 100; i++) assert.ok(Math.abs(lookAt(d, i).x1 - 100 * speed[ease](i / 100)) < 1e-6);
  }
  assert.equal(speed.accelerate(.5), .25);
  assert.equal(speed.decelerate(.5), .75);
  assert.ok(speed.spring(.7) > 1);
  assert.ok(speed.bounce(.4) > speed.bounce(.5));
  assert.ok(speed.shake(.45) > speed.shake(.55));
});

test('covers do not inherit overshooting or oscillating motion', () => {
  for (const e of ['spring', 'bounce', 'shake'] as const) {
    const keys = [key(0, 0, e), key(100, 100)];
    assert.equal(readKeys(keys, 'cover')[0].ease, 'soft');
    assert.deepEqual(xs(moving('c', 0, 120, keys, 'cover'), 50), [50]);
  }
});

test('between two points it goes from one to the other, outside of them it stays', () => {
  const d = moving('a', 0, 60, [key(10, 0), key(20, 100, 'jump'), key(30, 200, 'soft'), key(50, 300)]);
  assert.deepEqual(xs(d, 0, 10, 15, 20, 29, 30, 35, 40, 50, 59), [0, 0, 50, 100, 100, 200, 215.63, 250, 300, 300]);
  assert.equal(lookAt(d, 15), lookAt(d, 15));
  assert.equal(lookAt(drawn('b', 0, 9), 3).x1, 1);
});

test('an arrow bends from one to the other too, also if one of them is straight', () => {
  const s = shape('a', 'arrow', { x1: 0, y1: 0, x2: 30, y2: 0 }), d: Drawn = { s, at: [0, 20], keys: keyed(keyed([], 0, s), 10, { ...s, bend: [[10, 30], [20, 30]] }) };
  const half = lookAt(d, 5).bend!;
  assert.ok(half.every((p) => p[1] === 15), JSON.stringify(half));
  assert.deepEqual([lookAt(d, 0).bend, lookAt(d, 10).bend], [undefined, [[10, 30], [20, 30]]]);
});

test('a box drawn from another corner does not turn inside out', () => {
  const d: Drawn = { s: shape('a', 'cover'), at: [0, 20], keys: keyed(keyed([], 0, shape('a', 'cover')), 10, shape('a', 'cover', { x1: 30, y1: 40, x2: 1, y2: 2 })) };
  assert.deepEqual([lookAt(d, 5).x1, lookAt(d, 5).x2, stands(d, 0)], [1, 30, true]);
});

test('putting it elsewhere makes a point, or changes the one that is there', () => {
  const l = [moving('a', 0, 60, [key(10, 0), key(40, 90)])], to = (t: number, more: Partial<Shape>) => {
    const was = lookAt(l[0], t);
    return changed(l, [was], [{ ...was, ...more }], t, () => assert.fail())[0];
  };
  assert.deepEqual(to(25, { x1: 7 }).keys!.map((k) => [k.t, k.s.x1]), [[10, 0], [25, 7], [40, 90]]);
  assert.deepEqual(to(41, { x1: 7 }).keys!.map((k) => [k.t, k.s.x1]), [[10, 0], [40, 7]]);
  // Its colour is the same all along.
  const red = to(25, { c: '#ff0000' });
  assert.deepEqual([red.keys === l[0].keys, lookAt(red, 10).c, lookAt(red, 25).x1], [true, '#ff0000', 45]);
});

test('a copy moves the same way from where it was put', () => {
  const d = moving('a', 0, 60, [key(0, 0), key(50, 100)]), was = lookAt(d, 25), c = copyOf(d, { ...was, id: 'b', y1: was.y1 + 5, y2: was.y2 + 5 }, 25);
  assert.deepEqual([c.at, c.keys!.map((k) => [k.t, k.s.x1, k.s.y1])], [[0, 60], [[0, 0, 5], [50, 100, 5]]]);
});

test('what is saved of the points comes back, damaged ones do not', () => {
  const l = [moving('a', 0, 60, [key(0, 0, 'jump'), key(50, 100, 'soft')])];
  assert.deepEqual(readDraws(JSON.parse(JSON.stringify(l)), 100), l);
  assert.deepEqual(readKeys([null, {}, { t: 1 }, { t: 'x', s: key(0, 0).s }, { t: 1, s: { ...key(0, 0).s, bend: [[1]] } }, { ...key(5, 1), ease: 'x' }, key(5, 2), key(2, 3)], 'rect').map((k) => [k.t, k.s.x1, k.ease]), [[2, 3, 'even'], [5, 1, 'soft']]);
  assert.equal(readKeys('x', 'rect').length, 0);
});

test('for the video it is made for every picture on which it is elsewhere, without a gap', () => {
  const d = moving('a', 5, 40, [key(10, 0), key(14, 100), key(20, 100), key(24, 0)]), all = turns([d], d.at, wanted([[0, 50]]));
  assert.deepEqual(all.map((x) => x.at), [[5, 11], [11, 12], [12, 13], [13, 14], [14, 21], [21, 22], [22, 23], [23, 24], [24, 40]]);
  for (const { shapes, at } of all) for (let t = at[0]; t < at[1]; t++) assert.ok(same(shapes[0], lookAt(d, t)), String(t));
  // Cut out and in a GIF: only the pictures that are needed, but still without a gap.
  const some = turns([d], d.at, wanted([[0, 12], [13, 50]], 3));
  assert.deepEqual([some[0].at[0], some[some.length - 1].at[1], some.every((x, i) => !i || x.at[0] === some[i - 1].at[1])], [5, 40, true]);
  for (const t of wanted([[0, 12], [13, 50]], 3)) if (t >= 5 && t < 40) assert.ok(same(some.find((x) => x.at[0] <= t && t < x.at[1])!.shapes[0], lookAt(d, t)), String(t));
  assert.deepEqual(wanted([[0, 4], [10, 14]], 3), [0, 3, 12]);
});

test('a spotlight that moves next to one that does not', () => {
  const r = together([moving('a', 0, 10, [key(0, 0), key(2, 20)], 'spot'), drawn('b', 5, 20, 'spot')], wanted([[0, 20]]));
  assert.deepEqual(r.map((x) => [x.shapes.map((s) => s.id).join(''), x.at]), [['a', [0, 1]], ['a', [1, 2]], ['a', [2, 5]], ['ab', [5, 10]], ['b', [10, 20]]]);
});

test('its way has no line where it jumps, and points at one place are one', () => {
  const way = trailOf(moving('a', 0, 60, [key(0, 0), key(10, 100), key(20, 100, 'jump'), key(30, 0)]), 5)!;
  assert.deepEqual([way.lines.length, way.lines[0].length, way.stops.map((s) => s.n)], [1, 3, [[0, 3], [1, 2]]]);
  assert.deepEqual([trailOf(drawn('a', 0, 60), 5).lines, trailOf(drawn('a', 0, 60), 5).stops.map((s) => s.n)], [[], [[0]]]);
  assert.deepEqual(trailOf(moving('a', 0, 15, [key(0, 0), key(10, 100), key(20, 200)]), 5).stops.length, 2);
});

const whens = (d: Drawn, all = 100) => stops(d, all).map((p) => `${p.which}:${p.t}`).join(' ');

test('one that stood still begins to move when it is put elsewhere, but not where it appears', () => {
  const l = [drawn('a', 10, 60)], put = (t: number) => changed(l, [l[0].s], [{ ...l[0].s, x1: 9 }], t, () => assert.fail())[0];
  assert.deepEqual([put(10).keys, put(10).s.x1, put(40).keys!.map((k) => [k.t, k.s.x1])], [undefined, 9, [[10, 1], [40, 9]]]);
});

test('it appears and disappears slowly, but all of it is seen while it is worked on', () => {
  const d: Drawn = { ...drawn('a', 10, 60), in: 'fade', out: 'fade' }, show = (t: number) => lookAt(d, t).show;
  assert.deepEqual([show(10), show(18), show(19), show(50), show(51), show(59)], [0.1, 0.9, undefined, undefined, 0.9, 0.1]);
  assert.deepEqual([lookAt(d, 10, true).show, lookAt({ ...d, in: 'draw' }, 10).part! < 0.1, lookAt({ ...d, at: [10, 14] }, 12).show], [undefined, true, 2 / 3]);
  // What is only for that picture is not kept.
  const seen = lookAt(d, 10), r = changed([d], [seen], [{ ...seen, c: 'red' }], 10, () => assert.fail())[0];
  assert.deepEqual([r.s.show, r.s.c, copyOf(d, { ...seen, id: 'b' }, 10).s.show], [undefined, 'red', undefined]);
  assert.deepEqual(turns([d], d.at, wanted([[0, 100]])).map((x) => x.at[0]), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 51, 52, 53, 54, 55, 56, 57, 58, 59]);
});

test('drawings of 1.1 and 1.2 are seen when they were', () => {
  const read = (d: object) => readDraws([JSON.parse(JSON.stringify(d))], 100)[0], old = drawn('a', 20, 50, 'rect');
  assert.deepEqual([read(old), whens(read(old)), whens(read(drawn('c', 0, 100, 'cover')))], [old, 'in:20 out:49', 'in:0 out:99']);
  // Its first point could be later than its beginning, or before that if it was made shorter.
  const later = moving('a', 20, 50, [key(30, 5), key(40, 95)]), before = moving('a', 20, 50, [key(10, 0), key(30, 100), key(70, 500)]);
  assert.deepEqual([whens(read(later)), xs(read(later), 20, 30, 35, 49)], ['in:20 1:30 2:40 out:49', xs(later, 20, 30, 35, 49)]);
  assert.deepEqual([whens(read(before)), xs(read(before), 20, 25, 30, 49)], ['in:20 1:30 out:49', xs(before, 20, 25, 30, 49)]);
  assert.deepEqual([read(moving('a', 20, 50, [key(30, 7)])).keys, read(moving('a', 20, 50, [key(30, 7)])).s.x1], [undefined, 7]);
  // A covering is never faint.
  assert.deepEqual([read({ ...drawn('c', 0, 50, 'cover'), in: 'fade', out: 'fade' }).in, read({ ...drawn('a', 20, 50), in: 'draw', out: 'fade' }).in, read({ ...drawn('r', 0, 50, 'rect'), in: 'draw' }).in], [undefined, 'draw', undefined]);
});

test('a new drawing appears where it was drawn, and its end is that of the video', () => {
  assert.deepEqual([fresh(shape('a'), 40, 100).at, fresh(shape('a'), 40, 100).in, whens(fresh(shape('a'), 40, 100))], [[40, 100], 'fade', 'in:40 out:99']);
  assert.equal(lasts(fresh(shape('a'), 40, 100), 'in'), LASTS);
  // On the last picture it still can be taken hold of. A covering appears at once, and where it was put as well.
  assert.deepEqual(fresh(shape('a'), 99, 100).at, [100 - SHORT, 100]);
  assert.deepEqual(fresh(shape('a', 'cover'), 40, 100), { s: shape('a', 'cover'), at: [40, 100] });
});

test('its end is dragged over the points behind it, and they are kept', () => {
  const d = moving('a', 10, 100, [key(10, 0), key(20, 100), key(40, 900)]), gone = repointed(d, 'out', 30, 100), back = unpointed(gone, 'out', 100);
  assert.deepEqual([gone.at, gone.out, gone.outFor, whens(gone), behind(gone, 100)], [[10, 31], 'fade', LASTS, 'in:10 1:20 out:30', [2]]);
  // What is behind does not count: it stays at its last point.
  assert.deepEqual([xs(gone, 20, 25, 30), goesOn(gone, 1), stands(gone, 1), goesOn(gone, 0)], [[100, 100, 100], false, true, true]);
  assert.deepEqual([whens(back), behind(back, 100), back.out, xs(back, 15, 30, 40)], ['in:10 1:20 2:40 out:99', [], undefined, xs(d, 15, 30, 40)]);
  assert.deepEqual([repointed(gone, 'out', 99, 100).at, repointed(gone, 'out', 0, 100).at, repointed(d, 'out', 99, 100) === d], [[10, 100], [10, 13], true]);
  assert.equal(repointed(drawn('c', 0, 100, 'cover'), 'out', 30, 100).out, undefined);
  // A fade that was wished at the end of the video goes along.
  assert.deepEqual([repointed({ ...d, out: 'fade', outFor: 6 }, 'out', 60, 100).outFor, lookAt({ ...drawn('a', 0, 100), out: 'fade', outFor: 9 }, 99).show], [6, 0.1]);
});

test('points are moved in time between their neighbours, and removed', () => {
  const d = moving('a', 10, 60, [key(10, 0), key(20, 100), key(30, 200)]), to = (which: Which, t: number) => whens(repointed(d, which, t, 100));
  assert.deepEqual([to(1, 25), to(1, 99), to(2, 99), to('in', -9), to('in', 50)], ['in:10 1:25 2:30 out:59', 'in:10 1:27 2:30 out:59', 'in:10 1:20 2:58 out:59', 'in:0 1:20 2:30 out:59', 'in:17 1:20 2:30 out:59']);
  assert.equal(repointed(d, 'in', 5, 100).keys![0].t, 5);
  const one = unpointed(d, 2, 100), none = unpointed(one, 1, 100);
  assert.deepEqual([whens(one), none.keys, none.s.x1, unpointed(d, 'in', 100) === d], ['in:10 1:20 out:59', undefined, 0, true]);
});

test('a click makes a point where it is anyway, but not beside another and not where it is not seen', () => {
  const d = moving('a', 10, 60, [key(10, 0), key(30, 200)]), p = pointAt(d, 20)!;
  assert.deepEqual([whens(p), p.keys![1].s.x1, pointAt(d, 11), pointAt(d, 29), pointAt(d, 59), pointAt(d, 60), pointAt(d, 5)], ['in:10 1:20 2:30 out:59', 100, null, null, null, null, null]);
  const still = pointAt(drawn('a', 10, 60), 30)!;
  assert.deepEqual([whens(still, 60), stands(still, 0), stands(still, 1)], ['in:10 1:30 out:59', true, true]);
  // Put elsewhere on the very last picture it is on, its point is before its end.
  assert.equal(whens(changed([d], [lookAt(d, 59)], [{ ...lookAt(d, 59), x1: 5 }], 59, () => assert.fail())[0]), 'in:10 1:30 2:58 out:59');
});

test('drawings of 1.3 look the same: how long they fade, and that they went on towards a point behind their end', () => {
  const read = (d: object) => readDraws([JSON.parse(JSON.stringify(d))], 100)[0], look = (d: Drawn) => Array.from({ length: 40 }, (_, i) => lookAt(d, 10 + i)).map((s) => [s.x1, s.show, s.part]);
  const old = read({ ...moving('a', 10, 50, [key(10, 0), key(30, 100), key(70, 500)]), s: shape('a', 'arrow'), in: 'draw', out: 'fade' });
  assert.deepEqual([lasts(old, 'in'), lasts(old, 'out'), old.stay, xs(old, 50 - 1)[0] > 200, goesOn(old, 1), behind(old, 100)], [16, 9, undefined, true, true, [2]]);
  // Only when its end is moved does it stay at its last point, and what is saved now is read as it was.
  const now = repointed(old, 'out', 40, 100);
  assert.deepEqual([now.stay, xs(now, 40), lasts(now, 'out'), look(read(now))], [true, [100], 9, look(now)]);
  const made = { ...drawn('a', 0, 100), in: 'fade', inFor: 15, out: 'fade', outFor: 6 };
  assert.deepEqual([read(made).inFor, read(made).out, read(made).outFor, read({ ...made, inFor: 'x', outFor: 1e9 }).inFor, read({ ...made, outFor: 1e9 }).outFor], [15, 'fade', 6, undefined, 300]);
});
