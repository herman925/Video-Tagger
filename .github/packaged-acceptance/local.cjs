const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { check, report, run, until, work } = require('./runtime.cjs');
const mp4 = path.join(work, 'fixture.mp4');
const hasSharedClip = fs.existsSync('desktop/tests/fixtures/known-good.mp4');
const vid = 'GUEST-QA';
const remark = '測試記錄';
const customLabel = '觀察標籤';
const add = p => p.getByRole('button', { name: /^Add interval$/i });
const rows = p => p.locator('#tag-list-body tr');
const ready = p => p.waitForFunction(() => document.querySelector('video').readyState >= 2);

async function seek(p, time) {
  await p.locator('#jump-time-input').fill(String(time));
  await p.locator('#jump-time-btn').click();
  await p.waitForFunction(t => {
    const v = document.querySelector('video');
    return !v.seeking && Math.abs(v.currentTime - t) < 0.05;
  }, time);
}

async function nativeOpen({ native }) {
  // The uninstrumented package can still prove its real Open path when the
  // guest has an accessible desktop but the WebView debug connection fails.
  const [open, choose] = await Promise.allSettled([native('open-local'), native('file', mp4)]);
  if (open.status !== 'fulfilled' || choose.status !== 'fulfilled') {
    const reason = (choose.reason?.stdout || '').match(/ownedDialog=(True|False) pathField=(True|False) stage=(findDialog|findControls|setPath|confirm)/)?.[0] || 'no selection evidence';
    const tree = await native('window').catch(() => 'window unavailable');
    report('Native file picker attempt', 'Observed', `activated=${open.status === 'fulfilled'} selected=${choose.status === 'fulfilled'} ${reason}. ${tree}`);
    throw new Error('Native picker did not complete');
  }
  report('Native Open file chooser', 'Executed', 'Selected synthetic MP4 through the app-owned dialog');
  const state = await until(async () => {
    const result = await native('read-media');
    return result.includes('source=True') && result.includes('markingEnabled=True') && result;
  });
  return 'Windows accessibility tree confirmed ' + state;
}

async function picker(app, button, target, save = false) {
  const helper = path.resolve('desktop/tests/pick-csv-folder.ps1');
  const args = ['-NoProfile', '-File', helper, '-AppPid', String(app.pid)];
  if (save) args.push('-SessionSave');
  args.push(...(target ? ['-Folder', target] : ['-Cancel']));
  await Promise.all([run('powershell.exe', args, { timeout: 13000, windowsHide: true }), app.page.locator(button).click()]);
  await until(() => app.page.locator(button).isEnabled());
}

