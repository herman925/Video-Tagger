const assert = require('node:assert/strict');
const path = require('node:path');

async function checkShortcuts(page) {
  await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  await page.locator('#vid-input').fill('KEYS-QA');
  const start = page.locator('#start-tag-btn');
  const end = page.locator('#end-tag-btn');
  const rows = page.locator('#tag-list-body tr');
  const playing = () => page.locator('video').evaluate(video => !video.paused);
  const press = key => page.keyboard.press(key);
  const add = page.getByRole('button', { name: 'Add Interval', exact: true });

  await start.click();
  await press('Space');
  assert.equal(await rows.count(), 0, 'Space after clicking Mark Start must leave the interval open');
  assert.ok(await end.isEnabled());
  assert.ok(await playing());
  await press('Space');
  assert.ok(!await playing());
  await end.click();
  await press('Space');
  assert.ok(await playing());
  assert.ok(await add.isEnabled());
  assert.equal(await rows.count(), 0, 'Space after clicking Mark End plays without adding the draft');
  await press('Space');
  assert.ok(!await playing());
  await add.click();
  assert.equal(await rows.count(), 1);
  // A held key must not act again even if the other marker becomes available.
  await page.keyboard.down('i');
  await page.keyboard.down('o');
  assert.equal(await rows.count(), 1);
  await add.click();
  await page.keyboard.down('i');
  await page.keyboard.down('o');
  await page.keyboard.up('o');
  await page.keyboard.up('i');
  assert.equal(await rows.count(), 2, 'Holding I and O must add just one interval');
  assert.ok(await start.isEnabled());
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  assert.ok(await playing(), 'Holding Space must toggle playback once');
  await press('Space');
  assert.ok(!await playing());

  const play = page.locator('#play-pause-btn');
  await play.focus();
  await press('Space');
  assert.ok(await playing(), 'Native Space on Play must toggle playback once');
  await press('i');
  assert.ok(await end.isEnabled());
  await press('o');
  assert.equal(await rows.count(), 2);
  await add.click();
  assert.equal(await rows.count(), 3);
  await play.focus();
  await press('Space');
  assert.ok(!await playing());
  assert.ok(await start.isEnabled());

  await start.focus();
  await press('i');
  assert.ok(await end.evaluate(button => button === document.activeElement));
  await press('o');
  assert.equal(await rows.count(), 3);
  assert.ok(await add.evaluate(button => button === document.activeElement));
  await press('Enter');
  assert.equal(await rows.count(), 4);
  for (const [first, second] of [['Enter', 'Space'], ['Space', 'Enter']]) {
    const before = await rows.count();
    assert.ok(await start.evaluate(button => button === document.activeElement));
    await press(first);
    assert.ok(await end.evaluate(button => button === document.activeElement));
    await press(second);
    assert.equal(await rows.count(), before);
    assert.ok(await add.evaluate(button => button === document.activeElement));
    await press('Enter');
    assert.equal(await rows.count(), before + 1);
    assert.ok(!await playing(), 'Native marker activation must leave playback alone');
  }

  const beforeTyping = await rows.count();
  for (const field of [page.locator('#tag-remarks-input'), page.locator('#vid-input')]) {
    await field.fill('');
    await page.keyboard.type('io ');
    assert.equal(await field.inputValue(), 'io ');
    assert.ok(await start.isEnabled());
    assert.equal(await rows.count(), beforeTyping);
    assert.ok(!await playing());
  }

  await page.getByRole('button', { name: 'Switch to video mode', exact: true }).click();
  await page.locator('#video').click();
  await press('i');
  assert.ok(await end.isEnabled(), 'I on the workbench picture marks a start');
  await press('o');
  assert.equal(await rows.count(), beforeTyping);
  await add.click();
  assert.equal(await rows.count(), beforeTyping + 1);

  await press('?');
  const help = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });
  assert.match(await help.innerText(), /YouTube player/i);
  await press('Escape');
}

async function checkPlayerFocusBoundary(page) {
  // An opaque-origin frame stands in for the inline player. No YouTube requests are made.
  await page.locator('#youtube-container').evaluate(container => {
    const frame = document.createElement('iframe');
    frame.title = 'Player focus fixture';
    frame.setAttribute('sandbox', '');
    frame.srcdoc = '<input aria-label="Player field">';
    container.replaceChildren(frame);
    container.hidden = false;
    document.body.classList.add('youtube-mode');
  });
  const field = page.frameLocator('iframe[title="Player focus fixture"]').getByLabel('Player field');
  await field.click();
  const rows = page.locator('#tag-list-body tr');
  const before = await rows.count();
  await page.keyboard.type('io ');
  assert.equal(await field.inputValue(), 'io ');
  assert.equal(await rows.count(), before);
  assert.ok(await page.locator('#start-tag-btn').isEnabled());
  const start = page.locator('#start-tag-btn');
  for (let steps = 0; steps < 30 && !(await start.evaluate(el => el === document.activeElement)); steps++) {
    await page.keyboard.press('Tab');
  }
  assert.ok(await start.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
  await page.keyboard.press('i');
  assert.ok(await page.locator('#end-tag-btn').isEnabled());
  await page.keyboard.press('o');
  assert.equal(await rows.count(), before);
  await page.keyboard.press('Enter');
  assert.equal(await rows.count(), before + 1);
}

module.exports = { checkShortcuts, checkPlayerFocusBoundary };
