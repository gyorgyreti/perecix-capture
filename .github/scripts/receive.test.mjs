import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { receive, checks } from './receive.mjs';

const key = 'a'.repeat(40);
const bytes = Buffer.from('local test payload');
const digest = createHash('sha256').update(bytes).digest('hex');
function source(platform, id) {
  const file = platform === 'mac' ? 'perecix-capture' : 'capture-setup.exe';
  return {
    id, draft: true, tag_name: 'local-capture-' + platform + '-' + key,
    assets: ['ready.json', file].map((name, i) => ({ id: id + i, name, state: 'uploaded' })),
    manifest: { key, platform, file, sha256: digest, commit: 'b'.repeat(40) }
  };
}
function github(...drafts) {
  return path => {
    if (path === '?per_page=100') return JSON.stringify(drafts);
    for (const d of drafts) {
      if (path === '/assets/' + d.id) return JSON.stringify(d.manifest);
      if (path === '/assets/' + (d.id + 1)) return bytes;
    }
    throw Error('Missing asset');
  };
}
test('two independent inputs for the same tree', () => {
  const api = github(source('mac', 10), source('windows', 20));
  assert.equal(receive('mac', key, api).id, 10);
  assert.equal(receive('windows', key, api).id, 20);
});
test('missing, corrupt or incompatible Mac input leaves Windows usable', () => {
  for (const change of [
    d => d.draft = false, d => d.assets.pop(), d => d.manifest.key = 'c'.repeat(40),
    d => d.manifest.platform = 'windows', d => d.manifest.file = '../wrong',
    d => d.manifest.sha256 = '0'.repeat(64), d => d.assets[1].state = 'new'
  ]) {
    const mac = source('mac', 10);
    change(mac);
    const api = github(mac, source('windows', 20));
    assert.equal(receive('mac', key, api), undefined);
    assert.equal(receive('windows', key, api).id, 20);
  }
});
test('fall back on ambiguity, absence and network failure', () => {
  assert.equal(receive('mac', key, github(source('mac', 10), source('mac', 30))), undefined);
  assert.equal(receive('windows', key, github()), undefined);
  assert.equal(receive('windows', key, () => { throw Error('offline'); }), undefined);
});

test('require both matching test executables and the installer revision', () => {
  for (const platform of ['mac', 'windows']) {
    const suffix = platform === 'mac' ? '' : '.exe';
    const files = { ['drive'+suffix]: digest, ['record'+suffix]: digest };
    const read = name => name === 'checks.json' ? JSON.stringify({ platform, key, commit: key, files }) : bytes;
    assert.equal(checks(platform, key, key, read).length, 2);
    assert.throws(() => checks(platform, key, 'bad', read));
    delete files['record'+suffix];
    assert.throws(() => checks(platform, key, key, read));
  }
});