async function local(app) {
  const { page: p, native, clickAt } = app;
  const video = p.locator('video');
  const input = p.locator('#local-video-input');
  // File-input automation here is independent of the preceding native dialog run.
  await check('#5 invalid media and picker reset', async () => {
    await input.setInputFiles(path.join(work, 'bad.mp4'));
    await until(async () => (await p.locator('#local-media-error').innerText()).trim());
    assert.equal(await input.inputValue(), '');
  });
  await input.setInputFiles(mp4);
  await ready(p);
  if (hasSharedClip) {
    assert.match(await p.locator('#bench-mode').innerText(), /audio.only.*picture hidden/i);
    assert.equal((await p.locator('#local-media-error').innerText()).trim(), '');
  }
  await check('#11 source-derived editable ID and interval languages', async () => {
    const id = await p.locator('#vid-input').inputValue();
    const label = await p.locator('label[for="vid-input"]').innerText();
    const selected = await p.locator('.session-language-pill[aria-pressed=true]').count();
    if (!id && /\bVID\b/.test(label)) {
      report('#11 delivery', 'Unavailable', 'Baseline fields present'); return;
    }
    assert.match(id, /fixture/i); assert.doesNotMatch(id, /[\\/]/);
    assert.match(label, /recording id/i); assert.equal(selected, 0);
  });
  await p.locator('#vid-input').fill(vid);
  await check('#5 MP4 clock, audio decode and seeking', async () => {
    await p.locator('#play-pause-btn').click();
    await p.waitForFunction(() => document.querySelector('video').currentTime > 0.7);
    const m = await video.evaluate(async v => {
      const stream = v.captureStream();
      const context = new AudioContext();
      try {
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        await Promise.race([context.resume(), new Promise(r => setTimeout(r, 1000))]);
        const samples = new Float32Array(analyser.fftSize);
        let peak = 0;
        for (let i = 0; i < 12 && peak < 0.01; i++) {
          await new Promise(r => setTimeout(r, 50));
          analyser.getFloatTimeDomainData(samples);
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        }
        return { width: v.videoWidth, audio: v.webkitAudioDecodedByteCount || 0, muted: v.muted, volume: v.volume, peak };
      } finally { for (const track of stream.getTracks()) track.stop(); await context.close(); }
    });
    await p.locator('#play-pause-btn').click();
    assert.equal(m.width, hasSharedClip ? 320 : 160);
    assert.ok(!m.muted && m.volume > 0);
    report('Audio decoder', 'Observed', `decoded bytes=${m.audio} signal peak=${m.peak.toFixed(3)}`);
    assert.ok(m.peak > 0.01);
    await seek(p, 3);
    return 'H.264/AAC fixture opened, unmuted clock advanced and transport sought to 3 s';
  });
  const savedModeCheck = fs.existsSync('desktop/tests/local-mode-qa.cjs');
  let prompts = 0;
  const handle = async d => {
    if (d.type() === 'prompt') { prompts++; await d.accept('ks2.0'); } else await d.accept();
  };
  p.on('dialog', handle);
  await check('#5 and #15 MP4 picture and mode', async () => {
    assert.ok(!await video.isVisible());
    await p.locator('#audio-mode-toggle').click();
    await until(() => video.isVisible());
    if (hasSharedClip) assert.match(await p.locator('#bench-mode').innerText(), /video mode/i);
    await p.locator('#play-pause-btn').click();
    const colors = await video.evaluate(v => {
      const c = document.createElement('canvas'); c.width = 32; c.height = 18;
      const ctx = c.getContext('2d'); ctx.drawImage(v, 0, 0, 32, 18);
      return new Set(new Uint32Array(ctx.getImageData(0, 0, 32, 18).data.buffer)).size;
    });
    assert.ok(colors > 1);
    const before = await video.evaluate(v => v.getVideoPlaybackQuality().totalVideoFrames);
    await p.waitForFunction(n => document.querySelector('video').getVideoPlaybackQuality().totalVideoFrames > n, before);
    await p.locator('#play-pause-btn').click();
    if (savedModeCheck) assert.equal(prompts, 0);
    return `Visible decoded frames advanced. Mode prompts=${prompts}`;
  });

  await check('#6 guest OS keys on local picture, marker and text', async () => {
    await seek(p, 0.25);
    await p.locator('#play-pause-btn').click();
    await clickAt('#bench-capture-title');
    const focusType = await native('focus').catch(() => '');
    report('Local workbench focus', 'Observed', /^ControlType\.[A-Za-z]+$/.test(focusType) ? focusType : 'UI Automation control unavailable');
    await native('key', 'i');
    await until(() => p.locator('#end-tag-btn').isEnabled());
    const start = await video.evaluate(v => v.currentTime);
    await p.waitForFunction(t => document.querySelector('video').currentTime > t + 0.25, start);
    await native('key', 'o');
    if (await add(p).count()) await add(p).click();
    assert.equal(await rows(p).count(), 1);
    if (!await video.evaluate(v => v.paused)) await p.locator('#play-pause-btn').click();
    await clickAt('#tag-remarks-input');
    for (const key of ['i', 'o', ' ']) await native('key', key);
    assert.equal(await p.locator('#tag-remarks-input').inputValue(), 'io ');
    assert.ok(await p.locator('#end-tag-btn').isDisabled());
    await p.locator('#tag-remarks-input').fill(remark);
    await seek(p, 2);
    await clickAt('#video');
    await native('key', 'i');
    await until(() => p.locator('#end-tag-btn').isEnabled());
    assert.equal(await rows(p).count(), 1);
    await seek(p, 4.5);
    await clickAt('#video');
    await native('key', 'o');
    if (await add(p).count()) {
      assert.equal(await rows(p).count(), 1);
      await add(p).click();
    }
    assert.equal(await rows(p).count(), 2);
    // A pointer mark returns focus to the workbench for Space playback.
    // A keyboard-focused marker still has its normal Space activation.
    await clickAt('#start-tag-btn');
    await native('key', ' ');
    await p.waitForFunction(() => !document.querySelector('video').paused);
    assert.ok(await p.locator('#end-tag-btn').isEnabled());
    assert.equal(await rows(p).count(), 2);
    await native('key', ' ');
    await p.waitForFunction(() => document.querySelector('video').paused);
    await p.locator('#end-tag-btn').focus();
    await native('key', ' ');
    if (await add(p).count()) await add(p).click();
    assert.equal(await rows(p).count(), 3);
    assert.ok(await video.evaluate(v => v.paused));
  });
}

