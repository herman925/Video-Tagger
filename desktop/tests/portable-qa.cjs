// Opt-in integration run against a freshly extracted portable build on Windows.
// Requires installed Playwright (PLAYWRIGHT_MODULE) and a fresh default export directory.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { switchLocalMode } = require('./local-mode-qa.cjs');
const [exe, mp4, webm, corrupt, out] = process.argv.slice(2).map(p => path.resolve(p));
const nap = ms => new Promise(r => setTimeout(r, ms));
const exists = p => fs.stat(p).then(() => true, () => false);
const evidence = {};
const date = () => new Date().toLocaleDateString('sv-SE').replaceAll('-', '');
async function openFileMenu(page) {
  const menu = page.locator('#menu-file');
  if (await menu.getAttribute('aria-expanded') !== 'true') await menu.click();
}
async function chooseFile(page, command, file) {
  await openFileMenu(page);
  const choosing = page.waitForEvent('filechooser');
  await page.locator(command).click();
  await (await choosing).setFiles(file);
}
async function loopbackPort() {
  const s = net.createServer();
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise(r => s.close(r));
  return port;
}
async function open(profile) {
  const port = await loopbackPort();
  const cdp = `http://127.0.0.1:${port}`;
  const proc = spawn(exe, [], { env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: profile,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --disable-background-networking --proxy-server=http://127.0.0.1:1` } });
  const done = new Promise(resolve => proc.once('exit', resolve));
  const stop = async () => {
    if (proc.exitCode === null && proc.pid) spawnSync('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true });
    await Promise.race([done, nap(3000)]);
  };
  try {
    for (let i = 0; i < 75; i++) {
      if (proc.exitCode !== null) throw Error(`Application exited: ${proc.exitCode}`);
      try {
        const targets = await (await fetch(cdp + '/json/list', { signal: AbortSignal.timeout(500) })).json();
        if (targets.some(p => p.url.includes('tauri.localhost'))) {
          const browser = await chromium.connectOverCDP(cdp);
          const context = browser.contexts()[0];
          const page = context.pages().find(p => p.url().includes('tauri.localhost'));
          const session = await context.newCDPSession(page);
          const outside = [], errors = [], failures = [];
          page.on('request', r => { if (!/^(?:https?:\/\/(?:tauri|ipc)\.localhost\/|blob:|data:)/.test(r.url())) outside.push(r.url()); });
          page.on('pageerror', e => errors.push(String(e)));
          page.on('console', m => { if (m.type() === 'error') failures.push(m.text()); });
          await page.reload();
          return { page, session, context, proc, stop, outside, errors, failures };
        }
      } catch (e) { if (i === 74) throw e; }
      await nap(200);
    }
    throw Error('WebView2 local target was not available');
  } catch (error) { await stop(); throw error; }
}
async function metrics(pid) {
  const cmd = `$all=Get-CimInstance Win32_Process -Property ParentProcessId,ProcessId,Name; $set=@(${pid}); do { $n=@($all|Where-Object {$_.Name -eq 'msedgewebview2.exe' -and $_.ParentProcessId -in $set -and $_.ProcessId -notin $set}|ForEach-Object ProcessId); $set+=$n } while ($n.Count); $p=@(Get-Process -Id $set -ErrorAction SilentlyContinue); [pscustomobject]@{ms=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); count=$p.Count; cpu=($p|Measure-Object CPU -Sum).Sum; ws=($p|Measure-Object WorkingSet64 -Sum).Sum; priv=($p|Measure-Object PrivateMemorySize64 -Sum).Sum} | ConvertTo-Json -Compress`;
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', cmd], { windowsHide: true });
    let data = '', errors = '';
    child.stdout.on('data', d => data += d);
    child.stderr.on('data', d => errors += d);
    child.on('error', reject);
    child.on('exit', code => { try { if (code) throw Error(errors); resolve(JSON.parse(data)); } catch (e) { reject(e); } });
  });
}
(async () => {
  await fs.mkdir(out);
  const defaultFolder = path.join(process.env.USERPROFILE, 'Video Tagger', 'Exports');
  const defaultParent = path.dirname(defaultFolder);
  const parentExisted = await exists(defaultParent);
  const setting = path.join(process.env.APPDATA, 'com.videotagger.desktop', 'csv-folder.json');
  const settingParentExisted = await exists(path.dirname(setting));
  const profile = path.join(out, 'webview-profile');
  const downloads = path.join(out, 'json');
  await fs.mkdir(downloads);
  const VID = `WINDOWS-QA-${Date.now()}`;
  const basename = `${date()}_${VID}`;
  assert.ok(!await exists(defaultFolder), 'Do not use the owner’s existing default export directory');
  assert.ok(!await exists(setting), 'Do not use an existing Video Tagger folder preference');
  let current;
  try {
    current = await open(profile);
    const { page: p, session: c } = current;
    p.setDefaultTimeout(7500);
    const l = s => p.locator(s);
    const wait = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 8500 });
    const time = () => l('#video').evaluate(v => v.currentTime);
    evidence.runtime = await c.send('Browser.getVersion');
    assert.ok(await l('#desktop-youtube-url').isVisible());
    assert.equal(await l('#youtube-url').count(), 0);
    assert.equal(await p.evaluate(() => typeof window.YT), 'undefined');
    await l('#local-video-input').setInputFiles(corrupt);
    await wait(() => /could not be opened/.test(document.querySelector('#local-media-error').textContent));
    assert.equal(await l('#local-video-input').inputValue(), '');
    assert.ok(await l('#start-tag-btn').isDisabled());
    evidence.corruptRetry = 'inline error plus cleared picker';
    await l('#local-video-input').setInputFiles(mp4);
    await wait(() => document.querySelector('video').readyState >= 2 && document.body.classList.contains('player-active'));
    await wait(() => !document.querySelector('#choose-csv-folder').disabled);
    await openFileMenu(p);
    assert.equal(await l('#csv-status').innerText(), `Spreadsheet folder: ${defaultFolder}`);
    await p.keyboard.press('Escape');
    assert.ok(!await exists(defaultFolder));
    assert.equal(await l('#bench-mode').innerText(), 'Audio-only — picture hidden');
    assert.equal(await l('#video').evaluate(v => v.checkVisibility({ opacityProperty: true, visibilityProperty: true })), false);
    await l('#play-pause-btn').click();
    await wait(() => document.querySelector('video').currentTime > .5);
    await switchLocalMode(p, 'video');
    await switchLocalMode(p, 'audio');
    await l('#play-pause-btn').click();
    evidence.mp4 = await l('#video').evaluate(v => ({ duration: v.duration, decoded: [v.videoWidth, v.videoHeight] }));
    await switchLocalMode(p, 'video');
    for (const width of [1440, 390]) {
      await c.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      const result = await p.evaluate(() => {
        const picture = document.querySelector('#video-player').getBoundingClientRect();
        const editor = document.querySelector('.bench-capture').getBoundingClientRect();
        return { visible: [picture, editor].every(box => box.width > 0 && box.height > 0),
          stacked: editor.top >= picture.bottom - 1, sideBySide: editor.left >= picture.right - 1,
          width: document.documentElement.scrollWidth };
      });
      assert.ok(result.visible, JSON.stringify(result));
      assert.ok(result.width <= width && result.width >= width - 20, JSON.stringify(result));
      assert.equal(width === 390 ? result.stacked : result.sideBySide, true);
      await p.screenshot({ path: path.join(out, `${width}-split-bench.png`) });
      (evidence.layout ??= {})[width] = result;
    }
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1240, height: 860, deviceScaleFactor: 1, mobile: false });
    const seek = async t => {
      await l('#jump-time-input').fill(String(t));
      await l('#jump-time-btn').click();
      await wait(t => { const v = document.querySelector('video'); return !v.seeking && Math.abs(v.currentTime - t) < .035; }, t);
    };
    const slider = l('#video-progress');
    await slider.press('Home');
    await wait(() => !document.querySelector('video').seeking && document.querySelector('video').currentTime < .06);
    await slider.press('ArrowRight');
    await wait(() => document.querySelector('video').currentTime > 0);
    const byKey = await time();
    const box = await slider.boundingBox();
    await p.mouse.move(box.x + 6, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width * .48, box.y + box.height / 2, { steps: 9 });
    await p.mouse.up();
    await wait(() => !document.querySelector('video').seeking && document.querySelector('video').currentTime > 5);
    evidence.seeking = { byKey, byPointer: await time() };
    await l('#vid-input').fill(VID);
    await l('#tag-remarks-input').fill('試, "quoted"');
    await seek(1.25);
    await l('#jump-time-btn').blur();
    await p.keyboard.press('i');
    await switchLocalMode(p, 'audio');
    await switchLocalMode(p, 'video');
    assert.equal(await l('#tag-remarks-input').inputValue(), '試, "quoted"');
    assert.equal(await l('#vid-input').inputValue(), VID);
    assert.ok(await l('#end-tag-btn').isEnabled());
    await seek(3.5);
    await l('#jump-time-btn').blur();
    await p.keyboard.press('o');
    assert.equal(await l('#tag-list-body tr').count(), 0);
    await l('#add-interval-btn').press('Enter');
    assert.equal(await l('#tag-list-body tr').count(), 1);
    evidence.localModeSwitch = 'both directions while playing and paused, with a pending interval';
    assert.equal(await l('.timeline-interval').count(), 1);
    await l('#tag-list-body tr').getByRole('button', { name: /Seek to start/ }).press('Enter');
    await wait(() => !document.querySelector('video').seeking && Math.abs(document.querySelector('video').currentTime - 1.25) < .04);
    assert.ok(!await exists(defaultFolder), 'Folder created without an explicit Export click');
    evidence.tags = await p.evaluate(() => window._timelineTags);
    await seek(3);
    const cpu1 = await metrics(current.proc.pid);
    const before = await l('#video').evaluate(v => ({ clock: v.currentTime, frames: Object.fromEntries(["droppedVideoFrames", "totalVideoFrames"].map(key => [key, v.getVideoPlaybackQuality()[key]])) }));
    await l('#play-pause-btn').click();
    await nap(900);
    await openFileMenu(p);
    const exportStart = Date.now();
    await l('#export-btn').click();
    await wait(() => document.querySelector('#csv-status').textContent.startsWith('Saved CSV to '));
    const csvMs = Date.now() - exportStart;
    await nap(1800);
    const cpu2 = await metrics(current.proc.pid);
    const after = await l('#video').evaluate(v => ({ clock: v.currentTime, frames: Object.fromEntries(["droppedVideoFrames", "totalVideoFrames"].map(key => [key, v.getVideoPlaybackQuality()[key]])), paused: v.paused }));
    assert.ok(!after.paused && after.clock > before.clock + 2);
    await p.keyboard.press('Escape');
    await l('#play-pause-btn').click();
    const original = path.join(defaultFolder, `${basename}.csv`);
    await openFileMenu(p);
    assert.equal(await l('#csv-status').innerText(), `Saved CSV to ${original}`);
    const csv = await fs.readFile(original);
    assert.equal(csv.subarray(0, 3).toString('hex'), 'efbbbf');
    assert.match(csv.toString(), /試, "{4}quoted"{4}/);
    await l('#export-btn').click();
    const duplicate = path.join(defaultFolder, `${basename} (2).csv`);
    await wait(dest => document.querySelector('#csv-status').textContent === `Saved CSV to ${dest}`, duplicate);
    assert.deepEqual(await fs.readFile(duplicate), csv);
    assert.deepEqual(await fs.readFile(original), csv);
    await p.keyboard.press('Escape');
    evidence.export = { csvMs, bytes: csv.length, duplicate: true, savedPath: original };
    evidence.performance = { playedSeconds: after.clock - before.clock, dropped: after.frames.droppedVideoFrames - before.frames.droppedVideoFrames, total: after.frames.totalVideoFrames - before.frames.totalVideoFrames,
      cpuOneCorePercent: 100000 * (cpu2.cpu - cpu1.cpu) / (cpu2.ms - cpu1.ms), workingSetMiB: cpu2.ws / 1048576, privateMiB: cpu2.priv / 1048576, processes: cpu2.count };
    const delays = [];
    for (const target of [13.281, 4.456, 19.5, 7.384, 23.892, 2.737]) {
      delays.push(await p.evaluate(t => new Promise((resolve, reject) => {
        const video = document.querySelector('video');
        const start = performance.now();
        const timer = setTimeout(() => reject(Error('No matching seek frame')), 4000);
        const frame = (_, meta) => {
          if (Math.abs(meta.mediaTime - t) < .052) { clearTimeout(timer); resolve({ target: t, actual: meta.mediaTime, ms: performance.now() - start }); }
          else video.requestVideoFrameCallback(frame);
        };
        video.requestVideoFrameCallback(frame);
        document.querySelector('#jump-time-input').value = t;
        document.querySelector('#jump-time-btn').click();
      }), target));
    }
    evidence.seekFrame = delays;
    async function chooseNativePath(button, destination, sessionSave = false) {
      const helper = path.join(__dirname, 'pick-csv-folder.ps1');
      const picker = spawn('powershell.exe', ['-NoProfile', '-File', helper, '-AppPid', String(current.proc.pid),
        ...(sessionSave ? ['-SessionSave'] : []), ...(destination ? ['-Folder', destination] : ['-Cancel'])], { windowsHide: true });
      let logs = '';
      picker.stdout.on('data', data => { logs += data; });
      picker.stderr.on('data', data => { logs += data; });
      await Promise.all([
        new Promise((resolve, reject) => {
          picker.on('error', reject);
          picker.on('close', code => code === 0 ? resolve() : reject(Error(logs)));
        }),
        button.evaluate(btn => btn.click()),
      ]);
      await wait(id => !document.getElementById(id).disabled, await button.getAttribute('id'));
    }
    const save = l('#save-btn');
    await chooseNativePath(save, null, true);
    assert.match(await l('#session-save-status').innerText(), /No file selected or saved/);
    assert.equal(await p.evaluate(() => hasUnsavedChanges), true);
    assert.deepEqual(await fs.readdir(downloads), []);
    const json = path.join(downloads, 'first session.json');
    await chooseNativePath(save, json, true);
    assert.ok((await l('#session-save-status').innerText()).includes(json));
    assert.equal(await p.evaluate(() => hasUnsavedChanges), false);
    const content = await fs.readFile(json);
    const session = JSON.parse(content);
    assert.deepEqual(Object.keys(session), ['videoSource', 'vid', 'tags']);
    assert.equal(session.vid, VID);
    assert.equal(session.tags.length, 1);
    await chooseFile(p, '[data-open-source="local"]', webm);
    await wait(() => document.querySelector('video').readyState >= 2 && window.currentVideoSource.endsWith('.webm'));
    assert.equal(await l('#tag-list-body tr').count(), 0);
    await l('#play-pause-btn').click();
    await wait(() => document.querySelector('video').currentTime > .5);
    await l('#play-pause-btn').click();
    evidence.webm = await l('#video').evaluate(v => ({ duration: v.duration, decoded: [v.videoWidth, v.videoHeight] }));
    const webmSource = await l('#video').evaluate(video => video.currentSrc);
    await chooseFile(p, '#menu-open-session', json);
    await l('#source-match').filter({ hasText: path.basename(mp4) }).waitFor();
    assert.equal(await l('#tag-list-body tr').count(), 0);
    assert.equal(await l('#video').evaluate(video => video.currentSrc), webmSource);
    await l('#local-video-input').setInputFiles(mp4);
    await wait(() => window._timelineTags.length === 1);
    assert.equal(await p.evaluate(() => window.currentVideoSource), path.basename(mp4));
    assert.notEqual(await l('#video').evaluate(video => video.currentSrc), webmSource);
    assert.equal(await l('#vid-input').inputValue(), VID);
    assert.equal(await l('.timeline-interval').count(), 1);
    const second = path.join(downloads, 'reopened session.json');
    await chooseNativePath(save, second, true);
    assert.ok((await l('#session-save-status').innerText()).includes(second));
    assert.deepEqual(await fs.readFile(second), content);
    evidence.json = { bytes: content.length, byteIdentical: true, canceled: true };
    assert.equal(await p.evaluate(() => !performance.getEntriesByType('resource').some(r => /^https?:/.test(r.name) && !r.name.includes('.localhost/'))), true);
    assert.deepEqual(current.outside, []);
    assert.deepEqual(current.errors, []);
    evidence.externalRequests = current.outside;
    evidence.runtimeErrors = current.errors;
    evidence.consoleErrors = current.failures;

    const custom = path.join(out, 'custom CSV 資料');
    await fs.mkdir(custom);
    await openFileMenu(p);
    const picker = (folder) => chooseNativePath(l('#choose-csv-folder'), folder);
    await picker(null);
    assert.equal(await l('#csv-status').innerText(), `Spreadsheet folder: ${defaultFolder}`);
    evidence.pickerCancel = true;
    if (process.env.QA_SEED_CUSTOM_FOLDER === "1") {
      await current.stop();
      await fs.mkdir(path.dirname(setting), { recursive: true });
      await fs.writeFile(setting, JSON.stringify(custom), { flag: "wx" });
      evidence.pickerConfirm = "Not tested; preference seeded for the separate restart/write/reset checks";
    } else {
      await picker(custom);
      assert.equal(await l('#csv-status').innerText(), `Spreadsheet folder: ${custom}`);
      evidence.pickerConfirm = true;
      await current.stop();
    }
    current = await open(profile);
    const p2 = current.page;
    await p2.locator('#local-video-input').setInputFiles(mp4);
    await p2.waitForFunction(() => document.body.classList.contains('player-active'));
    await p2.waitForFunction(folder => document.querySelector('#csv-status').textContent === `Spreadsheet folder: ${folder}`, custom);
    evidence.customPersistence = true;
    p2.on('dialog', d => { void d.accept().catch(() => {}); });
    await chooseFile(p2, '#menu-open-session', json);
    await p2.waitForFunction(() => window._timelineTags.length === 1);
    const customFile = path.join(custom, `${basename}.csv`);
    await openFileMenu(p2);
    await p2.locator("#export-btn").click();
    await p2.waitForFunction(dest => document.querySelector("#csv-status").textContent === `Saved CSV to ${dest}`, customFile);
    assert.deepEqual(await fs.readFile(customFile), csv);
    evidence.customCsv = { bytes: csv.length, byteIdentical: true };
    const workbookPath = path.join(custom, `${basename}.xlsx`);
    await p2.locator('#export-xlsx-btn').click();
    await p2.waitForFunction(dest => document.querySelector('#csv-status').textContent === `Saved Excel workbook to ${dest}`, workbookPath);
    const workbook = await fs.readFile(workbookPath);
    assert.equal(workbook.readUInt32LE(0), 0x04034b50);
    assert.equal(workbook.readUInt32LE(workbook.length - 22), 0x06054b50);
    assert.ok(workbook.includes(Buffer.from('xl/worksheets/sheet1.xml')));
    assert.deepEqual(await fs.readFile(customFile), csv);
    evidence.customXlsx = { bytes: workbook.length, savedPath: workbookPath };
    const moved = path.join(out, 'preserved-custom-exports');
    await fs.rename(custom, moved);
    await p2.locator('#export-btn').click();
    await p2.waitForFunction(() => document.querySelector('#csv-status').textContent.startsWith('Could not confirm the CSV save'));
    assert.ok(!await exists(custom));
    assert.deepEqual(await fs.readFile(path.join(moved, `${basename}.csv`)), csv);
    assert.equal((await fs.readdir(defaultFolder)).length, 2);
    evidence.unavailableCustom = { actionable: true, notRecreated: true, noDefaultFallback: true };
    await p2.locator('#reset-csv-folder').click();
    await p2.waitForFunction(folder => document.querySelector('#csv-status').textContent === `Spreadsheet folder: ${folder}`, defaultFolder);
    evidence.reset = true;
  } catch (e) {
    evidence.error = e.stack;
    if (current) {
      evidence.consoleErrors = current.failures;
      evidence.runtimeErrors = current.errors;
      evidence.page = await current.page.locator('body').innerText({ timeout: 1500 }).catch(() => 'unavailable');
    }
    throw e;
  } finally {
    await current?.stop();
    for (const suffix of ['', ' (2)']) {
      const name = `${basename}${suffix}.csv`;
      const file = path.join(defaultFolder, name);
      if (await exists(file)) await fs.rename(file, path.join(out, name));
    }
    // The default folder was confirmed absent on entry. Never recursively remove anything.
    if (await exists(defaultFolder)) await fs.rmdir(defaultFolder).catch(() => {});
    if (!parentExisted) await fs.rmdir(defaultParent).catch(() => {});
    if (await exists(setting)) {
      const recorded = JSON.parse(await fs.readFile(setting, "utf8"));
      if (recorded === path.join(out, "custom CSV 資料")) await fs.unlink(setting);
    }
    if (!settingParentExisted) await fs.rmdir(path.dirname(setting)).catch(() => {});
    await fs.writeFile(path.join(out, 'evidence.json'), JSON.stringify(evidence, null, 2));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
