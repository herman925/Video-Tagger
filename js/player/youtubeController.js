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
      let poll;
      const deadline = setTimeout(() => reject(new Error(errorKey)), 20000);
      const clean = () => {
        clearTimeout(deadline);
        clearInterval(poll);
        candidate?.destroy?.();
        slot.remove();
      };
      const abort = () => { clean(); reject(signal.reason); };
      signal.addEventListener('abort', abort, {once:true});

      function checkReady() {
        if (!ready || active || signal.aborted) return;
        if (!(candidate.getDuration() > 0) || ![0, 1, 2, 5].includes(candidate.getPlayerState())) return;
        resolve(() => {
          signal.removeEventListener('abort', abort);
          clearInterval(poll);
          clearTimeout(deadline);
          active = true;
          slot.classList.remove('source-preview-slot');
          // Keep the iframe mounted while moving from the opener to the workspace.
          window.ytPlayer = candidate;
          const destroy = candidate.destroy.bind(candidate);
          candidate.destroy = () => { destroy(); slot.remove(); };
          window.mediaMode = 'video';
          container.hidden = false;
          document.getElementById('html5-wrapper').hidden = true;
          document.body.classList.add('youtube-mode');
          ui.setText(document.getElementById('bench-filename'), 'YouTube video');
          ui.setText(document.getElementById('bench-kind'), 'YouTube');
          window.showApp();
          window.showPlayer();
          player.applyPlaybackSpeed();
          window._ytTimeInterval = setInterval(() => player.updateAudioControls('youtube:clock'), 250);
        });
      }
      try {
        candidate = new YT.Player(mount, {
          width:'100%', height:'100%', videoId, host:'https://www.youtube-nocookie.com',
          playerVars:{hl:document.documentElement.lang, origin:location.origin, playsinline:1, controls:1, rel:0},
          events:{
            onReady() {
              if (signal.aborted) return;
              ready = true;
              slot.scrollIntoView({block:'nearest'});
              clearTimeout(deadline);
              ui.setText(document.getElementById('youtube-open-status'), 'Play the video to finish opening the recording.');
              checkReady();
            },
            onPlaybackRateChange(event) {
              if (active && window.ytPlayer === candidate) player.reflectYouTubeSpeed?.(event.data);
            },
            onStateChange() {
              if (active && window.ytPlayer === candidate) player.updateAudioControls('youtube:state');
              else checkReady();
            },
            onError(event) {
              if (signal.aborted) return;
              const reason = ({100:'The video is unavailable or private.', 101:'The owner does not allow this video to be embedded.', 150:'The owner does not allow this video to be embedded.'})[event.data] || errorKey;
              if (active && window.ytPlayer === candidate) {
                document.body.classList.add('youtube-unavailable');
                ui.setText(document.getElementById('local-playback-error'), reason);
                document.getElementById('start-tag-btn').disabled = true;
                document.getElementById('end-tag-btn').disabled = true;
              } else reject(new Error(reason));
            },
          },
        });
        poll = setInterval(checkReady, 150);
      } catch { reject(new Error(errorKey)); }
    });
  };
})();
