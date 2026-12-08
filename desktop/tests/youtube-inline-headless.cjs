const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { checkIntervalSession } = require('./interval-session-qa.cjs');
const { checkLocalModes } = require('./local-mode-qa.cjs');
const desktopRoot = path.join(__dirname, '../generated');
const webRoot = path.join(__dirname, '../..');
const fixture = process.argv[2];

const content = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.txt':'text/plain' };
// Playwright fulfills only these exact URLs, without opening a listening socket.
const sharedAssets = [
  'index.html', 'audioControls.js', 'data/preset_tags.txt',
  'css/main.css', 'css/tagging.css', 'css/video.css', 'css/modern.css', 'css/tags.css',
  'css/tagsummary.css', 'css/shortcut_help.css', 'css/modals.css', 'css/compact-controls.css', 'css/workbench.css',
  'js/core/namespace.js', 'js/player/state.js', 'js/player/dom.js', 'js/player/timeline.js',
  'js/player/controller.js', 'js/core/utils.js', 'js/tagging/tag.js', 'js/tagging/tagsummary.js',
  'js/tagging/export.js', 'js/tagging/save.js', 'js/core/shortcut.js', 'js/core/shortcut_help.js', 'js/core/main.js',
];
const desktopUrl = 'https://desktop.fixture.test/';
const webUrl = 'https://web.fixture.test/';
const files = new Map();
function allowAssets(base, root, assets) {
  files.set(base, path.join(root, 'index.html'));
  for (const asset of [...sharedAssets, ...assets]) files.set(base + asset, path.join(root, asset));
}
allowAssets(desktopUrl, desktopRoot, ['desktop-youtube.js', 'desktop-export.js', 'desktop.css', 'bench-init.js']);
allowAssets(webUrl, webRoot, ['js/player/youtubeController.js']);

(async () => {
  const browser = await chromium.launch({ headless:true, executablePath:process.env.VT_QA_CHROMIUM });
  try {
    const page = await browser.newPage({viewport:{width:1240,height:880}, serviceWorkers:'block'});
    await page.context().route('**/*', route => {
      const file = files.get(route.request().url());
      if (!file || route.request().method() !== 'GET') return route.abort();
      if (path.basename(file) === 'preset_tags.txt') return route.fulfill({ body: 'OEP\nCCE', contentType: 'text/plain' });
      return route.fulfill({ path: file, contentType: content[path.extname(file)] });
    });
    await page.addInitScript(() => {
      if (location.hostname !== 'desktop.fixture.test') return;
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
        if (cmd === 'save_session_json') {
          window.savedJson = args.text;
          if (window.deferSave) await new Promise(resolve => { window.finishSave = resolve; });
          return 'chosen.json';
        }
        if (cmd === 'export_csv') { window.savedCsv = args.text; return 'fixture.csv'; }
        if (cmd==='csv_folder') return '(test folder)';
        return null;
      }}};
    });
    await page.goto(desktopUrl);
    assert.ok(!await page.locator('#desktop-youtube-frame').isVisible());
    await page.locator('#desktop-youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
    await page.locator('#desktop-youtube-open').click();
    const read = () => page.evaluate(() => geometry.at(-1));
    const wait = (check) => page.waitForFunction(check, null, {timeout:4500});
    await wait(() => Boolean(geometry.at(-1)));
    assert.ok(!await page.locator('#audio-mode-toggle').isVisible(), 'Windows YouTube must remain video-only');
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
    assert.equal(await page.locator('#tag-list-body tr').count(), 0, 'Mark End stages the interval for review');
    await page.getByRole('button', { name: 'Add Interval', exact: true }).evaluate(n => n.click());
    const [tag] = await page.evaluate(()=>window._timelineTags.map(({start,end})=>({start,end})));
    assert.deepEqual(tag,{start:1,end:3});
    await page.getByRole('button',{name:/^Seek to start of interval 1:/}).evaluate(n=>n.click());
    await wait(()=>window.ytPlayer.getCurrentTime()===1);
    await page.locator('[data-home-trigger]').first().evaluate(n=>n.click());
    await wait(()=>calls.includes('youtube_close'));
    assert.ok(!await page.locator('#desktop-youtube-frame').isVisible());
    await checkLocalModes(page, fixture);
    await checkIntervalSession(page, true);
    await page.goto(webUrl);
    await checkLocalModes(page, fixture);
    await checkIntervalSession(page, false);
    console.log(JSON.stringify({wide,stacked,tag,seek:1,modal:true,scroll:true,tooSmall:true,home:true,localModes:['staged desktop', 'web']}));
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