async function interval(app) {
  const p = app.page;
  await openForEditing(p);
  await p.locator('#vid-input').fill(vid);
  await p.locator('#open-add-tag-modal-btn').click();
  const modal = p.locator('#add-tag-modal');
  await modal.waitFor();
  const custom = modal.getByRole('textbox', {name: /custom|new|label|tag/i});
  let customApplied = false;
  if (await custom.count() === 1) {
    await custom.fill(customLabel);
    const create = modal.getByRole('button', {name: /^(?:add|create)(?: (?:custom|new))?(?: (?:tag|label))?$/i});
    if (await create.count() === 1) await create.click();
    else await custom.press('Enter');
    const pill = modal.getByRole('button', {name: customLabel, exact: true});
    await pill.waitFor();
    const selected = await pill.evaluate(el => el.getAttribute('aria-pressed') === 'true' || el.classList.contains('active'));
    if (!selected) await pill.click();
    customApplied = true;
  }
  await p.locator('#add-tag-modal-save-btn').click();
  const reviewsDrafts = await add(p).count() > 0;
  await p.locator('#tag-remarks-input').fill(reviewsDrafts ? 'Draft note' : remark);
  await seek(p, 2);
  await p.locator('#start-tag-btn').click();
  await seek(p, 5);
  await p.locator('#end-tag-btn').click();
  if (reviewsDrafts) {
    assert.equal(await rows(p).count(), 0);
    await p.locator('#tag-remarks-input').fill(remark);
    await add(p).dblclick();
    assert.equal(await rows(p).count(), 1);
    const committed = await rows(p).innerText();
    await p.locator('#start-tag-btn').click();
    await p.locator('#end-tag-btn').click();
    await p.locator('#tag-remarks-input').fill('Canceled note');
    await p.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await rows(p).innerText(), committed);
    assert.equal(await p.locator('#vid-input').inputValue(), vid);
    report('#9 endpoint and commit', 'Executed', 'Reviewed remarks, added once, and canceled a second draft while keeping the first interval');
  } else report('#9 endpoint and commit', 'Unavailable', 'Legacy Mark End commits immediately');
  assert.equal(await rows(p).count(), 1);
  assert.match(await rows(p).innerText(), /測試記錄/);
  if (customApplied) assert.ok((await rows(p).innerText()).includes(customLabel));
  report('#12 Chinese custom tag', customApplied ? 'Executed' : 'Unavailable',
    customApplied ? 'Custom label appears on the committed row' : 'No identified custom tag field on this checkout');
}

async function openForEditing(p) {
  const recording = p.locator('#local-video-input');
  await recording.setInputFiles(mp4);
  try { await ready(p); }
  catch (e) {
    const alternate = path.resolve('desktop/tests/fixtures/local-mode.webm');
    if (!fs.existsSync(alternate)) throw e;
    await recording.setInputFiles(alternate);
    await ready(p);
    report('Editing media fallback', 'Observed', 'MP4 decoder unavailable; independent editing checks use the shipped WebM fixture');
  }
}

