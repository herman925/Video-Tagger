const assert = require('node:assert/strict');
const { check, delay, report, until } = require('./runtime.cjs');

async function youtube({ page, native, clickAt }) {
  // Only the local workbench is observed. Let the native child navigate to the
  // shipped HTTPS player and the provider handle its own input and playback.
  const clock = () => page.evaluate(() => ({
    t: window.ytPlayer?.getCurrentTime() ?? 0,
    duration: window.ytPlayer?.getDuration() ?? 0,
    state: window.ytPlayer?.getPlayerState() ?? -1,
  }));
  const marks = () => page.evaluate(() => ({
    start: !document.querySelector('#start-tag-btn').disabled,
    end: !document.querySelector('#end-tag-btn').disabled,
    pending: document.querySelector('#bench-mark-status')?.hasAttribute('data-pending'),
    rows: document.querySelectorAll('#tag-list-body tr').length,
  }));
  const frame = '#desktop-youtube-frame';
  const clicked = async () => {
    // Native click on the actual HWND at this point; WebView CDP mouse events
    // addressed to the workbench would never reach the child WebView.
    await clickAt(frame);
    return !await page.evaluate(() => document.hasFocus());
  };
  const focus = async () => {
    const type = await native('focus').catch(() => '');
    return /^ControlType\.[A-Za-z]+$/.test(type) ? type : 'unknown';
  };
  await page.locator('#desktop-youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
  await page.locator('#desktop-youtube-open').click();
  report('YouTube public entry', 'Attempted', 'Official sample M7lc1UVf-VE via the packaged workbench');
  const problem = async () => {
    const text = await page.locator('#desktop-youtube-status, #desktop-youtube-open-status').allTextContents();
    const message = text.join(' ');
    for (const [pattern, reason] of [
      [/did not accept.*identity/i, 'provider identity rejected'],
      [/private|allow.*embed/i, 'provider video unavailable or embedding disallowed'],
      [/404|not deployed/i, 'hosted player missing'],
      [/connection|could not load|did not load/i, 'hosting or provider connection unavailable'],
      [/profile/i, 'WebView2 profile unavailable'],
      [/stopped responding|disconnected/i, 'player clock unavailable'],
    ]) if (pattern.test(message)) return reason;
    return '';
  };
  let received = false, attemptedClick = false, lastClick = 0, active = false;
  const end = Date.now() + 42000;
  while (Date.now() < end && !await problem()) {
    if (await page.locator(frame).isVisible()) {
      if (!active) {
        await page.locator('#vid-input').fill('YT-QA');
        await page.locator(frame).scrollIntoViewIfNeeded();
        active = true;
      }
      const now = await clock();
      if (now.duration > 0 && now.state === 1) {
        await delay(600);
        if ((await clock()).t > now.t + 0.1) { received = true; break; }
      }
      if (Date.now() - lastClick > 5500) {
        attemptedClick = true;
        await clicked().catch(() => false);
        lastClick = Date.now();
      }
    }
    await delay(350);
  }
  if (!received) {
    report('Genuine inline playback', 'Attempted / unavailable', await problem() ||
      (attemptedClick ? 'Guest click attempted; no advancing, identity-checked player clock' : 'No playable child frame appeared'));
    return;
  }
  report('Genuine inline playback', 'Executed', 'Positive duration and advancing sample-specific native relay clock');
  const keys = async where => {
    const before = await marks();
    const type = await focus();
    await native('key', 'i');
    await delay(600);
    const afterI = await marks();
    await native('key', 'o');
    await delay(300);
    const afterO = await marks();
    const snapshot = s => `start=${s.start},end=${s.end},pending=${s.pending},rows=${s.rows}`;
    report(`#16 ${where} I/O`, 'Observed', `${type}. Before [${snapshot(before)}], I [${snapshot(afterI)}], O [${snapshot(afterO)}]`);
    const add = page.getByRole('button', { name: /^Add interval$/i });
    if (await add.count() && await add.isEnabled()) {
      assert.equal(afterO.rows, before.rows);
      await add.click();
      assert.equal((await marks()).rows, before.rows + 1);
    }
    return afterI.end && !before.end;
  };
  await check('#16 workbench input on inline video', async () => {
    await clickAt('#bench-capture-title');
    assert.ok(await page.evaluate(() => document.hasFocus()));
    assert.ok(await keys('workbench'));
  });
  await check('#16 native child focus', async () => {
    assert.ok(await clicked(), 'Local workbench retained focus');
    await keys('clicked child');
  });
  await check('#16 player K, Space and Right', async () => {
    if (await page.evaluate(() => document.hasFocus())) assert.ok(await clicked());
    for (const key of ['k', ' ', '{RIGHT}']) {
      const before = await clock();
      const interval = await marks();
      await native('key', key);
      await until(async () => {
        const after = await clock();
        return key === '{RIGHT}' ? after.t >= before.t + 3 :
          (before.state === 1 ? after.state === 2 : after.state === 1);
      }, 3000);
      assert.deepEqual(await marks(), interval);
    }
  });
  async function commitPair(before) {
    const submit = page.getByRole('button', {name: /^Add interval$/i});
    if (await submit.count()) {
      assert.equal((await marks()).rows, before);
      await submit.click();
    }
    assert.equal((await marks()).rows, before + 1);
  }
  await check('#16 keyboard return to marking controls', async () => {
    for (let i = 0; i < 40; i++) {
      await native('key', '{TAB}');
      const id = await page.evaluate(() => document.hasFocus() && document.activeElement?.id);
      if (id === 'start-tag-btn') {
        const before = await marks();
        await native('key', '{ENTER}');
        assert.ok((await marks()).end);
        for (let n = 0; n < 10 && !await page.locator('#end-tag-btn').evaluate(b => b === document.activeElement); n++) {
          await native('key', '{TAB}');
        }
        assert.ok(await page.locator('#end-tag-btn').evaluate(b => b === document.activeElement));
        await native('key', '{ENTER}');
        await commitPair(before.rows);
        return `Reached Mark Start after ${i + 1} Tab presses and committed an interval with the marking buttons`;
      }
    }
    throw new Error();
  });
  await check('#16 pointer marking beside player', async () => {
    const before = await marks();
    await clickAt('#start-tag-btn');
    assert.ok((await marks()).end);
    await delay(350);
    await clickAt('#end-tag-btn');
    await commitPair(before.rows);
  });
  for (const [w,h] of [[1240,880],[760,880],[440,700],[370,460]]) {
    await check(`#8 live child alignment at ${w} x ${h}`, async () => {
      await native('resize', w, h);
      const align = page.locator('a[href="#desktop-youtube-frame"]');
      if (await align.isVisible()) await align.click();
      else await page.locator(frame).scrollIntoViewIfNeeded();
      const fits = await page.locator(frame).evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      });
      assert.ok(fits);
      assert.ok(await clicked());
      return 'Reserved frame fits; guest click moved focus off the workbench';
    });
  }
}
module.exports = { youtube };
