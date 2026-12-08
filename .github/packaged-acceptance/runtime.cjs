const { execFile, spawn, spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const delay = require('node:timers/promises').setTimeout;
const { chromium } = require('playwright-core');

const work = process.env.VT_WORK;
const run = promisify(execFile);
const checks = new Map();
let failed = false;

function report(name, status, detail = '') {
  // Callers supply fixed descriptions, booleans, numeric measurements, or enums.
  // Never print a raw CDP response, provider URL/hash, path, app text or error.
  const line = `- **${name}** — ${status}${detail ? '. ' + detail : ''}`;
  checks.set(name, status);
  console.log(line);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n');
  if (status === 'FAILED') failed = true;
}

async function check(name, fn) {
  try { report(name, 'Executed', await fn()); return true; }
  catch (e) {
    const classification = e.name === 'TimeoutError' ? 'timed out' :
      e.code === 'ERR_ASSERTION' ? 'assertion failed' : 'operation failed';
    const sites = [...(e.stack || '').matchAll(/(?:local|runtime|run|youtube)\.cjs:\d+:\d+/g)].map(m => m[0]);
    report(name, 'FAILED', `${classification} ${sites.slice(0, 2).join(' via ')}`);
    return false;
  }
}

async function until(fn, ms = 6000) {
  const end = Date.now() + ms;
  do {
    const result = await fn();
    if (result) return result;
    await delay(120);
  } while (Date.now() < end);
  const err = new Error(); err.name = 'TimeoutError'; throw err;
}

async function open(livePlayer, nativeOnly) {
  const socket = net.createServer();
  await new Promise((r, reject) => socket.on('error', reject).listen(0, '127.0.0.1', r));
  const port = socket.address().port;
  await new Promise(r => socket.close(r));
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
    `--remote-debugging-port=${port}` };
  // The real child verifies its separate WebView2 profile. Keep that behavior enabled.
  delete env.WEBVIEW2_USER_DATA_FOLDER;
  if (!livePlayer) env.WEBVIEW2_USER_DATA_FOLDER = fs.mkdtempSync(path.join(work, 'local-profile-'));
  if (nativeOnly) {
    delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
    delete env.WEBVIEW2_USER_DATA_FOLDER;
  }
  const app = spawn(process.env.VT_EXE, [], { env, stdio: 'ignore' });
  const started = new Promise((r, reject) => app.once('spawn', r).once('error', reject));
  await started;
  const stop = async () => {
    if (app.exitCode === null && app.signalCode === null) {
      spawnSync('taskkill.exe', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 6000 });
    }
  };
  const native = async (op, ...args) => (await run(path.join(work, 'GuestInput.exe'),
    [String(app.pid), op, ...args.map(String)], { windowsHide: true, timeout: 10000 })).stdout.trim();
  const endpoint = `http://127.0.0.1:${port}`;
  try {
    if (!checks.has('Guest desktop')) {
      const session = await until(() => native('session').catch(() => ''), 8000)
        .catch(() => 'Win32 window or input desktop unavailable');
      report('Guest desktop', session.startsWith('session=') ? 'Observed' : 'Unavailable', session);
    }
    if (nativeOnly) return { native, stop };
    const local = value => {
      try {
        const u = new URL(value);
        return u.origin === 'http://tauri.localhost' && ['/', '/index.html'].includes(u.pathname);
      } catch { return false; }
    };
    let reachable = false, targetCount = 0, blank = false, errorDoc = false, transport = 'unknown';
    const discover = async () => {
      if (app.exitCode !== null) throw new Error();
      // Connect directly to this app's guest loopback port; keep proxy and fetch
      // settings from the runner's Node installation out of local discovery.
      const targets = await new Promise(resolve => {
        const req = http.get(endpoint + '/json/list', {agent: false, signal: AbortSignal.timeout(1000)}, res => {
          transport = 'HTTP ' + res.statusCode;
          let body = '';
          res.setEncoding('utf8');
          res.on('data', chunk => { if (body.length < 262144) body += chunk; });
          res.once('error', () => resolve(null));
          res.once('end', () => {
            try { resolve(res.statusCode === 200 ? JSON.parse(body) : null); }
            catch { resolve(null); }
          });
        });
        req.once('error', err => { transport = /^[A-Z_]+$/.test(err.code) ? err.code : 'socket error'; resolve(null); });
      });
      if (!Array.isArray(targets)) return false;
      reachable = true;
      targetCount = targets.length;
      blank = targets.some(t => t.url === 'about:blank');
      errorDoc = targets.some(t => /^chrome-error:|^edge-error:/.test(t.url));
      return targets.some(t => local(t.url));
    };
    try { await until(discover, 20000); }
    catch (e) {
      const window = await native('window', port).catch(() => 'main window unavailable');
      report('WebView2 startup', 'Observed', `transport=${transport} target list=${reachable} count=${targetCount} blank=${blank} error page=${errorDoc}. ${window}`);
      throw e;
    }
    const browser = await chromium.connectOverCDP(endpoint, { timeout: 8000, noDefaults: true });
    const page = await until(() => browser.contexts().flatMap(c => c.pages()).find(p => local(p.url())));
    page.setDefaultTimeout(5000);
    await page.locator('#local-video-input').waitFor();
    if (!checks.has('WebView2')) {
      const version = browser.version().match(/\d+(?:\.\d+){1,4}/)?.[0] || 'unreported';
      report('WebView2', 'Executed', 'Shipped app local target, engine ' + version);
    }
    const clickAt = async selector => {
      const loc = page.locator(selector);
      await loc.scrollIntoViewIfNeeded();
      const xy = await loc.evaluate(el => {
        const r = el.getBoundingClientRect();
        return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio].map(Math.round);
      });
      await native('click', ...xy);
    };
    return { page, pid: app.pid, native, clickAt, stop: async () => { await stop(); await browser.close().catch(() => {}); } };
  } catch (e) { await stop(); throw e; }
}

async function scenario(name, fn, { livePlayer = false, nativeOnly = false } = {}) {
  let app;
  await check(name, async () => {
    app = await open(livePlayer, nativeOnly);
    try { await fn(app); }
    finally { await app.stop(); }
  });
}

module.exports = { check, checks, delay, report, run, scenario, until, work, hasFailures: () => failed };
