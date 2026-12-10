// The opener owns one pending selection. Only a ready source can replace the workbench.
function parseYouTubeLink(input) {
  try {
    const url = new URL(input);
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
}

function playableYouTubeClock(seconds, duration, state) {
  return Number.isFinite(duration) && duration > 0 && Number.isFinite(seconds) &&
    seconds >= 0 && seconds <= duration && [0, 1, 2, 5].includes(state);
}

function recordingClockAvailable() {
  return !document.body.matches('.desktop-youtube-ended,.youtube-unavailable') &&
    (window.ytPlayer?.isCurrentRecording?.() ?? true);
}

function initSourceOpener() {
  const {core, player} = window.VideoTagger;
  const byId = id => document.getElementById(id);
  const desktop = window.videoTaggerDesktopYouTube;
  const savedVideoId = source => parseYouTubeLink(source.replace(/^http:/i, 'https:'));
  const local = byId('local-video-input');
  const json = byId('session-file-input');
  const form = byId('youtube-form') || byId('desktop-youtube-form');
  const url = form.querySelector('input');
  const youtubeStatus = form.querySelector('[role=status]');
  const cancel = byId('cancel-source');
  const match = byId('source-match');
  const localError = byId('local-media-error');
  let request;
  let pendingSession;
  let returnFocus;
  let active;
  let resumePlayback;

  function stopRequest() {
    request?.abort();
    request = null;
    document.body.classList.remove('source-preview');
  }
  function begin() {
    stopRequest();
    localError.replaceChildren();
    youtubeStatus.replaceChildren();
    youtubeStatus.removeAttribute('data-error');
    match.removeAttribute('data-error');
    request = new AbortController();
    return request.signal;
  }
  function expose() {
    if (!document.body.classList.contains('source-selecting')) {
      returnFocus = document.activeElement;
      document.body.classList.add('source-selecting');
      resumePlayback = null;
      if (active?.kind === 'youtube') {
        const yt = window.ytPlayer;
        if (!desktop && yt?.getPlayerState?.() === 1) resumePlayback = () => {
          if (yt === window.ytPlayer && recordingClockAvailable()) yt.playVideo?.();
        };
        yt?.pauseVideo?.();
      } else {
        const video = byId('video');
        if (!video.paused) resumePlayback = () => video.play().catch(() => {});
        video.pause();
      }
    }
    cancel.hidden = false;
  }
  function leave(committed = false) {
    stopRequest();
    pendingSession = null;
    document.body.classList.remove('source-selecting');
    cancel.hidden = true;
    match.replaceChildren();
    localError.replaceChildren();
    youtubeStatus.replaceChildren();
    const focus = committed ? (document.body.classList.contains('desktop-youtube') ? byId('desktop-youtube-frame') : byId('play-pause-btn')) : returnFocus;
    (focus?.getClientRects().length ? focus : active ? byId('vid-input') : local).focus({preventScroll:true});
    if (!committed) resumePlayback?.();
    resumePlayback = null;
    returnFocus = null;
  }
  async function commit({kind, name, activate, recheck}) {
    const signal = request.signal;
    const needsConfirmation = active && (hasUnsavedChanges || window.hasIntervalDraft?.());
    const check = {reuse: !activate, pausePreview: Boolean(activate && needsConfirmation)};
    await recheck(check);
    signal.throwIfAborted();
    // Pending tag writes can select a draft while readiness is being checked.
    if (active && (hasUnsavedChanges || window.hasIntervalDraft?.())) {
      const confirmed = window.confirm(ui.message('Replace this session and discard unsaved changes and the interval draft?'));
      signal.throwIfAborted();
      if (!confirmed) { leave(); return; }
      // A native confirmation can run a nested event loop while the provider fails.
      await recheck(check);
      signal.throwIfAborted();
    }
    if (activate) {
      player.releaseSource();
      activate();
      active = {kind, name, recheck};
    }
    window.currentVideoSource = pendingSession?.source || active.name;
    window.sessionScoreScale = pendingSession?.scoreScale;
    document.dispatchEvent(new CustomEvent('video-tagger:session-cleared', {detail:{reason:'source-ready'}}));
    window._timelineTags = pendingSession?.tags || [];
    core.resetRecordingId();
    byId('vid-input').value = window.currentVID = '';
    if (pendingSession) {
      byId('vid-input').value = window.currentVID = pendingSession.vid;
      core.keepRecordingId();
    } else core.suggestRecordingId(kind, kind === 'local' ? name : parseYouTubeLink(name));
    window.renderTagList();
    window.updateTimelineMarkers(window._timelineTags);
    window.updateTagSummary();
    player.drawTimelineRuler?.();
    for (const node of [byId('start-tag-btn'), byId('tag-remarks-input'), ...document.querySelectorAll('.session-language-pill')]) {
      node.disabled = false;
      node.removeAttribute('aria-disabled');
    }
    byId('end-tag-btn').disabled = true;
    ui.setText(byId('session-save-status'), pendingSession ? 'Session loaded!' : '');
    window.markSaved(pendingSession ? 'Saved' : 'New session');
    if (pendingSession) void core.rememberSession(pendingSession.filename, pendingSession.handle);
    request = null; // Transfer ownership of the prepared media to the workbench.
    leave(true);
  }

  const cancelSelection = () => leave();
  cancel.addEventListener('click', cancelSelection);
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.key !== 'Escape' || cancel.hidden || !byId('video-hero').contains(e.target)) return;
    e.preventDefault();
    leave();
  });
  core.openSource = kind => {
    if (!['local', 'youtube', 'session'].includes(kind)) return;
    begin();
    pendingSession = null;
    match.replaceChildren();
    if (!byId('video-hero').contains(document.activeElement)) returnFocus = document.activeElement;
    expose();
    const target = {local, youtube:url, session:json}[kind];
    target.focus();
    if (target !== url) target.click();
  };
  byId('load-btn')?.addEventListener('click', () => core.openSource('session'));
  for (const input of [local, json]) input.addEventListener('cancel', cancelSelection);

  async function openYouTube(name) {
    const signal = begin();
    expose();
    const video = parseYouTubeLink(name);
    if (!video) {
      youtubeStatus.setAttribute('data-error', '');
      ui.setText(youtubeStatus, 'Enter an HTTPS link to one YouTube video.');
      url.focus();
      return;
    }
    if (pendingSession?.source && savedVideoId(pendingSession.source) !== video) {
      youtubeStatus.setAttribute('data-error', '');
      ui.setText(youtubeStatus, 'Choose the recording named in the session.');
      return;
    }
    document.body.classList.add('source-preview');
    ui.setText(youtubeStatus, 'Opening YouTube…');
    try {
      const prepared = await player.prepareYouTube(video, signal);
      if (!signal.aborted) await commit({kind:'youtube', name, ...prepared});
    } catch (err) {
      if (signal.aborted) return;
      stopRequest();
      youtubeStatus.setAttribute('data-error', '');
      ui.setText(youtubeStatus, '{reason}', () => ({reason: ui.errorMessage(err.message)}));
      url.focus();
    }
  }
  form.addEventListener('submit', e => { e.preventDefault(); void openYouTube(url.value.trim()); });

  const basename = name => name.split(/[\\/]/).pop();
  async function openLocal(file) {
    if (!file) { leave(); return; }
    const signal = begin();
    expose();
    if (pendingSession?.source && (savedVideoId(pendingSession.source) || file.name !== basename(pendingSession.source))) {
      ui.setText(localError, 'Choose the recording named in the session.');
      return;
    }
    try {
      const prepared = await player.prepareLocal(file, signal);
      if (!signal.aborted) await commit({kind:'local', name:file.name, ...prepared});
    } catch (err) {
      if (signal.aborted) return;
      stopRequest();
      ui.setText(localError, 'This video could not be opened. Try another local video file.');
      local.focus();
    }
  }
  local.addEventListener('change', () => {
    const file = local.files[0];
    local.value = '';
    void openLocal(file);
  });
  const dropzone = byId('local-dropzone');
  // Prevent the browser's default file navigation from replacing unsaved work.
  for (const type of ['dragover', 'drop']) document.addEventListener(type, event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    const inside = dropzone.contains(event.target) && dropzone.getClientRects().length > 0;
    if (type === 'dragover') {
      event.dataTransfer.dropEffect = inside ? 'copy' : 'none';
      dropzone.classList.toggle('opener-dragging', inside);
      return;
    }
    dropzone.classList.remove('opener-dragging');
    if (!inside) return;
    if (event.dataTransfer.files.length !== 1) {
      begin();
      ui.setText(localError, 'Drop one local video or audio file at a time.');
      return;
    }
    void openLocal(event.dataTransfer.files[0]);
  });
  dropzone.addEventListener('dragleave', e => {
    if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('opener-dragging');
  });
  function matchesActiveSource(source, videoId) {
    if (!source || !active) return false;
    if (active.kind === 'local') return !videoId && basename(source) === active.name;
    return videoId === parseYouTubeLink(active.name);
  }
  async function openSessionFile(file, signal, handle) {
    try {
      const data = parseSession(await file.text());
      if (signal.aborted) return;
      const id = savedVideoId(data.source);
      if (!id && /^https?:\/\//i.test(data.source)) throw new Error('Invalid YouTube URL.');
      pendingSession = {...data, filename:file.name, handle};
      if (matchesActiveSource(data.source, id)) {
        await commit(active);
      } else if (id) {
        // Old web sessions can contain http links. Reconnect to the official HTTPS URL.
        url.value = 'https://www.youtube.com/watch?v=' + id;
        await openYouTube(url.value);
      } else {
        ui.setText(match, data.source ? 'Choose the matching local file: {name}' : 'Choose the original recording to resume this session.', {name:basename(data.source)});
        local.focus();
      }
    } catch (err) {
      if (signal.aborted) return;
      match.setAttribute('data-error', '');
      ui.setText(match, 'Failed to load session: {reason}', () => ({reason:ui.message(err instanceof SyntaxError ? 'Invalid session file.' : err.message)}));
      json.focus();
    }
  }
  function beginResume() {
    const signal = begin();
    expose();
    pendingSession = null;
    match.replaceChildren();
    return signal;
  }
  // Keep the ordinary input for the desktop build and browsers without a usable grant picker.
  let useFileInput = Boolean(desktop);
  json.addEventListener('click', async event => {
    if (useFileInput || typeof window.showOpenFilePicker !== 'function') return;
    event.preventDefault();
    const signal = begin();
    expose();
    pendingSession = null;
    let handle;
    try {
      [handle] = await window.showOpenFilePicker({
        types: [{description:ui.message('Video Tagger session'), accept:{'application/json':['.json']}}],
      });
      if (signal.aborted) return;
      const file = await handle.getFile();
      if (signal.aborted) return;
      match.replaceChildren();
      await openSessionFile(file, signal, handle);
    } catch (error) {
      if (signal.aborted) return;
      if (error.name === 'AbortError') { leave(); return; }
      if (!handle && ['SecurityError','NotAllowedError','NotSupportedError'].includes(error.name)) {
        useFileInput = true;
        json.focus();
        if (navigator.userActivation?.isActive) json.click();
        return;
      }
      match.setAttribute('data-error', '');
      ui.setText(match, 'Failed to load session: {reason}', () => ({reason:ui.errorMessage(error.message)}));
      json.focus();
    }
  });
  json.addEventListener('change', () => {
    const file = json.files[0];
    json.value = '';
    if (!file) { leave(); return; }
    void openSessionFile(file, beginResume());
  });
  core.rememberSession = initRecentSessions(async ({name, handle}) => {
    const signal = beginResume();
    if (handle) {
      let file;
      try {
        if (await handle.queryPermission({mode:'read'}) === 'granted' && !signal.aborted) {
          file = await handle.getFile();
        }
      } catch { /* The user may have moved the file or revoked access. */ }
      if (signal.aborted) return;
      if (file) { await openSessionFile(file, signal, handle); return; }
    }
    ui.setText(match, 'Choose {name} to resume this session.', {name});
    json.focus();
    // A filename is a hint, never a path or a grant. After an asynchronous
    // permission check the Browse control supplies a fresh user gesture.
    if (!handle) json.click();
  });
}
