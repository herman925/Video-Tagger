// Private headless Chromium with a simulated native YouTube bridge.
const assert = require('node:assert/strict');
const { withWorkbench } = require('./private-workbench.cjs');

withWorkbench(true, async (page, origin) => {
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
    return rects;
  };
  const wide = (await layout(1240,880)).frame;
  const stacked = (await layout(760,880)).frame;
  await layout(440,700);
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
  assert.ok(await page.getByRole('button', {name: /Edit remarks for interval 1: Minimum window note/}).count());
  assert.ok(await page.locator('#desktop-youtube-frame').evaluate(el => el.getBoundingClientRect().top >= 0));
  assert.ok(await page.locator('#tag-remarks-input').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: 'Delete interval 1'}).click();
  await page.evaluate(() => { fakeClock.seconds = 1; });
  await layout(1240,880);
  const belongs = await page.locator("#desktop-youtube-frame").evaluate(el => el.parentElement.id);
  assert.equal(belongs,"video-player");
  await page.evaluate(()=>{
    const modal=document.querySelector('#add-tag-modal'); modal.hidden=false; modal.style.display='flex';
  });
  await wait(() => geometry.at(-1)===null);
  await page.evaluate(()=>{
    const modal=document.querySelector('#add-tag-modal'); modal.hidden=true; modal.style.display='none';
  });
  await wait(() => !!geometry.at(-1));
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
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
  assert.equal(await page.evaluate(() => document.activeElement.id), "vid-input");
  await page.keyboard.type("BENIGN-FIXTURE");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "end-tag-btn");
  await page.evaluate(() => {fakeClock.seconds=3;});
  await wait(() => window.ytPlayer.getCurrentTime()===3 && !!geometry.at(-1));
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "start-tag-btn");
  const [tag] = await page.evaluate(() => window._timelineTags.map(({start,end,remarks}) => ({start,end,remarks})));
  assert.deepEqual(tag,{start:1,end:3,remarks:"Joint observation"});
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
  await page.locator('[data-home-trigger]').first().evaluate(n=>n.click());
  await wait(()=>calls.includes('youtube_close'));
  assert.ok(!await page.locator('#desktop-youtube-frame').isVisible());
  if (process.argv[2]) {
    await page.locator('#local-video-input').setInputFiles(process.argv[2]);
    await wait(()=>document.querySelector('video').readyState>=2);
    assert.equal(await page.locator('#bench-mode').textContent(),'Audio only');
    await page.locator('#play-pause-btn').click();
    await wait(()=>document.querySelector('video').currentTime>0.2);
    await page.locator('#play-pause-btn').click();
    assert.ok(await page.locator('video').evaluate(v=>v.paused));
  }
  if (process.argv[3]) {
    await page.locator("[data-home-trigger]").first().click();
    await page.locator("#local-video-input").setInputFiles(process.argv[3]);
    await wait(() => document.querySelector("video").videoWidth > 0);
    assert.equal(await page.locator("#video-player").isVisible(), false);
    await page.locator("#play-pause-btn").click();
    await wait(() => document.querySelector("video").currentTime > 0.2);
    await page.locator("#play-pause-btn").click();
    const time = await page.locator("video").evaluate(v => v.currentTime);
    for (const mode of ["Video", "Audio only"]) {
      page.once("dialog", dialog => dialog.accept("ks2.0"));
      await page.locator("#audio-mode-toggle").click();
      assert.equal(await page.locator("#bench-mode").textContent(), mode);
      assert.equal(await page.locator("#video-player").isVisible(), mode === "Video");
      assert.equal(await page.locator("video").evaluate(v => v.currentTime), time);
    }
  }
  console.log(JSON.stringify({wide,stacked,tag,syntheticLocalPicture:!!process.argv[3],seek:1,modal:true,scroll:true,tooSmall:true,home:true,syntheticLocalPlayback:!!process.argv[2]}));
}).catch(error => { console.error(error); process.exitCode = 1; });
