import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LARGEST, LONGEST, nameOf, sizeOf, stops } from '../extension/src/plan';

test('a page as sharp as it fits', () => {
  assert.deepEqual(sizeOf(1200, 5000, 2), { scale: 2, w: 2400, h: 10000, shown: 5000 });
  const less = sizeOf(1200, 25_000, 2);
  assert.ok(less.scale < 2 && less.scale > 1 && less.shown === 25_000 && less.h <= LONGEST);
  const cut = sizeOf(1200, 90_000, 1);
  assert.deepEqual([cut.scale, cut.shown, cut.h], [1, LONGEST, LONGEST]);
  const wide = sizeOf(3000, 32_000, 2);
  assert.ok(wide.w * wide.h <= LARGEST * 1.001 && wide.shown === 32_000);
});

test('the stops cover everything once', () => {
  assert.deepEqual(stops(0, 2500, 1000, 1500), [0, 1000, 1500]);
  assert.deepEqual(stops(0, 900, 1000, 0), [0]);
  assert.deepEqual(stops(300, 1700, 1000, 5000), [300, 1300]);
  assert.deepEqual(stops(4900, 5100, 1000, 4500), [4500]);
});

test('names', () => {
  assert.equal(nameOf('Orders: 12/2026 | Shop...', ''), 'Orders 12 2026 Shop');
  assert.equal(nameOf('', 'https://example.com/a'), 'example.com');
  assert.equal(nameOf('', ''), 'Perecix Capture');
});
