const fs = require('node:fs');
const path = require('node:path');

const names = ['KEYSTORE_BASE64', 'STORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD'];
const configured = names.filter(name => process.env[name]);
if (configured.length && configured.length !== names.length) {
  throw new Error('Set all four ANDROID signing secrets together, or leave all four unset.');
}
if (!process.env.GITHUB_ENV || !process.env.RUNNER_TEMP) throw new Error('This script is intended for GitHub Actions.');
if (configured.length) {
  const file = path.join(process.env.RUNNER_TEMP, 'weaveband-release.keystore');
  const bytes = Buffer.from(process.env.KEYSTORE_BASE64.replace(/\s/g, ''), 'base64');
  if (!bytes.length) throw new Error('The signing keystore is empty.');
  fs.writeFileSync(file, bytes, { mode: 0o600 });
  fs.appendFileSync(process.env.GITHUB_ENV, `WEAVEBAND_RELEASE_STORE_FILE=${file}\nWEAVEBAND_SIGNING_MODE=private release key\n`);
} else {
  fs.appendFileSync(process.env.GITHUB_ENV, 'WEAVEBAND_SIGNING_MODE=bundled development key\n');
  console.log('Using the existing bundled development signing key, matching local release builds.');
}
