import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const output = process.argv[2];
if (!output) throw new Error('Supply a new output file for dependency notices.');
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--offline', '--locked', '--format-version=1', '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', join(dir, 'src-tauri', 'Cargo.toml')], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
const nodes = new Map(meta.resolve.nodes.map(node => [node.id, node]));
const packages = meta.packages.filter(pkg => pkg.source && nodes.has(pkg.id)).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const bodies = new Map();
const entries = packages.map(pkg => {
  const folder = dirname(pkg.manifest_path);
  const files = new Set(readdirSync(folder, { withFileTypes: true }).filter(f => f.isFile() && /^(licen[cs]e|copying|notice|copyright|unlicense|apache|mit)(?:$|[._-])/i.test(f.name)).map(f => f.name));
  if (pkg.license_file) files.add(pkg.license_file);
  const references = [...files].sort().map(name => {
    const text = readFileSync(join(folder, name), 'utf8').trim();
    if (!bodies.has(text)) bodies.set(text, bodies.size + 1);
    return `${name} [${bodies.get(text)}]`;
  });
  return `${pkg.name} ${pkg.version} — ${pkg.license || 'See referenced terms'}${references.length ? ` — ${references.join(', ')}` : ''}`;
});
const fonts = JSON.parse(readFileSync(join(dir, '../fonts/manifest.json'), 'utf8'));
const fontNotices = fonts.flatMap(font => [
  `${font.package}@${font.version} — SIL Open Font License 1.1`,
  readFileSync(join(dir, '..', font.license), 'utf8').trim(), '',
]);
const text = ['Video Tagger — Windows x64 dependency notices', '', 'The Windows-filtered Cargo dependency graph is listed below; it includes build-time dependencies.', 'The Rust and JavaScript build toolchains are not packaged. Microsoft WebView2 is maintained separately.', '', ...fontNotices, ...entries, '', ...[...bodies].flatMap(([body, n]) => [`----- Notice ${n} -----`, body, ''])].join('\n');
writeFileSync(output, text, { flag: 'wx' });
