const { createHash } = require('node:crypto');
const fs = require('node:fs');

function matchesPayload(built, packaged, edition) {
  if (edition === 'portable') return built.equals(packaged);
  if (edition !== 'installed') throw Error('Unknown edition');
  // Tauri CLI 2.13.0 (tauri-bundler 2.11.0, bundle.rs::patch_binary) replaces the first marker
  // before NSIS reads the executable, then restores the compiler output.
  const offset = built.indexOf('__TAURI_BUNDLE_TYPE_VAR_UNK');
  if (offset < 0) return built.equals(packaged);
  const expected = Buffer.from(built);
  expected.write('__TAURI_BUNDLE_TYPE_VAR_NSS', offset, 'ascii');
  return expected.equals(packaged);
}

if (require.main === module) {
  const [builtFile, packageFile, edition] = process.argv.slice(2);
  const packaged = fs.readFileSync(packageFile);
  if (!matchesPayload(fs.readFileSync(builtFile), packaged, edition)) {
    throw Error('Package executable differs from the expected edition payload.');
  }
  const hash = createHash('sha256').update(packaged).digest('hex');
  const message = `Verified ${edition} application SHA256 ${hash}`;
  console.log(message);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n');
}
module.exports = { matchesPayload };
