const assert = require('node:assert/strict');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');
const manifest = require('../../fonts/manifest.json');
const { csp } = require('../src-tauri/tauri.conf.json').app.security;

async function audit(page, url, staged, missing) {
  const requested = new Set();
  const googleFontRequests = [];
  page.on('request', request => {
    if (request.resourceType() === 'font') requested.add(request.url());
    if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(new URL(request.url()).hostname)) {
      googleFontRequests.push(request.url());
    }
  });
  if (staged) {
    await page.route(url, route => route.fulfill({
      path: path.resolve(__dirname, '../generated/index.html'),
      headers: { 'content-type': 'text/html', 'content-security-policy': csp },
    }));
  }
  if (missing) await page.route('**/*.woff2', route => route.abort());
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  await page.goto(url);
  await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
  await page.locator('#start-tag-btn').waitFor();
  const { root } = await session.send('DOM.getDocument');
  async function renderedFonts(selector) {
    await page.locator(selector).waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
    assert.ok(fonts.length && fonts.every(font => font.glyphCount > 0), selector);
    return fonts;
  }

  const results = {};
  for (const [selector, family] of [
    ['#bench-filename', 'Plus Jakarta Sans'],
    ['#start-tag-btn', 'Inter'],
    ['#audio-status', 'JetBrains Mono'],
  ]) {
    const fonts = await renderedFonts(selector);
    if (missing) assert.ok(fonts.every(font => !font.isCustomFont), selector);
    else assert.ok(fonts.some(font => font.isCustomFont && font.familyName.includes(family)), selector);
    results[family] = fonts.map(font => font.familyName);
  }
  assert.deepEqual(requested, new Set(manifest.map(({ font }) => new URL(font, url).href)));
  for (const locale of ['zh-Hant', 'zh-Hans']) {
    await page.locator('#interface-language').selectOption(locale, { force: true });
    const label = await page.locator('#start-tag-btn').innerText();
    const hanCount = label.match(/\p{Script=Han}/gu)?.length;
    assert.ok(hanCount > 1, label);
    const fonts = await renderedFonts('#start-tag-btn');
    assert.ok(fonts.some(font => !font.isCustomFont && font.glyphCount >= hanCount), locale);
    results[locale] = fonts.map(font => font.familyName);
  }
  assert.deepEqual(googleFontRequests, []);
  console.log(staged ? 'staged' : 'web', missing ? 'missing fonts' : 'bundled fonts', results);
}

(async () => {
  for (const staged of [false, true]) {
    for (const missing of [false, true]) {
      await withWorkbench(staged, (page, url) => audit(page, url, staged, missing));
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
