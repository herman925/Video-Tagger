import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('staging rejects a shared workbench resource missing from the package allowlist', t => {
  const source = new URL('../../', import.meta.url);
  const fixture = mkdtempSync(join(tmpdir(), 'vt-stage-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  mkdirSync(join(fixture, 'desktop'));
  if (existsSync(new URL('fonts/', source))) cpSync(new URL('fonts/', source), join(fixture, 'fonts'), { recursive: true });
  for (const path of ['css', 'js', 'data', 'audioControls.js', 'desktop/stage.mjs', 'desktop/desktop.css', 'desktop/desktop-export.js', 'desktop/desktop-youtube.js']) {
    cpSync(new URL(path, source), join(fixture, path), { recursive: true });
  }
  const html = readFileSync(new URL('index.html', source), 'utf8');
  writeFileSync(join(fixture, 'index.html'), html.replace('</head>', '<link rel="stylesheet" href="css/new-shared.css"></head>'));
  writeFileSync(join(fixture, 'css/new-shared.css'), '.workbench { display: grid; }');
  const result = spawnSync(process.execPath, ['desktop/stage.mjs'], { cwd: fixture, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /css\/new-shared\.css/);
});