async function languages(p) {
  const select = p.locator('select').filter({ has: p.locator('option', {hasText: /繁體|Traditional Chinese/i}) });
  if (!await select.count()) { report('#10 interface languages', 'Unavailable', 'No identified interface language selector on this checkout'); return; }
  const labels = await select.locator('option').evaluateAll(opts => opts.map(o => ({text:o.textContent, value:o.value})));
  const first = await select.inputValue();
  const keys = () => p.locator('#start-tag-btn, #end-tag-btn').evaluateAll(btns => btns.map(b => b.getAttribute('aria-keyshortcuts')));
  const before = await keys();
  for (const script of [/繁體|Traditional/i, /简体|Simplified/i]) {
    const option = labels.find(o => script.test(o.text));
    assert.ok(option);
    await select.selectOption(option.value);
    await until(async () => /[\u3400-\u9fff]/u.test(await p.locator('#start-tag-btn').innerText()));
    assert.deepEqual(await keys(), before);
    assert.equal(await p.locator('#vid-input').inputValue(), vid);
    assert.ok((await rows(p).innerText()).includes(remark));
  }
  await select.selectOption(first);
  await until(async () => /mark start/i.test(await p.locator('#start-tag-btn').innerText()));
  report('#10 interface languages', 'Executed', 'Switched both Chinese scripts and restored English with unchanged marker keys, ID and remarks');
}

async function exportsAndLayout(app) {
  const { page: p, native } = app;
  await interval(app);
  await check('Interface language switch', () => languages(p));
  p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'ks2.0' : undefined).catch(() => {}));
  await p.locator('#audio-mode-toggle').click();
  await until(() => p.locator('#video').isVisible());
  await check('#14 remarks editor', async () => {
    await native('resize', 370, 700);
    await p.locator('.bench-remarks').first().click();
    const field = await p.locator('#remarks-modal-text').evaluate(el => {
      const outer = el.parentElement.getBoundingClientRect(), inner = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return { left: inner.left - outer.left, right: outer.right - inner.right, focused: document.activeElement === el,
        ring: style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset) };
    });
    await p.locator('#remarks-cancel-btn').click();
    report('Remarks field padding', 'Observed', `Left/right inset ${field.left}/${field.right} CSS px, ring ${field.ring} CSS px`);
    assert.ok(field.focused && field.ring >= 2 && Math.min(field.left, field.right) > field.ring && Math.abs(field.left - field.right) <= 1);
  });
  for (const [width, height] of [[1240, 880], [760, 880], [440, 700], [370, 460]]) {
    await check(`#5 and #8 workspace at ${width} px guest window`, async () => {
      await native('resize', width, height);
      await p.locator('#tag-remarks-input').click();
      const m = await p.evaluate(() => {
        const visible = el => el && el.getBoundingClientRect().top >= 0 &&
          el.getBoundingClientRect().bottom <= innerHeight && el.getBoundingClientRect().height > 0;
        const mode = document.querySelector('#playback-mode-indicator') || document.querySelector('#bench-mode');
        return { viewport: innerWidth, player: !!visible(document.querySelector('#video')),
          start: !!visible(document.querySelector('#start-tag-btn')), end: !!visible(document.querySelector('#end-tag-btn')),
          notes: !!visible(document.querySelector('#tag-remarks-input')), mode: !!visible(mode),
          modeText: /audio|video/i.test(mode?.textContent || ''),
          overflow: document.documentElement.scrollWidth > innerWidth };
      });
      report(`Guest layout at ${width}`, 'Observed',
        `viewport=${m.viewport} picture=${m.player} start=${m.start} end=${m.end} notes=${m.notes} mode=${m.mode} modeText=${m.modeText} overflow=${m.overflow}`);
      assert.ok(!m.overflow);
      if (await p.locator('.bench-playback-details').count()) assert.ok(m.player && m.start && m.end && m.notes);
    });
  }
  await native('resize', 1100, 780);
  const folder = path.join(work, 'spreadsheets');
  fs.mkdirSync(folder);
  const spreadsheet = p.getByRole('group', {name: 'Spreadsheet export'});
  const spreadsheetStatus = spreadsheet.getByRole('status');
  await check('Native CSV folder and exported bytes', async () => {
    const initial = await spreadsheetStatus.innerText();
    assert.match(initial, /^Spreadsheet folder: .+/);
    await picker(app, '#choose-csv-folder', null);
    assert.equal(await spreadsheetStatus.innerText(), initial);
    await picker(app, '#choose-csv-folder', folder);
    assert.equal(await spreadsheetStatus.innerText(), `Spreadsheet folder: ${folder}`);
    await p.locator('#export-btn').click();
    const file = await until(() => fs.readdirSync(folder).find(n => n.endsWith('.csv')));
    await until(async () => (await spreadsheetStatus.innerText()) === `Saved CSV to ${path.join(folder, file)}`);
    const data = fs.readFileSync(path.join(folder, file));
    assert.equal(data.subarray(0, 3).toString('hex'), 'efbbbf');
    assert.ok(data.toString().includes(remark) && data.toString().includes(vid));
    return 'Canceled, then selected the native destination and read the CSV';
  });
  const xlsx = p.getByRole('button', { name: /Excel|XLSX/i });
  if (await xlsx.count()) await check('#13 spreadsheet export', async () => {
    await xlsx.first().click();
    const file = await until(() => fs.readdirSync(folder).find(n => n.endsWith('.xlsx')));
    await until(async () => (await spreadsheetStatus.innerText()) === `Saved Excel workbook to ${path.join(folder, file)}`);
    const checked = await run('powershell.exe', ['-NoProfile', '-File', path.join(__dirname, 'workbook.ps1'), path.join(folder, file)], {timeout: 25000, windowsHide: true});
    return checked.stdout.trim();
  });
  else report('#13 spreadsheet export', 'Unavailable', 'Workbook control absent on this checkout');
}

