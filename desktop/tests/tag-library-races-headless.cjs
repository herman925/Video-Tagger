const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { withWorkbench } = require('./private-workbench.cjs');

async function withMedia(run) {
  return withWorkbench(false, async (page, url) => {
    page.setDefaultTimeout(4000);
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
    await page.waitForFunction(() => document.querySelector('video').duration > 0);
    await run(page);
  });
}

// Hold the next library read or write. On release, run the real IndexedDB transaction.
async function pauseStorage(page, write, fail = false) {
  await page.evaluate(({write, fail}) => {
    const lib = VideoTagger.tagging.library;
    const transaction = lib.transaction;
    lib.transaction = async change => {
      if (Boolean(change) !== write) return transaction(change);
      lib.transaction = transaction;
      await new Promise(resolve => { window.releaseStorage = resolve; });
      const put = IDBObjectStore.prototype.put;
      if (fail) IDBObjectStore.prototype.put = () => { throw Error('Synthetic quota failure'); };
      try { return await transaction(change); }
      finally {
        IDBObjectStore.prototype.put = put;
        window.storageSettled = true;
      }
    };
    window.releaseStorage = undefined;
    window.storageSettled = false;
  }, {write, fail});
}

async function resumeStorage(page) {
  await page.evaluate(() => window.releaseStorage());
  await page.waitForFunction(() => window.storageSettled);
}

async function openLibrary(page) {
  await page.locator('#open-add-tag-modal-btn').click();
  await page.locator('#open-library').click();
}

test('a pending save prevents a second edit and keeps a failed entry available for retry', () => withMedia(async page => {
  await openLibrary(page);
  await page.locator('#library-add').click();
  const input = page.locator('#library-input');
  const save = page.getByRole('button', {name:'Save', exact:true});
  for (const fail of [true, false]) {
    await input.fill('First');
    await pauseStorage(page, true, fail);
    await save.click();
    await page.waitForFunction(() => window.releaseStorage !== undefined);
    assert.ok(await input.isDisabled(), 'A second entry cannot be typed and discarded');
    assert.ok(await save.isDisabled());
    assert.ok(await page.locator('#library-add').isDisabled());
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('#manage-tags-modal').isVisible(), 'Repeated submit leaves the pending edit open');
    await page.locator('#manage-tags-modal').getByRole('button', {name:'Done'}).click();
    await resumeStorage(page);
    if (fail) {
      await page.getByText(/Synthetic quota failure/).waitFor();
      assert.equal(await input.inputValue(), 'First');
      assert.ok(await input.isEnabled());
      assert.ok(await input.evaluate(el => el === document.activeElement), 'A failed write keeps the edit ready for retry');
      assert.equal(await page.locator('#library-list li').count(), 0);
    }
  }
  await page.getByRole('button', {name:'First', exact:true}).waitFor();
  await page.locator('#open-library').click();
  await page.locator('#library-add').click();
  await input.fill('Second');
  await save.click();
  await page.getByRole('button', {name:'More actions for Second'}).waitFor();
  assert.deepEqual(await page.locator('#library-list .library-name').allTextContents(), ['First','Second']);
}));

test('invalid UTF-8 in one pack label rejects the entire file', () => withMedia(async page => {
  await openLibrary(page);
  await page.locator('#library-more').click();
  const choosing = page.waitForEvent('filechooser');
  await page.locator('#library-import').click();
  await (await choosing).setFiles({name:'malformed.json', mimeType:'application/json',
    buffer:Buffer.concat([Buffer.from('{"version":1,"tags":["Valid sibling","'), Buffer.from([0xff]), Buffer.from('"]}')])});
  const status = page.locator('#library-status');
  await status.filter({hasText:/imported|Could not update/i}).waitFor();
  assert.match(await status.innerText(), /Could not update tags/);
  await page.reload();
  await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
  await openLibrary(page);
  await page.locator('#library-empty').waitFor();
  assert.equal(await page.locator('#library-list li').count(), 0);
}));

test('a delayed failed inline creation leaves the current query actionable', () => withMedia(async page => {
  const search = page.locator('#draft-tag-search');
  await search.fill('Old label');
  await pauseStorage(page, true, true);
  await search.press('Enter');
  await page.waitForFunction(() => window.releaseStorage !== undefined);
  await search.fill('New label');
  await resumeStorage(page);
  const create = page.getByRole('button', {name:'Create “New label”'});
  assert.ok(await create.isVisible());
  await create.click();
  await page.locator('#draft-selected-tags').filter({hasText:'New label'}).waitFor();
}));

test('a delayed refresh keeps an open row menu and its focused action when other rows change', () => withMedia(async page => {
  await openLibrary(page);
  await page.locator('#library-add').click();
  await page.locator('#library-input').fill('Stable');
  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.getByRole('button', {name:'More actions for Stable'}).waitFor();
  await page.locator('#manage-tags-modal').getByRole('button', {name:'Done'}).click();
  await page.evaluate(async () => {
    const lib = VideoTagger.tagging.library;
    await lib.transaction(state => lib.create(state, 'Another'));
  });
  await pauseStorage(page, false);
  await page.locator('#open-library').click();
  await page.getByRole('button', {name:'More actions for Stable'}).click();
  await resumeStorage(page);
  await page.getByRole('button', {name:'More actions for Another'}).waitFor();
  assert.ok(await page.getByRole('button', {name:'Rename'}).evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#library-input').inputValue(), 'Stable');
}));
