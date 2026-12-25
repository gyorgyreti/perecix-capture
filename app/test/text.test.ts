// Texts and bubbles: how they break, stretch and turn. The canvas is a stand-in whose every letter is half as wide as high.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Point, Shape } from '../src/editor/doc.ts';

(globalThis as { document?: unknown }).document = {
  createElement: () => ({
    getContext: () => ({
      font: '10px x',
      measureText(this: { font: string }, t: string) {
        const size = Number(/([\d.]+)px/.exec(this.font)![1]);
        return { width: [...t].length * size * 0.5, fontBoundingBoxAscent: size * 0.9, fontBoundingBoxDescent: size * 0.2 };
      },
    }),
  }),
};
const { boundsOf, fontOf, fromBox, textBox, turnedTo, wrap } = await import('../src/editor/text.ts');
const { dragHandle, handles, hits } = await import('../src/editor/hit.ts');

const text = (more: Partial<Shape> = {}): Shape => ({ id: 't', k: 'text', x1: 100, y1: 50, x2: 100, y2: 50, t: 'one two three', size: 20, ...more });
const near = (a: Point, b: Point) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001, `${a} is not ${b}`);
const rows = (t: string, letters: number) => wrap(t, letters, (s) => [...s].length);

test('a text breaks where the field it is written in breaks it', () => {
  assert.deepEqual(rows('one two three', 7), ['one two', 'three']);
  assert.deepEqual(rows('one  two', 3), ['one', 'two'], 'spaces hang over the edge');
  assert.deepEqual(rows('well-known', 6), ['well-', 'known']);
  assert.deepEqual(rows('a 12-14', 6), ['a', '12-14'], 'numbers stay together');
  assert.deepEqual(rows('a/b?x=1', 5), ['a/b?', 'x=1']);
  assert.deepEqual(rows('ok? yes', 3), ['ok?', 'yes']);
  assert.deepEqual(rows('abcdefg h', 3), ['abc', 'def', 'g h'], 'a long word is broken inside');
  assert.deepEqual(rows('', 3), ['']);
  assert.deepEqual(rows('👍👍👍', 1), ['👍', '👍', '👍'], 'no letter is halved');
  assert.deepEqual(rows('abc', 0), ['a', 'b', 'c'], 'it ends even without any room');
});

test('the sides of a text give it room, the corners make it larger', () => {
  const s = text(), { w, h } = textBox(s);
  const wide = dragHandle(s, 'e', [100 + w / 2, 60], false);
  assert.equal(wide.size, 20);
  assert.ok(textBox(wide).rows.length > 1 && textBox(wide).h > h);
  const left = dragHandle(s, 'w', [100 - 40, 60], false);
  near([left.x1, textBox(left).w], [60, w + 40]);
  const large = dragHandle(s, 'se', [100 + 2 * w, 50 + 2 * h], false);
  assert.ok(Math.abs(large.size! - 40) < 0.01 && textBox(large).rows.length === 1);
  const up = dragHandle(s, 'nw', [100 - w, 50 - h], false);
  near(fromBox(up, [textBox(up).w, textBox(up).h]), [100 + w, 50 + h]);
  const low = dragHandle(s, 's', [0, 10], false);
  assert.equal(textBox(low).h, h, 'never lower than its rows');
});

test('a text turns around its middle, and is hit where it is seen', () => {
  const s = text(), { w, h } = textBox(s), middle: Point = [100 + w / 2, 50 + h / 2];
  const t = turnedTo(s, 90);
  near(fromBox(t, [w / 2, h / 2]), middle);
  assert.ok(hits(t, [middle[0], middle[1] - w / 2 + 4], 1) && !hits(t, [100 + 4, middle[1]], 1));
  const [, , bw, bh] = boundsOf(t);
  assert.ok(Math.abs(bw - h) < 1 && Math.abs(bh - w) < 1);
  assert.equal(turnedTo(t, 360).rot, undefined);
  assert.equal(turnedTo(s, 270).rot, -90);
  // By its handle: straight to the right of the middle is a quarter turn, and near that it snaps there.
  assert.equal(dragHandle(s, 'turn', [middle[0] + 300, middle[1] + 3], false).rot, 90);
  assert.equal(dragHandle(s, 'turn', [middle[0] + 300, middle[1] - 220], true).rot! % 15, 0);
  // A side of a turned text: the opposite one stays.
  const before = fromBox(t, [0, h / 2]), wider = dragHandle(t, 'e', fromBox(t, [w + 30, h / 2]), false);
  near(fromBox(wider, [0, textBox(wider).h / 2]), before);
  assert.equal(handles(s, 7).filter(([k]) => k.startsWith('turn')).length, 2);
});

test('texts of earlier versions look as they did', () => {
  assert.match(fontOf(text()), /^700 20px /);
  assert.match(fontOf(text({ k: 'bubble' })), /^600 20px /);
  assert.match(fontOf(text({ font: 'A"b\\', italic: true, bold: false })), /^italic 400 20px "Ab", /);
  assert.deepEqual([textBox(text()).x, textBox(text()).y], [0, 0].map((v) => textBox(text({ pad: 0 })).x + v));
});