async function session(app) {
  const p = app.page;
  await interval(app);
  const file = path.join(work, 'session.json');
  const status = p.locator('#session-save-status');
  if (await status.count()) {
    await picker(app, '#save-btn', null, true);
    assert.match(await status.innerText(), /no file|cancel/i);
    assert.ok(!fs.existsSync(file));
    await picker(app, '#save-btn', file, true);
    await until(async () => (await status.innerText()).includes(file));
    report('#7 native Save As', 'Executed', 'Cancel and selected destination confirmed');
  } else {
    report('#7 native Save As', 'Unavailable', 'Baseline uses a WebView2 download');
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: work });
    await p.locator('#save-btn').click();
    const name = await until(() => fs.readdirSync(work).find(n => n.endsWith('_' + vid + '.json')));
    fs.copyFileSync(path.join(work, name), file);
  }
  const data = JSON.parse(fs.readFileSync(file));
  assert.equal(data.vid, vid); assert.equal(data.tags.length, 1);
  const [tag] = data.tags;
  assert.deepEqual([tag.start, tag.end, tag.remarks], [2, 5, remark]);
  const rowText = await rows(p).innerText();
  if (rowText.includes(customLabel)) assert.ok([tag.label].flat().includes(customLabel));
  p.on('dialog', d => d.accept().catch(() => {}));
  await p.locator('[data-home-trigger]:visible').first().click();
  await openForEditing(p);
  assert.equal(await rows(p).count(), 0);
  await Promise.all([app.native('file', file), p.locator('#load-btn').click()]);
  await until(async () => (await rows(p).count()) === 1);
  assert.equal(await rows(p).innerText(), rowText);
  assert.equal(await p.locator('#vid-input').inputValue(), vid);
}

async function modeRetention(app, helper) {
  const p = app.page;
  // Older copies of the #15 scenario predate the #9 explicit commit.
  const explicitCommit = p.locator('button').filter({hasText: /^\s*Add interval\s*$/i});
  if (!await explicitCommit.count() || /add-interval|add interval/i.test(fs.readFileSync(helper, 'utf8'))) {
    return require(helper).checkLocalModes(p);
  }
  await interval(app);
  const committed = await rows(p).innerText();
  await seek(p, 1);
  await p.locator('#start-tag-btn').click();
  await p.locator('#tag-remarks-input').fill('Pending edit');
  const { switchLocalMode } = require(helper);
  for (const playing of [false, true]) {
    if (playing) await p.locator('#play-pause-btn').click();
    await switchLocalMode(p, 'video');
    await switchLocalMode(p, 'audio');
    assert.equal(await rows(p).innerText(), committed);
    assert.ok(await p.locator('#end-tag-btn').isEnabled());
    assert.equal(await p.locator('#tag-remarks-input').inputValue(), 'Pending edit');
    if (playing) await p.locator('#play-pause-btn').click();
  }
  await seek(p, 3);
  await p.locator('#end-tag-btn').click();
  assert.equal(await rows(p).count(), 1);
  await add(p).click();
  assert.equal(await rows(p).count(), 2);
  assert.ok((await rows(p).allInnerTexts()).some(t => t.includes('Pending edit')));
}
module.exports = { local, nativeOpen, exportsAndLayout, session, modeRetention };
