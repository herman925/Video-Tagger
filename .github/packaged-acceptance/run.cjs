// Entry point intentionally refuses to start either package on a developer desktop.
if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || process.env.GITHUB_EVENT_NAME !== 'push' ||
    process.env.GITHUB_REPOSITORY !== 'herman925/Video-Tagger' ||
    process.env.GITHUB_REF !== 'refs/heads/integrate/feedback-5-16' ||
    !['installed', 'portable'].includes(process.env.VT_EDITION)) {
  console.error('Requires the disposable Windows integration runner.');
  process.exit(2);
}
const fs = require('node:fs');
const path = require('node:path');
const { checks, report, scenario, until, hasFailures } = require('./runtime.cjs');
const { local, nativeOpen, exportsAndLayout, session, modeRetention } = require('./local.cjs');
const { youtube } = require('./youtube.cjs');

(async () => {
  report('Physical devices', 'Unavailable', 'Guest OS input is synthesized. Hardware keyboard, display and speaker output require an observer.');
  await scenario('Native Open dialog selects the MP4', nativeOpen, { nativeOnly: true });
  await scenario('Local MP4 and focus checks', local);
  await scenario('Tag, layout and spreadsheet checks', exportsAndLayout);
  await scenario('JSON save and native reopen restore ID, times and remarks', session);
  const modes = path.resolve('desktop/tests/local-mode-qa.cjs');
  if (fs.existsSync(modes)) {
    await scenario('#15 paused and playing mode changes with pending edits', app => modeRetention(app, modes));
  } else report('#15 retention check', 'Unavailable', 'Scenario absent on this checkout');
  await scenario('Live YouTube attempt', youtube, { livePlayer: true });
  if (!checks.has('YouTube public entry')) {
    await scenario('Native YouTube entry without debugging', async ({native}) => {
      await native('open-youtube');
      report('YouTube public entry', 'Attempted', 'Guest keyboard submitted the official sample through the packaged form');
      let requestedInlinePlayer = false;
      const state = await until(async () => {
        const result = await native('youtube-status').catch(() => 'pending');
        const isInlineRequest = result === 'workbench requested the inline player';
        requestedInlinePlayer ||= isInlineRequest;
        return result !== 'pending' && !isInlineRequest && result;
      }, 33000).catch(() => requestedInlinePlayer
        ? 'workbench requested the inline player. No terminal provider status observed'
        : 'no terminal workbench status observed');
      report('Genuine inline playback', 'Attempted / unavailable', state + '. An advancing clock was not verified.');
    }, { nativeOnly: true });
  }
  for (const name of ['Guest desktop', 'WebView2', 'Genuine inline playback', '#16 workbench I/O',
    '#16 clicked child I/O', '#16 player K, Space and Right', '#16 keyboard return to marking controls',
    '#16 pointer marking beside player']) {
    if (!checks.has(name)) report(name, 'Not executed', 'Required session, playback or input state unavailable');
  }
  report('Simulated inline player', 'Not run', 'No mock, provider iframe instrumentation or fixture server used');
  process.exitCode = hasFailures() ? 1 : 0;
})().catch(() => { report('Runner', 'FAILED', 'Unexpected harness failure'); process.exitCode = 1; });
