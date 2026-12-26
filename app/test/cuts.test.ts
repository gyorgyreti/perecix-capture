import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutAt, ends, kept, length, merged, moved, piece, readCuts, split, take, trimmed, type Cuts } from '../src/cutter/cuts.ts';

const none: Cuts = { cuts: [], splits: [] };

test('parts that touch are one', () => {
  assert.deepEqual(merged([[50, 60], [-5, 10], [10, 20], [55, 200], [30, 30]], 100), [[0, 20], [50, 100]]);
});

test('what is kept is the rest', () => {
  const cuts = merged([[0, 10], [40, 50]], 100);
  assert.deepEqual(kept(cuts, 100), [[10, 40], [50, 100]]);
  assert.deepEqual(kept(cuts, 100, [30, 60]), [[30, 40], [50, 60]]);
  assert.deepEqual(kept(cuts, 100, [42, 48]), []);
  assert.deepEqual(kept([], 100), [[0, 100]]);
  assert.equal(length(kept(cuts, 100)), 80);
  assert.deepEqual([ends(cuts, 100), ends([[90, 100]], 100), cutAt(cuts, 40), cutAt(cuts, 50)], [[10, 100], [0, 90], 1, -1]);
});

test('taking out, but never everything', () => {
  const c = take({ cuts: [], splits: [20, 60] }, [10, 30], 100)!;
  assert.deepEqual(c, { cuts: [[10, 30]], splits: [60] });
  assert.equal(take(c, [0, 100], 100), null);
  assert.equal(take(none, [1, 100], 100), null);
});

test('the ends can be moved over a cut, and back', () => {
  const c: Cuts = { cuts: [[40, 50]], splits: [] };
  assert.deepEqual(trimmed(c, 'start', 45, 100), { at: 45, cuts: [[0, 50]] });
  assert.deepEqual(trimmed(c, 'start', 60, 100), { at: 60, cuts: [[0, 60]] });
  assert.deepEqual(trimmed(c, 'start', 0, 100), { at: 0, cuts: [[40, 50]] });
  assert.deepEqual(trimmed(c, 'end', 30, 100), { at: 30, cuts: [[30, 100]] });
  assert.equal(trimmed(c, 'end', -5, 100).at, 3);
});

test('a side of a cut can be moved', () => {
  const c: Cuts = { cuts: [[10, 20], [40, 50]], splits: [] };
  assert.deepEqual(moved(c, c.cuts[1], 0, 30, 100), { at: 30, cuts: [[10, 20], [30, 50]] });
  assert.deepEqual(moved(c, c.cuts[1], 0, 70, 100), { at: 49, cuts: [[10, 20], [49, 50]] });
  assert.deepEqual(moved(c, c.cuts[1], 0, 15, 100).cuts, [[10, 50]]);
});

test('split pieces', () => {
  const c = split(split(none, 30, 100)!, 60, 100)!;
  assert.deepEqual(piece(c, 40, 100), [30, 60]);
  assert.deepEqual(piece(c, 5, 100), [0, 30]);
  assert.equal(piece(none, 5, 100), null);
  assert.equal(split(c, 30, 100), null);
  assert.equal(split({ cuts: [[10, 20]], splits: [] }, 15, 100), null);
});

test('a damaged document does no harm', () => {
  for (const bad of [null, {}, { cuts: 'x' }, { cuts: [[1]], splits: ['a'] }, { cuts: [[0, 1000]] }]) assert.deepEqual(readCuts(bad, 100), none);
  assert.deepEqual(readCuts({ cuts: [[5, 10]], splits: [7, 50, 500] }, 100), { cuts: [[5, 10]], splits: [50] });
});
