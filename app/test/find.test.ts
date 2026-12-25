import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byDay, found, programs } from '../src/views/find';

const now = new Date(2026, 11, 25, 12).getTime(), day = 864e5;
const item = (name: string, ago: number, more = {}) => ({ id: name, name, at: now - ago * day, w: 1, h: 1, ...more });
const items = [
  item('Rendelések', 0, { app: 'Chrome', title: 'Mintabolt' }),
  item('Map', 1, { app: 'Maps' }),
  item('Sheet', 6, { app: 'Maps' }),
  item('Article', 40, { url: 'https://example.com/a', app: 'Chrome' }),
];
const names = (l: { name: string }[]) => l.map((i) => i.name).join();

test('search ignores accents and needs every word', () => {
  assert.equal(names(found(items, 'all', 'rendeles minta', 'any', now)), 'Rendelések');
  assert.equal(names(found(items, 'all', 'example.com', 'any', now)), 'Article');
  assert.equal(names(found(items, 'all', 'map chrome', 'any', now)), '');
});

test('filters', () => {
  assert.equal(names(found(items, 'web', '', 'any', now)), 'Article');
  assert.equal(names(found(items, 'app:Chrome', '', 'any', now)), 'Rendelések');
  assert.equal(names(found(items, 'all', '', 'today', now)), 'Rendelések');
  assert.equal(names(found(items, 'all', '', '7', now)), 'Rendelések,Map,Sheet');
  assert.deepEqual(programs(items), [['Maps', 2], ['Chrome', 1]]);
  assert.deepEqual(byDay(items).map((d) => d[1].length), [1, 1, 1, 1]);
});
