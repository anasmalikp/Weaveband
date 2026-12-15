const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const source = path.resolve('android/app/build/outputs/apk/release');
const metadata = JSON.parse(fs.readFileSync(path.join(source, 'output-metadata.json'), 'utf8'));
const variants = new Map();
for (const item of metadata.elements) {
  const abi = (item.filters || []).find(filter => filter.filterType === 'ABI')?.value || 'universal';
  if (!['universal', 'arm64-v8a', 'armeabi-v7a'].includes(abi) || variants.has(abi)) throw new Error('Unexpected APK variants.');
  if (path.basename(item.outputFile) !== item.outputFile || !item.outputFile.endsWith('.apk')) throw new Error('Invalid APK filename.');
  if (!Number.isSafeInteger(item.versionCode) || item.versionCode < 1 || !/^\d+(\.\d+)+$/.test(item.versionName)) throw new Error('Invalid APK version metadata.');
  variants.set(abi, item);
}
if (variants.size !== 3) throw new Error('Expected a universal APK and both phone architecture APKs.');
const universal = variants.get('universal');
if ([...variants.values()].some(item => item.versionCode !== universal.versionCode || item.versionName !== universal.versionName)) throw new Error('APK versions do not match.');
fs.mkdirSync('release', { recursive: true });
const hashes = [];
for (const [abi, item] of variants) {
  const suffix = abi === 'universal' ? '' : `-${abi}`;
  const bytes = fs.readFileSync(path.join(source, item.outputFile));
  for (const name of [`WeaveBand${suffix}-latest.apk`, `WeaveBand-${item.versionName}-${item.versionCode}${suffix}.apk`]) {
    fs.writeFileSync(path.join('release', name), bytes);
    hashes.push(`${crypto.createHash('sha256').update(bytes).digest('hex')}  ${name}`);
  }
}
fs.writeFileSync('release/SHA256SUMS.txt', hashes.join('\n') + '\n');
fs.writeFileSync('release/RELEASE_NOTES.md', [
  `Weave Band ${universal.versionName} (${universal.versionCode})`, '',
  `Source commit: ${process.env.GITHUB_SHA || 'local'}`, '',
  'Download **WeaveBand-latest.apk** for a universal Android 7.0+ installation, or choose the smaller APK for your phone architecture.', '',
  `Signing: ${process.env.WEAVEBAND_SIGNING_MODE || 'not specified'}.`,
  'Updates require the same signing key as the installed app.', '',
  'SHA-256 checksums are included in SHA256SUMS.txt.',
].join('\n') + '\n');
console.log(`Prepared ${variants.size} APK variants for ${universal.versionName} (${universal.versionCode}).`);
