const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { withWorkbench } = require('./private-workbench.cjs');

async function exercise(page, url, staged) {
  page.setDefaultTimeout(4000);
  const button = (root, name) => root.getByRole('button', {name, exact: true});
  const picker = page.locator('#add-tag-modal'), manage = page.locator('#manage-tags-modal');
  const rows = manage.locator('#library-list > li');
  const browse = page.locator('#open-add-tag-modal-btn');
  async function openMedia() {
    await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
    await page.waitForFunction(() => document.querySelector('video').duration > 0);
  }
  await page.goto(url);
  await openMedia();
  await page.locator('#tag-remarks-input').fill('草稿');
  await page.locator('video').evaluate(video => { video.currentTime = 0.5; });
  await browse.click();
  const search = picker.getByRole('searchbox');
  assert.ok(await search.isVisible(), 'compact picker has search');
  assert.equal(await picker.locator('[data-tag-value]').count(), 0);
  assert.ok(await button(picker, 'Load starter tags').isVisible(), 'Empty picker offers starter tags directly');
  await button(picker, 'Manage tags').click();
  await button(manage, 'Done').click();
  await button(picker, 'Load starter tags').click();
  await button(manage, 'General').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await rows.count(), 0);
  assert.ok(await button(manage, 'Load starter tags').isVisible());
  assert.ok(!await button(manage, 'Import tag pack').isVisible());
  await button(manage, 'Load starter tags').click();
  await button(manage, 'General').click();
  await rows.nth(5).waitFor();
  assert.deepEqual((await rows.locator('.library-name').allTextContents()).sort(),
    ['Question','Response','Transition','Follow-up','Clarification','Encouragement'].sort());
  assert.ok(!await button(manage, 'Rename').isVisible());
  const row = label => rows.filter({has:page.getByText(label, {exact:true})});
  const more = label => button(row(label), 'More actions for ' + label);
  const questionMenu = more('Question');
  assert.equal(await questionMenu.innerText(), '⋯', 'Each row shows only an ellipsis');
  const target = await questionMenu.boundingBox();
  assert.ok(target.width >= 53 && target.height >= 28, 'Keep the original row menu hit area');
  assert.equal(await questionMenu.evaluate(el => getComputedStyle(el).boxShadow), 'none');
  assert.equal(await questionMenu.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  const background = locator => locator.evaluate(el => getComputedStyle(el).backgroundColor);
  assert.equal(await background(button(manage, 'Add tag')), await background(picker.locator('#add-tag-modal-save-btn')));
  assert.equal(await background(button(manage, 'Done')), await background(button(manage, 'More')));
  for (const [width, height] of [[1280,880],[440,700]]) {
    await page.setViewportSize({width,height});
    const bounds = await manage.locator('.modal-dialog').boundingBox();
    const content = await manage.locator('.modal-content').boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height);
    assert.ok(content.width <= bounds.width, 'Dialog content must not clip on its right edge');
    if (staged && process.env.VT_LIBRARY_SCREENSHOTS) {
      const theme = await page.locator('html').getAttribute('data-theme');
      const suffix = theme === 'dark' ? '-dark' : '';
      await page.screenshot({path:path.join(process.env.VT_LIBRARY_SCREENSHOTS, 'manage-tags-' + width + suffix + '.png')});
    }
  }
  await questionMenu.press('Enter');
  assert.ok(await button(manage, 'Rename').evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  assert.ok(await questionMenu.evaluate(el => el === document.activeElement));
  assert.equal(await questionMenu.getAttribute('aria-expanded'), 'false');
  await questionMenu.press('Space');
  await more('Response').click();
  assert.equal(await button(manage, 'Rename').count(), 1);
  await button(manage, 'Rename').click();
  await manage.getByRole('textbox').fill('Reply');
  await button(manage, 'Save').click();
  await row('Reply').waitFor();
  await more('Reply').click();
  await button(manage, 'Archive').click();
  await row('Reply').waitFor({state:'detached'});
  await button(manage, 'More').click();
  await button(manage, 'Archived tags').click();
  await button(manage, 'Restore').click();
  await button(manage, 'Back').click();
  await row('Reply').waitFor();
  await button(manage, 'More').click();
  await button(manage, 'Load starter tags').click();
  assert.ok(await button(manage, 'General').isDisabled());
  await button(manage, 'Legacy codes').click();
  await row('OEP').waitFor();
  const codes = (await fs.readFile(path.join(__dirname, '../../data/preset_tags.txt'),'utf8')).trim().split(/\r?\n/);
  for (const code of codes) assert.ok(await row(code).count(), code);
  const before = await rows.count();
  async function upload(file) {
    await button(manage, 'More').click();
    const choosing = page.waitForEvent('filechooser');
    await button(manage, 'Import tag pack').click();
    await (await choosing).setFiles(file);
  }
  await upload({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"version":1,"tags":["Should never appear","9999"]}')});
  await manage.getByRole('status').filter({hasText:/reserved/i}).waitFor();
  assert.equal(await rows.count(), before);
  const pack = path.join(__dirname, 'fixtures/team-tags.json');
  await upload(pack);
  await row('Team observation').waitFor();
  await upload(pack);
  await manage.getByRole('status').filter({hasText:/imported/i}).waitFor();
  assert.equal(await rows.count(), before + 2);
  await button(manage, 'Add tag').click();
  await manage.getByRole('textbox').fill(' ＱＵＥＳＴＩＯＮ ');
  await button(manage, 'Save').click();
  await manage.getByRole('status').filter({hasText:/already exists/}).waitFor();
  await manage.getByRole('textbox').fill('One observation');
  await button(manage, 'Save').click();
  await row('One observation').waitFor();
  for (const [locale, title, done, rowName] of [
    ['zh-Hant','管理標籤','完成','「Reply」的更多操作'],
    ['zh-Hans','管理标签','完成','“Reply”的更多操作'],
    ['en','Manage tags','Done','More actions for Reply'],
  ]) {
    await page.evaluate(value => VideoTagger.core.i18n.setLocale(value), locale);
    assert.ok(await page.getByRole('dialog',{name:title,exact:true}).isVisible());
    assert.ok(await button(manage, done).isVisible());
    assert.equal(await button(row('Reply'), rowName).innerText(), '⋯');
  }
  await button(manage, 'Done').click();
  assert.ok(await button(picker, 'Manage tags').evaluate(el => el === document.activeElement));
  await search.fill('New label');
  await search.dispatchEvent('keydown', {key:'Enter', isComposing:true});
  assert.equal(await page.locator('#draft-selected-tags').textContent(), '');
  await button(picker, 'Create “New label”').click();
  await page.waitForFunction(() => document.querySelector('#draft-selected-tags').textContent === 'New label');
  await button(picker, 'Done').click();
  assert.equal(await page.locator('#tag-remarks-input').inputValue(), '草稿');
  assert.equal(await page.locator('video').evaluate(v => v.currentTime), 0.5);
  await page.reload();
  await openMedia();
  await browse.click();
  await search.fill('ＮＥＷ LABEL');
  await button(picker, 'New label').waitFor();
  assert.equal(await button(picker, 'Create “ＮＥＷ LABEL”').count(), 0);
  await button(picker, 'Manage tags').click();
  // Inject a failed commit at the real storage write boundary.
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('Synthetic quota failure', 'QuotaExceededError'); };
  });
  await button(manage, 'Add tag').click();
  await manage.getByRole('textbox').fill('Must not be saved');
  await button(manage, 'Save').click();
  await manage.getByRole('status').filter({hasText:/Synthetic quota failure/}).waitFor();
  assert.equal(await row('Must not be saved').count(), 0);
}

