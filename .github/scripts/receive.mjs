// Import only completed, unpublished inputs. Never use a tag URL or a filename supplied by the manifest.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function verify(platform, key, read) {
  const file = { windows: 'capture-setup.exe', mac: 'perecix-capture' }[platform];
  if (!['windows', 'mac'].includes(platform) || !/^[a-f0-9]{40}$/.test(key)) throw Error('Invalid platform or tree key');
  const info = JSON.parse(read('ready.json'));
  if (info.platform !== platform || info.key !== key || info.file !== file || !/^[a-f0-9]{40}$/.test(info.commit))
    throw Error('Wrong platform or source');
  const bytes = read(file);
  if (!bytes.length || createHash('sha256').update(bytes).digest('hex') !== info.sha256)
    throw Error('Invalid payload');
  console.log('Verified', platform, info.commit, bytes.length, 'bytes');
  return { bytes, file, commit: info.commit };
}

export function checks(platform, key, commit, read) {
  const info = JSON.parse(read('checks.json'));
  if (info.platform !== platform || info.key !== key || info.commit !== commit) throw Error('Wrong check source');
  return ['drive', 'record'].map(base => {
    const name = base + (platform === 'windows' ? '.exe' : '');
    const bytes = read(name);
    if (!bytes.length || createHash('sha256').update(bytes).digest('hex') !== info.files[name])
      throw Error('Invalid test executable');
    return { name, bytes };
  });
}

export function receive(platform, key, api) {
  const tag = 'local-capture-' + platform + '-' + key;
  let input;
  try {
    const drafts = JSON.parse(api('?per_page=100')).filter(r => r.draft && r.tag_name === tag && Number.isSafeInteger(r.id));
    if (drafts.length === 1) {
      const draft = drafts[0];
      const read = name => {
        const asset = draft.assets.find(a => a.name === name && a.state === 'uploaded');
        if (!asset || !Number.isSafeInteger(asset.id)) throw Error('Incomplete input');
        return api('/assets/' + asset.id, '-H', 'Accept: application/octet-stream');
      };
      const { bytes, file, commit } = verify(platform, key, read);
      input = { bytes, file, id: draft.id };
      try {
        input.tests = checks(platform, key, commit, read);
      } catch {
        console.warn('Using hosted test build for', platform);
      }
    }
  } catch {
    console.warn('Local input unavailable or invalid. Building on GitHub instead.');
  }
  return input;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [platform, key, local] = process.argv.slice(2);
  const api = (path, ...args) => execFileSync('gh', ['api', 'repos/{owner}/{repo}/releases' + path, ...args],
    { maxBuffer: 256 * 1024 * 1024, timeout: 60000 });
  if (local) {
    const read = name => readFileSync(join(local, name));
    checks(platform, key, verify(platform, key, read).commit, read);
  }
  const input = !local && receive(platform, key, api);
  if (input) {
    mkdirSync('incoming/' + platform, { recursive: true });
    writeFileSync(join('incoming', platform, input.file), input.bytes);
    if (input.tests) {
      for (const { name, bytes } of input.tests) writeFileSync(join('incoming', platform, name), bytes);
      writeFileSync(process.env.GITHUB_OUTPUT, platform + '_tests=yes\n', { flag: 'a' });
    }
    writeFileSync(process.env.GITHUB_OUTPUT, platform + '=' + input.id + '\n', { flag: 'a' });
  }
}
