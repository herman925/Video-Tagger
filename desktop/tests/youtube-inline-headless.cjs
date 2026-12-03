// Headless Chromium only. Loads staged assets from an in-process loopback server;
// no external requests, Windows windows, WebView DevTools TCP listeners or user files.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.join(__dirname, '../generated');
const content = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.txt':'text/plain' };
(async () => {
  const server = createServer(async (req,res) => {
    const url = new URL(req.url,'http://127.0.0.1');
    const item = path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
    if (!item.startsWith(root + path.sep)) { res.writeHead(404).end(); return; }
    try { res.writeHead(200,{'content-type':content[path.extname(item)]||'application/octet-stream'}).end(await readFile(item)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless:true, executablePath:process.env.VT_QA_CHROMIUM });
  try {
    const page = await browser.newPage({viewport:{width:1240,height:880}});
    await page.route('**/*',route => route.request().url().startsWith(origin+'/') || route.request().url().startsWith('blob:') ? route.continue() : route.abort());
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
        if (cmd==='youtube_control' && args.action.type==='seek') { fakeClock.seconds=args.action.seconds; fakeClock.seek=args.action.id; }
        if (cmd==='csv_folder') return '(test folder)';
        return null;
      }}};
    });
    await page.goto(origin);
    assert.ok(!await page.locator('#desktop-youtube-frame').isVisible());
    await page.locator('#desktop-youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
    await page.locator('#desktop-youtube-open').click();
    const read = () => page.evaluate(() => geometry.at(-1));
    const wait = (check) => page.waitForFunction(check, null, {timeout:4500});
    await wait(() => Boolean(geometry.at(-1)));
    const wide = await read();
    assert.ok(wide.right - wide.left >= 380);
    const belongs = await page.locator('#desktop-youtube-frame').evaluate(el=>el.parentElement.id);
    assert.equal(belongs,'video-player');
    await page.setViewportSize({width:760,height:880});
    await wait(() => (geometry.at(-1)?.right - geometry.at(-1)?.left) > 690);
    const stacked = await read();
    assert.ok(stacked.right - stacked.left > wide.right - wide.left + 60);
    await page.setViewportSize({width:1240,height:880});
    await wait(() => (geometry.at(-1)?.right - geometry.at(-1)?.left) < 680);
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
    await page.setViewportSize({width:1240,height:880});
    await wait(()=> !!geometry.at(-1));
    await page.locator('#vid-input').evaluate(n=>{n.value='BENIGN-FIXTURE';n.dispatchEvent(new Event('input',{bubbles:true}));});
    // Programmatic button activation avoids the headless runner scrolling the frame
    // out of view while exercising the existing tag handlers.
    await page.locator('#start-tag-btn').evaluate(n=>n.click());
    await page.evaluate(()=> {fakeClock.seconds=3;});
    await wait(()=>window.ytPlayer.getCurrentTime()===3);
    await page.locator('#end-tag-btn').evaluate(n=>n.click());
    const [tag] = await page.evaluate(()=>window._timelineTags.map(({start,end})=>({start,end})));
    assert.deepEqual(tag,{start:1,end:3});
    await page.getByRole('button',{name:/^Seek to start of interval 1:/}).evaluate(n=>n.click());
    await wait(()=>window.ytPlayer.getCurrentTime()===1);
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
    console.log(JSON.stringify({wide,stacked,tag,seek:1,modal:true,scroll:true,tooSmall:true,home:true,syntheticLocalPlayback:!!process.argv[2]}));
  } finally { await browser.close(); server.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