(async () => {
  for (const [staged, colorScheme] of [[false,'light'], [true,'light'], [true,'dark']]) {
    await withWorkbench(staged, async (page, url) => {
      await page.emulateMedia({colorScheme});
      await exercise(page, url, staged);
    });
  }
  for (const channel of ['chrome', 'msedge']) {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'vt-library-'));
    try {
      for (const first of [true, false]) await withWorkbench(true, async (page, url) => {
        await page.goto(url);
        await page.locator('#local-video-input').setInputFiles(path.join(__dirname,'fixtures/local-mode.webm'));
        if (!first) {
          await page.locator('#draft-tag-options').getByRole('button', {name:'Across restarts', exact:true, pressed:false}).waitFor();
        }
        await page.locator('#open-add-tag-modal-btn').click();
        const picker = page.locator('#add-tag-modal');
        await picker.getByRole('searchbox').fill('Across restarts');
        if (first) await picker.getByRole('button',{name:'Create “Across restarts”'}).click();
        const saved = picker.getByRole('button',{name:'Across restarts',exact:true});
        await saved.waitFor();
        assert.equal(await saved.getAttribute('aria-pressed'), String(first));
      }, {channel, profile});
    } finally { await fs.rm(profile, {recursive:true, force:true, maxRetries:3, retryDelay:100}); }
    console.log('PASS fresh headless ' + channel + ' restart');
  }
  console.log('PASS web and staged reusable library, atomic imports and writes, locales, focus and playback');
})().catch(error => { console.error(error); process.exitCode = 1; });
