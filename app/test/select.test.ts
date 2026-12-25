import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clamped, hit, inside, resized, spanned } from '../src/views/select';

const box = { x: 100, y: 50, w: 200, h: 100 };

test('a selection is made of whole pixels, in any direction', () => {
  assert.deepEqual(spanned([10.4, 20.6], [30.2, 25.1]), { x: 10, y: 20, w: 21, h: 6 });
  assert.deepEqual(spanned([30, 25], [10, 20]), { x: 10, y: 20, w: 20, h: 5 });
  assert.deepEqual(spanned([30, 30], [10, 25], true), { x: 25, y: 25, w: 5, h: 5 });
});

test('handles', () => {
  assert.equal(hit(box, [102, 48], 6), 'nw');
  assert.equal(hit(box, [200, 151], 6), 's');
  assert.equal(hit(box, [300, 100], 6), 'e');
  assert.equal(hit(box, [200, 100], 6), null);
  assert.equal(hit(box, [102, 20], 6), null);
  assert.ok(inside(box, [100, 50]) && !inside(box, [300, 50]));
});

test('resizing turns over, and never gets empty', () => {
  assert.deepEqual(resized(box, 'se', 10, -20), { x: 100, y: 50, w: 210, h: 80 });
  assert.deepEqual(resized(box, 'w', 250, 7), { x: 300, y: 50, w: 50, h: 100 });
  assert.deepEqual(resized(box, 'n', 0, 100), { x: 100, y: 150, w: 200, h: 1 });
});

test('it stays on the screen', () => {
  assert.deepEqual(clamped({ x: -10, y: 5, w: 50, h: 500 }, 400, 300), { x: 0, y: 5, w: 40, h: 295 });
  assert.deepEqual(clamped({ x: 390, y: -5, w: 50, h: 50 }, 400, 300, true), { x: 350, y: 0, w: 50, h: 50 });
});
