(() => {
  const player = window.VideoTagger.player;
  let apiLoad;

  function loadAPI() {
    if (window.YT?.Player) return Promise.resolve();
    if (apiLoad) return apiLoad;
    apiLoad = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const failed = () => {
        clearTimeout(deadline);
        script.remove();
        apiLoad = null;
        reject(new Error('Could not load the YouTube player. Check your connection.'));
      };
      const deadline = setTimeout(failed, 15000);
      window.onYouTubeIframeAPIReady = () => { clearTimeout(deadline); resolve(); };
      script.onerror = failed;
      script.src = 'https://www.youtube.com/iframe_api';
      document.head.append(script);
    });
    return apiLoad;
  }

  player.prepareYouTube = async (videoId, signal) => {
    await loadAPI();
    signal.throwIfAborted();
    const container = document.getElementById('youtube-container');
    const slot = document.createElement('div');
    slot.className = 'source-preview-slot';
    const mount = document.createElement('div');
    slot.append(mount);
    container.append(slot);
    const errorKey = 'YouTube could not play this video here.';
    return new Promise((resolve, reject) => {
      let candidate;
      let active = false;
      let ready = false;
      let holdingPreview = false;
      let poll;
      let destroyPlayer;
      let disposed = false;
      let failure;
      const changedVideo = 'The player changed to a different video. The session was stopped.';
      const deadline = setTimeout(() => fail(errorKey), 20000);
      function clean() {
        if (disposed) return;
        disposed = true;
        clearTimeout(deadline);
        clearInterval(poll);
        signal.removeEventListener('abort', abort);
        document.removeEventListener('visibilitychange', checkPlayback);
        destroyPlayer?.();
        slot.remove();
      }
      function abort() { clean(); reject(signal.reason); }
      function fail(reason) {
        if (disposed) return;
        failure = new Error(reason);
        if (active && window.ytPlayer === candidate) {
          window.ytPlayer = null;
          document.body.classList.add('youtube-unavailable');
          ui.setText(document.getElementById('local-playback-error'), reason);
          document.getElementById('start-tag-btn').disabled = true;
          document.getElementById('end-tag-btn').disabled = true;
        }
        clean();
        reject(failure);
      }
      function reportedId() {
        // The IFrame API may return an HTTP watch URL for an HTTPS embed.
        try { return parseYouTubeLink(candidate.getVideoUrl().replace(/^http:/i, 'https:')); }
        catch { return null; }
      }
      function isCurrentRecording() {
        if (disposed) return false;
        const id = reportedId();
        if (id === videoId) return true;
        if (id || active) fail(changedVideo);
        return false;
      }
      function playable() {
        return isCurrentRecording() && playableYouTubeClock(candidate.getCurrentTime(),
          candidate.getDuration(), candidate.getPlayerState());
      }
      async function recheck({reuse, pausePreview}) {
        if (reuse && window.ytPlayer !== candidate) throw failure || new Error(errorKey);
        if (pausePreview && playable()) {
          holdingPreview = true;
          if (candidate.getPlayerState() === 1) {
            candidate.pauseVideo();
            // Keep the preview on screen until the iframe acknowledges the pause.
            const until = performance.now() + 2000;
            while (!disposed && [1, 3].includes(candidate.getPlayerState())) {
              if (performance.now() >= until) throw new Error(errorKey);
              await new Promise(resolve => setTimeout(resolve, 50));
            }
          }
        }
        if (!playable()) throw failure || new Error(errorKey);
      }
      function activate() {
        signal.removeEventListener('abort', abort);
        holdingPreview = false;
        active = true;
        slot.classList.remove('source-preview-slot');
        window.ytPlayer = candidate;
        candidate.isCurrentRecording = isCurrentRecording;
        candidate.destroy = clean;
        window.mediaMode = 'video';
        container.hidden = false;
        document.getElementById('html5-wrapper').hidden = true;
        document.body.classList.add('youtube-mode');
        ui.setText(document.getElementById('bench-filename'), 'YouTube video');
        ui.setText(document.getElementById('bench-kind'), 'YouTube');
        window.showApp();
        window.showPlayer();
        player.applyPlaybackSpeed();
      }
      function checkPlayback(event) {
        if (!ready || disposed) return;
        const hidden = holdingPreview || document.hidden || (active && document.body.classList.contains('source-selecting'));
        if (hidden && ([1, 3].includes(event?.data) || [1, 3].includes(candidate.getPlayerState()))) {
          candidate.pauseVideo();
        }
        if (active) {
          if (isCurrentRecording()) player.updateAudioControls('youtube:clock');
        } else if (playable()) resolve({activate, recheck});
      }
      signal.addEventListener('abort', abort, {once:true});
      document.addEventListener('visibilitychange', checkPlayback);
      try {
        candidate = new YT.Player(mount, {
          width:'100%', height:'100%', videoId, host:'https://www.youtube-nocookie.com',
          playerVars:{hl:document.documentElement.lang, origin:location.origin, playsinline:1, controls:1, rel:0},
          events:{
            onReady() {
              if (disposed) return;
              ready = true;
              slot.scrollIntoView({block:'nearest'});
              clearTimeout(deadline);
              ui.setText(document.getElementById('youtube-open-status'), 'Play the video to finish opening the recording.');
              checkPlayback();
            },
            onPlaybackRateChange(event) {
              if (active && window.ytPlayer === candidate) player.reflectYouTubeSpeed?.(event.data);
            },
            onStateChange: checkPlayback,
            onError(event) {
              if (disposed) return;
              const id = reportedId();
              const reason = ({100:'The video is unavailable or private.', 101:'The owner does not allow this video to be embedded.', 150:'The owner does not allow this video to be embedded.'})[event.data] || errorKey;
              fail(id && id !== videoId ? changedVideo : reason);
            },
          },
        });
        destroyPlayer = candidate.destroy.bind(candidate);
        poll = setInterval(checkPlayback, 150);
      } catch { fail(errorKey); }
    });
  };
})();
