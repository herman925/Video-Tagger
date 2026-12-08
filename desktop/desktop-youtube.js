(() => {
  'use strict';
  const parseLink = input => {
    try {
      const url = new URL(input.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname);
      const embed = ['youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(url.hostname);
      const id = youtube && url.pathname === '/watch'
        ? (url.searchParams.getAll('v').length === 1 ? url.searchParams.get('v') : null)
        : url.hostname === 'youtu.be' ? /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1]
        : youtube ? /^\/(?:embed|shorts)\/([\w-]{11})\/?$/.exec(url.pathname)?.[1]
        : embed ? /^\/embed\/([\w-]{11})\/?$/.exec(url.pathname)?.[1] : null;
      return /^[\w-]{11}$/.test(id ?? '') ? id : null;
    } catch { return null; }
  };
  // The native child is not part of the DOM stacking order. Show it only when
  // the whole reserved surface fits and belongs to the workbench hit test.
  function measureFrame(rect, viewport, hit) {
    const { left, top, right, bottom } = rect;
    const { width, height, scale, visible } = viewport;
    if (!visible || ![left, top, right, bottom, width, height, scale].every(Number.isFinite) ||
        scale <= 0 || left < 0 || top < 0 || right > width || bottom > height ||
        right - left < 240 || bottom - top < 300) return null;
    for (const x of [left + 1, (left + right) / 2, right - 1]) {
      for (const y of [top + 1, (top + bottom) / 2, bottom - 1]) if (!hit(x, y)) return null;
    }
    return { left, top, right, bottom, scale };
  }
  window.videoTaggerDesktopYouTube = Object.freeze({ parseLink, measureFrame });
  if (typeof document === 'undefined') return;

  const invoke = window.__TAURI__.core.invoke;
  const byId = id => document.getElementById(id);
  const show = (key, values) => ui.setText(byId('desktop-youtube-status'), key, values);
  const tagInputs = () => ['start-tag-btn', 'end-tag-btn', 'tag-remarks-input']
    .map(byId).filter(Boolean);
  let active = null;
  let opening = false;
  let openingAttempt = 0;

  function finish(s, message, close = true, values) {
    if (active !== s) return;
    stopObserving(s);
    active = null;
    ui.setText(byId('desktop-youtube-frame-note'), 'YouTube is not playing.');
    s.ended = true;
    s.state = 2;
    document.body.classList.add('desktop-youtube-ended');
    tagInputs().forEach(button => { button.disabled = true; });
    document.querySelectorAll('.session-language-pill').forEach(button => { button.disabled = true; });
    show(message, values);
    if (close) void invoke('youtube_close', { session: s.session }).catch(() => {});
  }

  const frame = () => byId('desktop-youtube-frame');
  const overlay = '.modal:not([hidden]), dialog[open], [popover]:popover-open, #timeline-context-menu';
  const frameObserver = new ResizeObserver(() => refreshGeometry());
  const overlayObserver = new MutationObserver(() => {
    const obstructed = Boolean(document.querySelector(overlay));
    if (active && obstructed !== active.obstructed) {
      active.obstructed = obstructed;
      refreshGeometry();
    }
  });
  function refreshGeometry() {
    if (active) void poll(active);
  }
  function observeFrame(s) {
    const options = { signal: s.events.signal };
    frameObserver.observe(frame());
    overlayObserver.observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['hidden', 'open', 'popover'] });
    for (const event of ['scroll', 'resize', 'focus', 'blur']) {
      window.addEventListener(event, refreshGeometry, { ...options, capture: true, passive: true });
    }
    for (const event of ['visibilitychange', 'toggle']) document.addEventListener(event, refreshGeometry, { ...options, capture: true });
    window.visualViewport?.addEventListener('resize', refreshGeometry, options);
    window.visualViewport?.addEventListener('scroll', refreshGeometry, options);
  }
  function stopObserving(s) {
    clearInterval(s.timer);
    s.events.abort();
    frameObserver.disconnect();
    overlayObserver.disconnect();
  }
  function currentFrame() {
    const slot = frame();
    const root = document.documentElement;
    const zoom = window.visualViewport;
    const visible = document.visibilityState === 'visible' && !document.querySelector(overlay) &&
      (!zoom || (zoom.scale === 1 && zoom.offsetLeft === 0 && zoom.offsetTop === 0));
    return measureFrame(slot.getBoundingClientRect(), {
      width: root.clientWidth, height: root.clientHeight, scale: window.devicePixelRatio, visible,
    }, (x, y) => slot.contains(document.elementFromPoint(x, y)));
  }

  function requestSeek(s, seconds) {
    s.pending = ++s.counter;
    s.seekDeadline = performance.now() + 3500;
    command(s, { type: 'seek', seconds, id: s.pending });
  }

  async function poll(s) {
    if (active !== s || s.polling) return;
    s.polling = true;
    try {
      const rect = currentFrame();
      const result = await invoke('youtube_snapshot', { session: s.session, frame: rect });
      if (active !== s) return;
      if (result.failure) {
        finish(s, '{failure} Use Home to try another link or open a local file.', false, () => ({ failure: ui.message(result.failure) }));
        return;
      }
      s.visible = result.visible;
      const note = byId('desktop-youtube-frame-note');
      const instruction = rect ? 'Waiting for the YouTube player…' : 'Keep the full video frame visible to play YouTube.';
      if (!s.visible) ui.setText(note, instruction);
      const hadDuration = s.duration > 0;
      Object.assign(s, { seconds: result.seconds, duration: result.duration, state: result.state });
      if (result.seek === s.pending) s.pending = null;
      if (s.workspaceSeek) {
        const { seconds, deadline } = s.workspaceSeek;
        if (performance.now() > deadline) {
          s.workspaceSeek = null;
          show('Keep the full video frame visible, then try seeking again.');
        } else if (rect && s.visible && currentFrame()) {
          s.workspaceSeek = null;
          requestSeek(s, seconds);
        }
      }
      if (s.pending && performance.now() > s.seekDeadline) {
        s.pending = null;
        show('YouTube did not confirm the seek. Check the position in the video frame.');
      }
      if (!hadDuration && s.duration > 0) {
        syncLanguage();
        window.VideoTagger.core.suggestRecordingId('youtube', s.video);
        byId('start-tag-btn').disabled = false;
        if (byId('tag-remarks-input')) byId('tag-remarks-input').disabled = false;
        document.querySelectorAll('.session-language-pill').forEach(button => {
          button.disabled = false;
          button.removeAttribute('aria-disabled');
        });
        window.VideoTagger.player.drawTimelineRuler?.();
      }
      window.VideoTagger.player.updateAudioControls('desktop-youtube');
    } catch {
      finish(s, 'YouTube player disconnected. Your tags are still here. Use Home to open media.');
    } finally { s.polling = false; }
  }

  function command(s, action) {
    if (active !== s) return;
    void invoke('youtube_control', { session: s.session, action }).catch(error => {
      if (active === s) show('{reason}', () => ({ reason: ui.errorMessage(typeof error === 'string' ? error : 'The YouTube player did not respond.') }));
    });
  }

  function syncLanguage() {
    const session = active;
    const locale = document.documentElement.lang;
    if (!session || session.languagePending || locale === session.language) return;
    session.languagePending = true;
    void invoke('youtube_control', { session: session.session, action: { type: 'locale', locale } })
      .then(() => { session.language = locale; })
      .catch(() => { /* Retry when the child first reports a playback clock. */ })
      .finally(() => {
        session.languagePending = false;
        if (active === session && document.documentElement.lang !== locale) syncLanguage();
      });
  }
  document.addEventListener('interface-language-change', syncLanguage);

  document.addEventListener('DOMContentLoaded', () => {
    byId('desktop-youtube-form').addEventListener('submit', async event => {
      event.preventDefault();
      if (opening || active) return;
      const input = byId('desktop-youtube-url');
      const video = parseLink(input.value);
      if (!video) { ui.setText(byId('desktop-youtube-open-status'), 'Enter an HTTPS link to one YouTube video.'); return; }
      opening = true;
      const attempt = ++openingAttempt;
      const button = byId('desktop-youtube-open');
      const local = byId('local-video-input');
      button.disabled = local.disabled = true;
      ui.setText(byId('desktop-youtube-open-status'), 'Opening YouTube…');
      try {
        const language = document.documentElement.lang;
        const session = await invoke('youtube_open', { video, locale: language });
        if (attempt !== openingAttempt) {
          await invoke('youtube_close', { session });
          return;
        }
        const s = { session, video, language, seconds: 0, duration: 0, state: -1, ended: false, counter: 0, visible: false, events: new AbortController() };
        document.dispatchEvent(new CustomEvent('video-tagger:clear-session-request', { detail: { reason: 'desktop-youtube' } }));
        byId('video').pause();
        active = s;
        window.mediaMode = 'video';
        window.currentVideoSource = `https://www.youtube.com/watch?v=${video}`;
        window.ytPlayer = {
          getCurrentTime: () => s.seconds, getDuration: () => s.duration,
          getPlayerState: () => s.state,
          pauseVideo: () => command(s, { type: 'pause' }),
          playVideo: () => show('Play using the official controls in the video frame.'),
          seekTo(seconds) {
            if (active !== s || !s.visible || !currentFrame() || !Number.isFinite(seconds) || seconds < 0 || seconds > s.duration) return;
            s.workspaceSeek = null;
            requestSeek(s, seconds);
          },
          seekFromWorkspace(seconds) {
            if (active !== s || !Number.isFinite(seconds) || seconds < 0 || seconds > s.duration) return;
            if (s.visible && currentFrame()) {
              this.seekTo(seconds);
              return;
            }
            // Review and timeline can now be below the fold. Return to the frame
            // for this explicit seek, then wait for native visibility to confirm it.
            s.workspaceSeek = { seconds, deadline: performance.now() + 1500 };
            frame().focus({ preventScroll: true });
            window.scrollTo(0, window.scrollY + frame().getBoundingClientRect().top - 4);
            refreshGeometry();
            return true;
          },
          destroy() {
            if (active === s) {
              stopObserving(s);
              active = null;
              void invoke('youtube_close', { session }).catch(() => {});
            }
            document.body.classList.remove('desktop-youtube', 'desktop-youtube-ended');
          },
        };
        document.body.classList.add('desktop-youtube');
        ui.setText(byId('bench-filename'), 'YouTube video');
        byId('bench-kind').textContent = 'YouTube';
        window.showApp();
        window.showPlayer();
        show('Play or pause in the video frame. Keep it visible while you mark intervals.');
        observeFrame(s);
        s.timer = setInterval(() => poll(s), 120);
        void poll(s);
      } catch (error) {
        if (attempt === openingAttempt) ui.setText(byId('desktop-youtube-open-status'), '{reason}', () => ({
          reason: ui.errorMessage(typeof error === 'string' ? error : 'The YouTube player could not open.'),
        }));
      } finally {
        opening = false;
        button.disabled = local.disabled = false;
      }
    });
    document.querySelectorAll('[data-home-trigger]').forEach(button => button.addEventListener('click', () => {
      ++openingAttempt;
      byId('desktop-youtube-open-status').replaceChildren();
    }));
    document.addEventListener('click', event => {
      if (active && (!active.visible || !currentFrame() || active.pending || active.workspaceSeek) && event.target.closest('#start-tag-btn, #end-tag-btn')) {
        event.stopImmediatePropagation();
        show(active.pending || active.workspaceSeek ? 'Wait for YouTube to confirm the seek before marking.' : 'Keep the full video frame visible before marking.');
      }
    }, true);
  });
})();
