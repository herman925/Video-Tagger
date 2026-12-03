(() => {
  'use strict';
  const status = document.querySelector('#status');
  const host = window.chrome?.webview;
  const params = new URLSearchParams(location.hash.slice(1));
  const video = params.get('video');
  const session = params.get('session');
  if (!host || window !== window.top || !window.isSecureContext ||
      !/^[\w-]{11}$/.test(video ?? '') || !/^[a-zA-Z0-9_-]{16,64}$/.test(session ?? '')) {
    status.textContent = 'Open this player from the Windows app.';
    return;
  }

  let player;
  let seq = 0;
  let ready = false;
  let blocked = false;
  let failed = false;
  let pendingSeek = null;
  let hasClock = false;
  let playTimer;
  const errors = {
    2: 'The video ID is invalid.',
    5: 'This YouTube video could not play here.',
    100: 'This YouTube video is unavailable or private.',
    101: 'The owner does not allow this video to play in an embed.',
    150: 'The owner does not allow this video to play in an embed.',
    153: 'YouTube did not accept the player identity.',
    1000: 'Could not load the YouTube player. Check your connection.',
    1001: 'This session only tracks the video link opened in Video Tagger.',
  };
  const send = fields => host.postMessage({ ...fields, video, session, seq: ++seq });
  const fail = rawCode => {
    if (failed) return;
    failed = true;
    clearTimeout(playTimer);
    const code = Object.hasOwn(errors, rawCode) ? rawCode : 1000;
    player?.destroy?.();
    document.querySelector('iframe')?.remove();
    status.textContent = errors[code];
    send({ type: 'error', code });
  };
  const visible = () => !blocked && document.visibilityState === 'visible' &&
    document.documentElement.clientWidth >= 200 && document.documentElement.clientHeight >= 240;
  const pauseIfHidden = () => { if (ready && !failed && !visible()) player.pauseVideo(); };
  document.addEventListener('visibilitychange', pauseIfHidden);
  window.addEventListener('resize', pauseIfHidden);
  window.addEventListener('pagehide', () => player?.destroy?.());
  host.addEventListener('message', ({ data }) => {
    if (!data || data.video !== video || data.session !== session || !ready || failed) return;
    if (data.type === 'visibility' && typeof data.visible === 'boolean') {
      blocked = !data.visible;
      pauseIfHidden();
    } else if (data.type === 'pause') {
      player.pauseVideo();
    } else if (data.type === 'seek' && visible() && Number.isSafeInteger(data.id) &&
        Number.isFinite(data.seconds) && data.seconds >= 0 && data.seconds <= player.getDuration() &&
        [0, 1, 2, 3].includes(player.getPlayerState())) {
      pendingSeek = { id: data.id, seconds: data.seconds, deadline: performance.now() + 3000 };
      player.seekTo(data.seconds, true);
    }
  });

  function snapshot() {
    if (!ready || failed) return;
    let reported;
    try { reported = new URL(player.getVideoUrl()).searchParams.get('v'); } catch { /* no confirmed identity */ }
    if (reported && reported !== video) { fail(1001); return; }
    const seconds = player.getCurrentTime();
    const duration = player.getDuration();
    const state = player.getPlayerState();
    if (!reported || !Number.isFinite(seconds) || !Number.isFinite(duration) || duration <= 0) {
      if (hasClock) fail(1001);
      return;
    }
    hasClock = true;
    let seek = null;
    if (pendingSeek) {
      if (performance.now() > pendingSeek.deadline) {
        pendingSeek = null;
      } else if (Math.abs(pendingSeek.seconds - seconds) < 0.5) {
        seek = pendingSeek.id;
        pendingSeek = null;
      }
    }
    send({ type: 'clock', seconds, duration, state, seek });
  }

  window.onYouTubeIframeAPIReady = () => {
    if (failed) return;
    const frame = document.createElement('iframe');
    frame.id = 'youtube-frame';
    frame.title = 'YouTube video player';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    frame.setAttribute('allow', 'encrypted-media');
    const src = new URL(`/embed/${video}`, 'https://www.youtube-nocookie.com');
    src.search = new URLSearchParams({ enablejsapi: '1', origin: location.origin, autoplay: '0', playsinline: '1', rel: '0' });
    frame.src = src.href;
    document.querySelector('#player').replaceWith(frame);
    player = new YT.Player(frame, { events: {
      onReady: () => {
        clearTimeout(playTimer);
        ready = true;
        status.textContent = 'Use the controls below to play or pause. Mark intervals in Video Tagger.';
        send({ type: 'ready' });
        snapshot();
      },
      onStateChange: () => { pauseIfHidden(); snapshot(); },
      onError: e => fail(e.data),
    } });
  };
  playTimer = setTimeout(() => fail(1000), 15000);
  const api = document.createElement('script');
  api.src = 'https://www.youtube.com/iframe_api';
  api.addEventListener('error', () => fail(1000));
  document.head.append(api);
  setInterval(snapshot, 150);
})();
