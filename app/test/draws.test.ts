import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCuts, take } from '../src/cutter/cuts.ts';
import { blank, changed, LONG, readDraws, rows, seenAt, shifted, SHORT, spanOf, stretched, type Drawn } from '../src/cutter/draws.ts';
import { outwards, planned, together } from '../src/cutter/layers.ts';
import { newDoc, type Shape } from '../src/editor/doc.ts';

const shape = (id: string, k = 'arrow', more: Partial<Shape> = {}) => ({ id, k, x1: 1, y1: 2, x2: 30, y2: 40, ...more }) as Shape;
const drawn = (id: string, a: number, b: number, k = 'arrow', more: Partial<Shape> = {}): Drawn => ({ s: shape(id, k, more), at: [a, b] });
const ids = (l: { s: Shape }[]) => l.map((d) => d.s.id);

test('a new drawing is seen for five seconds of the finished video, a covering all along', () => {
  assert.deepEqual(spanOf('arrow', 100, [], 1000), [100, 100 + LONG]);
  assert.deepEqual(spanOf('arrow', 100, [[150, 200]], 1000), [100, 150 + LONG]);
  assert.deepEqual(spanOf('arrow', 990, [], 1000), [990, 1000]);
  // On the last picture it still can be taken hold of.
  assert.deepEqual(spanOf('arrow', 999, [], 1000), [1000 - SHORT, 1000]);
  assert.deepEqual(spanOf('cover', 500, [[0, 100]], 1000), [0, 1000]);
});

test('a drawing is seen from its first picture until its last', () => {
  const l = [drawn('a', 10, 20), drawn('b', 15, 30)];
  assert.deepEqual([9, 10, 15, 19, 20, 30].map((t) => ids(seenAt(l, t)).join('')), ['', 'a', 'ab', 'ab', 'b', '']);
});

test('changing what is seen leaves the others alone', () => {
  const l = [drawn('a', 0, 10), drawn('b', 5, 20), drawn('c', 50, 60)], before = [l[0].s, l[1].s], other = { ...l[1].s, x1: 9 };
  const r = changed(l, before, [other, shape('d')], () => [5, 9]);
  assert.deepEqual(ids(r), ['b', 'c', 'd']);
  assert.deepEqual([r[0].s.x1, r[0].at, r[1] === l[2], r[2].at], [9, [5, 20], true, [5, 9]]);
});

test('the ends and the whole of it can be dragged', () => {
  const l = [drawn('a', 40, 60), drawn('b', 0, 5)], at = (r: Drawn[]) => r[0].at;
  assert.deepEqual(at(stretched(l, 'a', 0, 20, 100)), [20, 60]);
  assert.deepEqual(at(stretched(l, 'a', 0, 90, 100)), [60 - SHORT, 60]);
  assert.deepEqual(at(stretched(l, 'a', 1, 500, 100)), [40, 100]);
  assert.deepEqual(at(stretched(l, 'a', 1, 0, 100)), [40, 40 + SHORT]);
  assert.deepEqual(at(shifted(l, 'a', -70, 100, [], 0)), [0, 20]);
  assert.deepEqual(at(shifted(l, 'a', 11, 100, [50], 3)), [50, 70]);
  assert.equal(stretched(l, 'x', 0, 1, 100), l);
});

test('as few rows as can be', () => {
  const r = rows([drawn('c', 20, 30), drawn('a', 0, 20), drawn('b', 10, 25), drawn('d', 25, 40)]);
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => r.get(id)), [0, 1, 0, 1]);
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
