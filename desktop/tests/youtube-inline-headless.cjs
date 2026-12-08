// Private headless Chromium with a simulated native YouTube bridge.
const assert = require('node:assert/strict');
const { openMenu, openSourcePicker, withWorkbench } = require('./private-workbench.cjs');

const { checkIntervalSession } = require('./interval-session-qa.cjs');
const { checkLocalModes } = require('./local-mode-qa.cjs');
const { checkShortcuts, checkPlayerFocusBoundary } = require('./shortcut-qa.cjs');
const fixture = process.argv[2];

async function checkDesktop(page, origin) {
  await page.addInitScript(() => {
    window.geometry = [];
    window.calls = [];
    window.fakeClock = { seconds: 1, duration: 30, state: 2, seek: null };
    window.__TAURI__ = {core:{ async invoke(cmd,args) {
      window.calls.push(cmd);
      if (cmd==='youtube_open') return 'fixture-session';
      if (cmd==='youtube_snapshot') {
        geometry.push(args.frame);
        return {...fakeClock, visible:!!args.frame};
      }
      if (cmd==='youtube_control') {
        if (args.action.type !== 'seek' || !geometry.at(-1)) {
          throw new Error('Expected an explicit seek with a visible frame');
        }
        fakeClock.seconds=args.action.seconds;
        fakeClock.seek=args.action.id;
      }
      if (cmd === 'save_session_json') {
        window.savedJson = args.text;
        if (window.deferSave) await new Promise(resolve => { window.finishSave = resolve; });
        return 'Fixture session.json';
      }
      if (cmd === 'export_csv') { window.savedCsv = args.text; return 'Fixture tags.csv'; }
      if (cmd==='csv_folder') return '(test folder)';
      return null;
    }}};
  });
  await page.goto(origin);
  assert.ok(!await page.locator('#desktop-youtube-frame').isVisible());
  await page.locator('#desktop-youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
  await page.locator('#desktop-youtube-open').click();
  const wait = (check) => page.waitForFunction(check, null, {timeout:4500});
  await wait(() => Boolean(geometry.at(-1)));
  assert.ok(!await page.locator('#audio-mode-toggle').isVisible(), 'Windows YouTube stays video-only');
  assert.equal(await page.locator('#bench-mode').textContent(), 'YouTube video');
  const layout = async (width, height) => {
    await page.setViewportSize({width,height});
    await page.evaluate(() => window.scrollTo(0,0));
    const rects = await page.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        frame:bounds("#desktop-youtube-frame"), start:bounds("#start-tag-btn"),
        end:bounds("#end-tag-btn"), remarks:bounds("#tag-remarks-input"),
        vid:bounds("#vid-input"), review:bounds("#bench-review-title"),
        playback:bounds("#timeline"), transport:bounds(".bench-transport"), scrollWidth:document.documentElement.scrollWidth,
      };
    });
    console.log(JSON.stringify({viewport:[width,height],frame:[rects.frame.left,rects.frame.top,rects.frame.right,rects.frame.bottom],marks:rects.end.bottom,remarks:rects.remarks.bottom,vid:rects.vid.bottom,review:rects.review.top,scrollWidth:rects.scrollWidth}));
    assert.ok(rects.scrollWidth <= width, "workbench must not overflow horizontally");
    assert.ok(rects.transport.top >= rects.frame.bottom, "the native picture leaves its playback controls unobscured");
    assert.ok(rects.review.top > Math.max(rects.frame.bottom, rects.vid.bottom, rects.playback.bottom), "review belongs below the active workspace");
    if (height >= 700) {
      assert.ok(rects.frame.top >= 0 && rects.frame.bottom <= height, "whole native frame fits");
      assert.ok(rects.start.bottom <= height && rects.end.bottom <= height && rects.remarks.bottom <= height && rects.vid.bottom <= height, "marks, inline remarks and VID fit without scrolling");
    }
    await page.waitForFunction(({left,top,right,bottom}) => {
      const frame = geometry.at(-1);
      return frame && frame.left === left && frame.top === top && frame.right === right && frame.bottom === bottom;
    }, rects.frame, {timeout:4500});
    const frame = await page.evaluate(() => geometry.at(-1));
    // The native child stays inside the reserved frame on every edge, so
    // fractional offsets can leave fewer usable pixels than the CSS height.
    for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
      const heightInPixels = Math.floor(frame.bottom * scale) - Math.ceil(frame.top * scale);
      assert.ok(heightInPixels >= Math.ceil(300 * scale),
        `The ${width}x${height} frame can host a 300-DIP native child at ${scale * 100}% scale (got ${heightInPixels}px)`);
    }
    return rects;
  };
  await layout(1280,900);
  await layout(760,880);
  await layout(440,700);
  await page.locator('#start-tag-btn').press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'end-tag-btn');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'add-interval-btn');
  await page.locator('#tag-remarks-input').focus();
  await page.keyboard.type('Draft observation');
  await page.locator('.session-language-pill').first().click();
  await page.locator('#draft-tag-search').fill('Sample');
  await page.locator('#draft-tag-results').getByRole('button', {name:'Create “Sample”',exact:true}).click();
  await page.locator('#draft-selected-tags').filter({hasText: 'Sample'}).waitFor();
  await page.locator('#tag-remarks-input').focus();
  await page.evaluate(() => {
    window.originalSlot = document.querySelector('#desktop-youtube-frame');
    VideoTagger.core.setReview('list');
  });
  for (const mode of ['focus','workbench']) {
    await page.evaluate(mode => { VideoTagger.core.setLayout(mode); window.scrollTo(0,0); }, mode);
    for (const [width, height] of [[1280, 900], [1280, 600], [440, 700]]) {
      const bounds = await layout(width, height);
      if (height === 900) assert.ok(bounds.remarks.left >= bounds.frame.right);
      else assert.ok(bounds.remarks.top >= bounds.end.bottom);
      assert.ok(await page.evaluate(() => document.activeElement.id === 'tag-remarks-input' &&
        document.querySelector('#desktop-youtube-frame') === window.originalSlot && ytPlayer.getCurrentTime() === 1));
    }
    for (const locale of ['zh-Hant', 'zh-Hans', 'en']) {
      await page.evaluate(locale => VideoTagger.core.i18n.setLocale(locale), locale);
      for (const id of ['desktop-youtube-frame', 'tag-remarks-input', 'open-add-tag-modal-btn', 'add-interval-btn', 'cancel-interval-btn']) {
        const box = await page.locator('#'+id).boundingBox();
        assert.ok(box && box.y >= 0 && box.y+box.height <= 700, [locale, mode, id, JSON.stringify(box)].join(' '));
      }
      assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'Draft observation');
    }
  }
  await page.locator('#cancel-interval-btn').click();
  const minimum = await layout(370,460);
  assert.ok(await page.locator(".desktop-youtube-resize").isVisible());
  assert.ok(minimum.frame.bottom <= 460, "minimum window can still show the intact frame");
  assert.ok(minimum.remarks.bottom - minimum.frame.top <= 460, "minimum window fits the full native frame, marks and remarks together");
  await page.locator('#vid-input').fill('MINIMUM-FIXTURE');
  await page.getByRole('link', {name: 'Bring the video and marking controls into view'}).click();
  await wait(() => !!geometry.at(-1));
  await page.locator('#tag-remarks-input').fill('Minimum window note');
  await page.locator('#start-tag-btn').click();
  await page.evaluate(() => { fakeClock.seconds = 2; });
  await wait(() => window.ytPlayer.getCurrentTime() === 2);
  await page.locator('#end-tag-btn').click();
  assert.equal(await page.locator('#tag-list-body tr').count(), 0);
  assert.ok(await page.locator('#desktop-youtube-frame').evaluate(el => el.getBoundingClientRect().top >= 0));
  assert.ok(await page.locator('#tag-remarks-input').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  await page.getByRole('button', { name: 'Add Interval', exact: true }).click();
  assert.ok(await page.getByRole('button', {name: /Edit remarks for interval 1: Minimum window note/}).count());
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: 'Delete interval 1'}).click();
  await page.evaluate(() => { fakeClock.seconds = 1; });
  await layout(1280,900);
  const belongs = await page.locator("#desktop-youtube-frame").evaluate(el => el.parentElement.id);
  assert.equal(belongs,"video-player");
  await page.locator('#open-add-tag-modal-btn').click();
  await wait(() => geometry.at(-1) === null);
  await page.locator('#open-library').click();
  await page.locator('#manage-tags-modal').waitFor();
  assert.equal(await page.evaluate(() => geometry.at(-1)), null);
  await page.locator('#manage-tags-modal').getByRole('button', {name:'Done'}).click();
  await page.locator('#add-tag-modal-save-btn').click();
  await wait(() => !!geometry.at(-1));
  // A tall desktop can show the entire empty review without clipping the player.
  await page.setViewportSize({width:1240,height:650});
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  assert.ok(await page.locator('#desktop-youtube-frame').evaluate(el => el.getBoundingClientRect().top < 0));
  await wait(() => geometry.at(-1)===null);
  await page.evaluate(()=>window.scrollTo(0,0));
  await wait(() => !!geometry.at(-1));
  await page.setViewportSize({width:440,height:340});
  await wait(()=> geometry.at(-1)===null);
  await layout(440,700);
  await page.locator("#tag-remarks-input").click();
  await page.keyboard.type("Joint observation");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "start-tag-btn");
  assert.ok(await page.locator("#start-tag-btn").evaluate(el => el.matches(":focus-visible")));
  assert.equal(await page.locator("#end-tag-btn").isDisabled(), true, "focusing Start must not mark");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "tag-remarks-input");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lang), "Cantonese");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "end-tag-btn");
  await page.evaluate(() => {fakeClock.seconds=3;});
  await wait(() => window.ytPlayer.getCurrentTime()===3 && !!geometry.at(-1));
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "add-interval-btn");
  assert.equal(await page.locator('#tag-list-body tr').count(), 0);
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "start-tag-btn");
  assert.ok(await page.getByRole('button', {name:'Seek to start of interval 1: 00:00:01.000'}).count());
  assert.ok(await page.getByRole('button', {name:'Seek to end of interval 1: 00:00:03.000'}).count());
  assert.ok(await page.getByRole('button', {name:'Edit remarks for interval 1: Joint observation'}).count());
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  const start = page.getByRole("button",{name:/^Seek to start of interval 1:/});
  await start.scrollIntoViewIfNeeded();
  await wait(() => geometry.at(-1)===null);
  await start.click();
  await wait(() => window.ytPlayer.getCurrentTime()===1 && !!geometry.at(-1));
  assert.equal(await page.evaluate(() => document.activeElement.id), "desktop-youtube-frame");
  await page.evaluate(() => {fakeClock.seconds=5;});
  await wait(() => window.ytPlayer.getCurrentTime()===5);
  await page.locator(".timeline-interval").click();
  await wait(() => window.ytPlayer.getCurrentTime()===1 && !!geometry.at(-1));
  assert.equal(await page.evaluate(() => calls.includes("playVideo")), false);
  const edit = page.getByRole("button",{name:/^Edit remarks for interval 1:/});
  await edit.click();
  assert.equal(await page.evaluate(() => document.activeElement.id), "remarks-modal-text");
  await page.locator("#remarks-modal-text").fill("Edited observation");
  await page.locator("#remarks-save-btn").click();
  assert.equal(await edit.textContent(), "Edited observation");
  assert.ok(await edit.evaluate(el => el === document.activeElement));
  await page.getByRole('button', {name:'Save session'}).click();
  await page.locator('#session-save-status').filter({hasText:'Fixture session.json'}).waitFor();
  await openMenu(page, 'file');
  await page.getByRole('button', {name:'Export CSV'}).click();
  await page.locator('#csv-status').filter({hasText:'Fixture tags.csv'}).waitFor();
  const choosingLocal = await openSourcePicker(page, 'local');
  assert.ok(!await page.locator('#desktop-youtube-frame').isVisible());
  await checkLocalModes(page, fixture, choosingLocal);
  await wait(()=>calls.includes('youtube_close'));
  await checkIntervalSession(page, true);
  await page.goto(origin);
  await checkShortcuts(page);
  console.log('Staged geometry, minimum-window capture, review seeks, editing, JSON/CSV actions, local mode switches and keyboard shortcuts passed.');
}

(async () => {
  await withWorkbench(true, checkDesktop);
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    await checkLocalModes(page, fixture);
    await checkIntervalSession(page, false);
    await page.goto(url);
    await checkShortcuts(page);
    await checkPlayerFocusBoundary(page);
    console.log('Web local mode switches, keyboard shortcuts and opaque iframe focus checks passed.');
  });
})().catch(error => { console.error(error); process.exitCode = 1; });
