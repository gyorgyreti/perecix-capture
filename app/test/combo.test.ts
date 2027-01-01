import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comboOf } from '../src/views/combo';

const press = (code: string, mods = '') => ({ code, key: '', ctrlKey: mods.includes('c'), altKey: mods.includes('a'), shiftKey: mods.includes('s'), metaKey: mods.includes('m') });

test('combinations are read by the place of the key', () => {
  assert.equal(comboOf(press('Digit1', 'cs'), true), 'ctrl+shift+1');
  assert.equal(comboOf(press('KeyA', 'ma'), true), 'alt+cmd+a');
  assert.equal(comboOf(press('F9', 'm'), false), 'win+f9');
  assert.equal(comboOf(press('ArrowUp', 'c'), false), 'ctrl+arrowup');
  assert.equal(comboOf(press('Comma', 'c'), false), 'ctrl+,');
  assert.equal(comboOf(press('PrintScreen'), false), 'printscreen');
  assert.equal(comboOf(press('ShiftLeft', 's'), false), null);
});
