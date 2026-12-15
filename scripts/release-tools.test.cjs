const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const packager = path.join(__dirname, 'package-release.cjs');
const signer = path.join(__dirname, 'prepare-release-signing.cjs');

function fixture(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'weaveband-release-test-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp);
    fs.rmSync(root, { recursive: true });
  });
  const output = path.join(root, 'android/app/build/outputs/apk/release');
  fs.mkdirSync(output, { recursive: true });
  const elements = ['universal', 'arm64-v8a', 'armeabi-v7a'].map(abi => ({
    outputFile: `${abi}.apk`, versionCode: 1000101, versionName: '1.1.1000101',
    filters: abi === 'universal' ? [] : [{ filterType: 'ABI', value: abi }],
  }));
  for (const item of elements) fs.writeFileSync(path.join(output, item.outputFile), `fixture-${item.outputFile}`);
  const save = () => fs.writeFileSync(path.join(output, 'output-metadata.json'), JSON.stringify({ elements }));
  save();
  return { root, elements, save };
}
test('release assets retain universal bytes and publish matching checksums', t => {
  const { root } = fixture(t);
  const result = spawnSync(process.execPath, [packager], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const apk = fs.readFileSync(path.join(root, 'release/WeaveBand-latest.apk'));
  assert.equal(apk.toString(), 'fixture-universal.apk');
  const hash = crypto.createHash('sha256').update(apk).digest('hex');
  assert.match(fs.readFileSync(path.join(root, 'release/SHA256SUMS.txt'), 'utf8'), new RegExp(`${hash}  WeaveBand-latest.apk`));
  assert.equal(fs.readdirSync(path.join(root, 'release')).filter(name => name.endsWith('.apk')).length, 6);
});
test('incomplete, mismatched and escaping APK metadata cannot be published', t => {
  for (const mutate of [items => items.pop(), items => { items[1].versionCode++; }, items => { items[0].outputFile = '../other.apk'; }]) {
    const f = fixture(t); mutate(f.elements); f.save();
    const result = spawnSync(process.execPath, [packager], { cwd: f.root, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.equal(fs.existsSync(path.join(f.root, 'release')), false);
  }
});
test('signing accepts no secrets, rejects partial secrets and restores a complete key', t => {
  const { root } = fixture(t);
  const envFile = path.join(root, 'github-env');
  const env = { ...process.env, KEYSTORE_BASE64: '', STORE_PASSWORD: '', KEY_ALIAS: '', KEY_PASSWORD: '', GITHUB_ENV: envFile, RUNNER_TEMP: root };
  assert.equal(spawnSync(process.execPath, [signer], { env, encoding: 'utf8' }).status, 0);
  assert.match(fs.readFileSync(envFile, 'utf8'), /bundled development key/);
  assert.notEqual(spawnSync(process.execPath, [signer], { env: { ...env, KEY_ALIAS: 'partial' }, encoding: 'utf8' }).status, 0);
  const privateEnv = { ...env, KEYSTORE_BASE64: Buffer.from('fixture-key').toString('base64'), STORE_PASSWORD: 'fixture', KEY_ALIAS: 'fixture', KEY_PASSWORD: 'fixture' };
  assert.equal(spawnSync(process.execPath, [signer], { env: privateEnv, encoding: 'utf8' }).status, 0);
  assert.equal(fs.readFileSync(path.join(root, 'weaveband-release.keystore'), 'utf8'), 'fixture-key');
});
