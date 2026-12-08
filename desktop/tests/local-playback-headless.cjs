const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { routeAppAssets, webUrl } = require('./private-app-fixture.cjs');

const fixture = path.join(__dirname, 'fixtures/known-good.mp4');
const channel = process.argv[2] || 'chrome';

async function checkMode(page, expected) {
  const label = page.getByRole('region', { name: 'Playback' }).getByText(expected, { exact: true });
  await label.waitFor({ state: 'visible' });
  const box = await label.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width, 'Mode fits the narrow viewport');
}

// Measure the playing element's decoded audio stream without a microphone or a speaker.
async function measureAudio(video) {
  return video.evaluate(async v => {
    const context = new AudioContext();
    const stream = v.captureStream();
    try {
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      await context.resume();
      const samples = new Float32Array(analyser.fftSize);
      const deadline = performance.now() + 2500;
      let peak = 0;
      while (peak < 0.01 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        analyser.getFloatTimeDomainData(samples);
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
      }
      return { peak, decodedBytes: v.webkitAudioDecodedByteCount, muted: v.muted, volume: v.volume };
    } finally {
      for (const track of stream.getTracks()) track.stop();
      await context.close();
    }
  });
}

(async () => {
  const browser = await chromium.launch({ channel, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 370, height: 740 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(5000);
    await routeAppAssets(page.context());
    await page.goto(webUrl);
    const picker = page.locator('#local-video-input');
    await picker.setInputFiles({ name: 'invalid.mp4', mimeType: 'video/mp4', buffer: Buffer.from('Not media') });
    const openError = page.getByRole('alert').filter({ hasText: 'could not be opened' });
    await openError.waitFor();
    assert.equal(await picker.inputValue(), '');
    await picker.setInputFiles(fixture);
    await checkMode(page, 'Audio-only — picture hidden');
    assert.equal(await openError.count(), 0);
    await page.getByRole('button', { name: 'Switch to video mode' }).click();
    await checkMode(page, 'Video mode');
    await page.getByRole('button', { name: 'Switch to audio mode' }).click();
    await checkMode(page, 'Audio-only — picture hidden');

    await page.locator('#vid-input').fill('TEST-5');
    await page.getByRole('button', { name: 'Mark Start' }).click();
    await page.getByRole('textbox', { name: 'Jump to time' }).fill('2');
    await page.getByRole('button', { name: 'Go to time' }).click();
    await page.getByRole('button', { name: 'Mark End' }).click();
    const interval = page.getByRole('button', { name: /Seek to end of interval 1/ });
    await interval.waitFor();
    // Only the late decoder signal is simulated. The bad file above uses the real decoder.
    await page.locator('video').dispatchEvent('error');
    const playbackError = page.getByRole('alert').filter({ hasText: 'Playback could not continue' });
    await playbackError.waitFor();
    await checkMode(page, 'Audio-only — picture hidden');
    assert.ok(await interval.isVisible());
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await picker.setInputFiles(fixture);
    await checkMode(page, 'Audio-only — picture hidden');
    assert.equal(await playbackError.count(), 0);

    // Exercise a browser rejecting a play request independently of a MediaError.
    const video = page.locator('video');
    await video.evaluate(v => {
      v.play = () => {
        delete v.play;
        return Promise.reject(new DOMException('Fixture play rejection', 'NotAllowedError'));
      };
    });
    await page.locator('#play-pause-btn').click();
    const startError = page.getByRole('alert').filter({ hasText: 'Playback could not start' });
    await startError.waitFor();
    await checkMode(page, 'Audio-only — picture hidden');
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.2);
    assert.equal(await startError.count(), 0);
    assert.equal(await video.isVisible(), false);
    const audio = await measureAudio(video);
    assert.ok(audio.peak > 0.01 && audio.decodedBytes > 0, 'Fixture tone reaches the media element output');
    assert.ok(!audio.muted && audio.volume > 0);
    await page.locator('#play-pause-btn').click();
    await page.getByRole('textbox', { name: 'Jump to time' }).fill('3');
    await page.getByRole('button', { name: 'Go to time' }).click();
    await page.waitForFunction(() => {
      const v = document.querySelector('video');
      return !v.seeking && v.currentTime === 3;
    });
    await page.getByRole('button', { name: 'Switch to video mode' }).click();
    assert.ok(await video.isVisible());
    const picture = await video.evaluate(v => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.drawImage(v, 0, 0, 32, 18);
      const image = ctx.getImageData(0, 0, 32, 18);
      const pixels = new Uint32Array(image.data.buffer);
      return { width: v.videoWidth, height: v.videoHeight, colors: new Set(pixels).size };
    });
    assert.equal(picture.width, 320);
    assert.equal(picture.height, 180);
    assert.ok(picture.colors >= 8, 'The test pattern produces a non-blank decoded frame');
    console.log(JSON.stringify({ channel, version: browser.version(), audio, seekSeconds: 3, picture }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
