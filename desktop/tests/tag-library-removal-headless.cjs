const assert = require('node:assert/strict');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');

async function exercise(page, url) {
  page.setDefaultTimeout(4000);
  const picker = page.locator('#add-tag-modal'), manage = page.locator('#manage-tags-modal');
  const button = (root, name) => root.getByRole('button', {name, exact:true});
  const labels = manage.locator('#library-list .library-name');
  const row = name => manage.locator('#library-list > li').filter({hasText:name});
  const active = 'Team active', archived = 'Team archived', kept = 'Team kept', other = 'Other pack label';
  const confirm = page.getByRole('dialog', {name:/Remove .* from the library\?/});
  const stored = () => page.evaluate(() => VideoTagger.tagging.library.transaction());
  async function openMedia() {
    await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
    await page.waitForFunction(() => document.querySelector('video').duration > 0);
    await page.locator('#vid-input').fill('Removal fixture');
  }
  async function openPicker() { await page.locator('#open-add-tag-modal-btn').click(); }
  async function openManager() { await button(picker, 'Manage tags').click(); }
  async function upload(name, tags) {
    await button(manage, 'More').click();
    const choosing = page.waitForEvent('filechooser');
    await button(manage, 'Import tag pack').click();
    await (await choosing).setFiles({name, mimeType:'application/json', buffer:Buffer.from(JSON.stringify({version:1, tags}))});
    await manage.getByRole('status').filter({hasText:'Tag pack imported.'}).waitFor();
  }
  const more = name => button(row(name), 'More actions for ' + name);
  async function requestRemoval(name, fromArchive = false) {
    if (!fromArchive) await more(name).click();
    await button(row(name), 'Remove from library').click();
    await confirm.waitFor();
    assert.ok((await confirm.getByRole('heading').innerText()).includes(name));
    assert.match(await confirm.innerText(), /intervals and drafts.*unchanged/);
    assert.ok(await button(confirm, 'Cancel').evaluate(el => el === document.activeElement));
  }

  await page.goto(url);
  await openMedia();
  await openPicker();
  await openManager();
  await upload('team.json', [active, archived, kept]);
  await upload('other.json', [other]);
  await button(manage, 'Done').click();
  await button(picker, active).click();
  await button(picker, 'Done').click();
  await page.locator('#start-tag-btn').click();
  await page.locator('video').evaluate(el => { el.currentTime = 0.5; });
  await page.waitForFunction(() => !document.querySelector('video').seeking);
  await page.locator('#end-tag-btn').click();
  await page.locator('#add-interval-btn').click();
  const intervals = await page.evaluate(() => _timelineTags);
  assert.deepEqual(intervals.map(interval => interval.label), [[active]]);

  await openPicker();
  await button(picker, active).click();
  await button(picker, archived).click();
  const selected = page.locator('#draft-selected-tags');
  assert.equal(await selected.textContent(), `${active}, ${archived}`);
  await openManager();
  await more(archived).click();
  await button(row(archived), 'Archive').click();
  await row(archived).waitFor({state:'detached'});
  await more(kept).click();
  await button(row(kept), 'Archive').click();
  await row(kept).waitFor({state:'detached'});

  const before = await stored();
  await requestRemoval(active);
  assert.deepEqual(await stored(), before, 'Opening confirmation does not write');
  await button(confirm, 'Cancel').press('Enter');
  await confirm.waitFor({state:'hidden'});
  assert.ok(await more(active).evaluate(el => el === document.activeElement));
  assert.deepEqual(await stored(), before, 'Cancel leaves the library unchanged');
  await requestRemoval(active);
  await page.keyboard.press('Escape');
  await confirm.waitFor({state:'hidden'});
  assert.ok(await more(active).evaluate(el => el === document.activeElement));
  assert.deepEqual(await stored(), before, 'Escape leaves the library unchanged');

  await requestRemoval(active);
  await button(confirm, 'Remove permanently').click();
  await row(active).waitFor({state:'detached'});
  await button(manage, 'More').click();
  await button(manage, 'Archived tags').click();
  await requestRemoval(archived, true);
  await button(confirm, 'Remove permanently').click();
  await row(archived).waitFor({state:'detached'});
  assert.deepEqual(await labels.allTextContents(), [kept]);
  await button(manage, 'Back').click();
  assert.deepEqual(await labels.allTextContents(), [other]);
  assert.equal(await selected.textContent(), `${active}, ${archived}`);
  assert.deepEqual(await page.evaluate(() => _timelineTags), intervals);
  await button(manage, 'Done').click();
  for (const name of [active, archived]) assert.equal(await button(picker, name).getAttribute('aria-pressed'), 'true');

  await page.reload();
  await openMedia();
  await openPicker();
  await openManager();
  await row(other).waitFor();
  assert.deepEqual(await labels.allTextContents(), [other]);
  await button(manage, 'More').click();
  await button(manage, 'Archived tags').click();
  assert.deepEqual(await labels.allTextContents(), [kept]);
  await button(manage, 'Back').click();
  await upload('team.json', [active, archived, kept]);
  assert.deepEqual(await labels.allTextContents(), [other, active, archived]);
  await button(manage, 'More').click();
  await button(manage, 'Archived tags').click();
  assert.deepEqual(await labels.allTextContents(), [kept]);
}

(async () => {
  for (const staged of [false, true]) await withWorkbench(staged, exercise);
  console.log('PASS library removal in web and staged workbenches');
})().catch(error => { console.error(error); process.exitCode = 1; });
