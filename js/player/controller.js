(function initializePlayerController(global) {
  if (!global) return;

  const root = global.VideoTagger = global.VideoTagger || {};
  const player = root.player = root.player || {};
  const MEDIA_MODE = player.constants?.MEDIA_MODE || { AUDIO: 'audio', VIDEO: 'video' };

  global.ytPlayer = global.ytPlayer || null;
  global.plyrInstance = global.plyrInstance || null;
  global.pendingYouTubeLoad = global.pendingYouTubeLoad || null;
  global._ytTimeInterval = global._ytTimeInterval || null;
  global._currentObjectUrl = global._currentObjectUrl || null;

  let videoElement;
  const SPEED_OPTIONS = [1, 1.5, 2, 3];
  let playbackSpeed = SPEED_OPTIONS.includes(Number(global.playbackSpeed))
    ? Number(global.playbackSpeed)
    : 1;
  global.playbackSpeed = playbackSpeed;

  function normalizeSpeed(value) {
    const numeric = Number(value);
    return SPEED_OPTIONS.includes(numeric) ? numeric : 1;
  }

  function syncSpeedPills(speed, available = SPEED_OPTIONS) {
    const { speedPills } = player.getMediaElements();
    if (!Array.isArray(speedPills)) return;
    speedPills.forEach(pill => {
      const pillSpeed = Number(pill?.dataset?.speed);
      const isActive = pillSpeed === speed;
      pill.disabled = !available.includes(pillSpeed);
      pill.classList.toggle('active', isActive);
      pill.setAttribute('aria-pressed', String(isActive));
    });
  }

  function availableYouTubeSpeeds() {
    const yt = global.ytPlayer;
    if (typeof yt?.setPlaybackRate !== 'function') return [];
    const available = yt.getAvailablePlaybackRates?.();
    return available?.length ? available : [1];
  }

  player.reflectYouTubeSpeed = speed => syncSpeedPills(speed, availableYouTubeSpeeds());

  function applyPlaybackSpeedInternal(speed) {
    playbackSpeed = normalizeSpeed(speed);
    global.playbackSpeed = playbackSpeed;

    const yt = global.ytPlayer;
    if (yt) {
      try {
        const available = availableYouTubeSpeeds();
        const [nearest] = [...available].sort((a, b) => Math.abs(a - playbackSpeed) - Math.abs(b - playbackSpeed));
        if (nearest !== undefined) yt.setPlaybackRate(nearest);
        syncSpeedPills(yt.getPlaybackRate?.() ?? nearest, available);
      } catch (error) {
        syncSpeedPills(null, []);
        console.warn('[video.js] Unable to apply YouTube playback speed', error);
      }
      return;
    }

    const { video } = player.getMediaElements();
    if (video) {
      try {
        video.playbackRate = playbackSpeed;
      } catch (err) {
        console.warn('[video.js] Failed to set HTML5 playbackRate', err);
      }
    }

    if (global.plyrInstance && typeof global.plyrInstance.speed !== 'undefined') {
      try {
        global.plyrInstance.speed = playbackSpeed;
      } catch (err) {
        console.warn('[video.js] Failed to set Plyr speed', err);
      }
    }

    syncSpeedPills(playbackSpeed);
  }

  function setupSpeedControls(elements) {
    const { speedPills } = elements;
    if (!Array.isArray(speedPills) || speedPills.length === 0) return;
    speedPills.forEach(pill => {
      pill.addEventListener('click', () => {
        const speed = Number(pill.dataset.speed);
        applyPlaybackSpeedInternal(speed);
      });
    });
    syncSpeedPills(playbackSpeed);
  }

  player.setPlaybackSpeed = applyPlaybackSpeedInternal;
  player.applyPlaybackSpeed = () => applyPlaybackSpeedInternal(playbackSpeed);
  global.applyPlaybackSpeed = player.applyPlaybackSpeed;

  function showPlayer() {
    const { player: playerContainer, timeline, html5Wrapper, youtubeContainer } = player.getMediaElements();
    const videoLoader = document.getElementById('video-loader') || document.getElementById('video-hero');
    const sidebar = document.getElementById('sidebar');
    const controlsRow = document.getElementById('controls-tag-row');
    const timelineContainer = document.getElementById('timeline-container');
    const body = document.body;
    if (body) {
      body.classList.add('player-active');
      body.classList.remove('sidecar-collapsed');
    }

    const controlsColumn = document.getElementById('controls-column');
    const controlsToggleBtn = document.getElementById('controls-collapse-btn');
    if (controlsColumn) {
      controlsColumn.classList.remove('controls-collapsed');
    }
    if (controlsToggleBtn) {
      controlsToggleBtn.setAttribute('aria-expanded', 'true');
      ui.setText(controlsToggleBtn, 'Collapse');
      ui.setAttr(controlsToggleBtn, 'aria-label', 'Collapse control panel');
    }

    if (videoLoader) videoLoader.style.display = 'none';
    if (playerContainer) playerContainer.style.display = 'block';
    if (timeline) timeline.style.display = 'block';
    if (sidebar) sidebar.style.display = 'flex';
    if (controlsRow) controlsRow.style.display = 'flex';
    if (timelineContainer) timelineContainer.style.display = '';

    const videoElement = player.getMediaElements().video;
    if (videoElement) {
      videoElement.style.display = global.ytPlayer ? 'none' : '';
    }
    if (html5Wrapper && !global.ytPlayer) {
      html5Wrapper.hidden = false;
    }
    if (youtubeContainer && !global.ytPlayer) {
      youtubeContainer.hidden = true;
    }

    if (global.ytPlayer) body.classList.add('youtube-mode');
    else body.classList.remove('youtube-mode');

    if (typeof player.applyMediaMode === 'function') {
      player.applyMediaMode();
    }
    if (typeof global.updateAudioModeToggle === 'function') {
      global.updateAudioModeToggle();
    }
    player.updateAudioControls('showPlayer');
    player.logPlayerLayout('showPlayer');
  }

  global.showPlayer = showPlayer;

  function attachAudioToggle() {
    const { audioToggleBtn } = player.getMediaElements();
    if (!audioToggleBtn) return;

    audioToggleBtn.addEventListener('click', () => {
      const playbackSource = global.ytPlayer
        ? 'youtube'
        : (global.plyrInstance ? 'plyr' : 'html5');
      console.debug('[video.js] audioToggleBtn click', { playbackSource });

      if (global.ytPlayer && global.ytPlayer.getPlayerState) {
        const state = global.ytPlayer.getPlayerState();
        const ytStates = (typeof global.YT !== 'undefined' && global.YT.PlayerState) ? global.YT.PlayerState : null;
        const playingValue = ytStates?.PLAYING ?? 1;
        if (state === playingValue) global.ytPlayer.pauseVideo();
        else global.ytPlayer.playVideo();
        player.updateAudioControls('toggle:youtube');
        return;
      }

      if (global.plyrInstance && typeof global.plyrInstance.play === 'function') {
        if (global.plyrInstance.paused) global.plyrInstance.play();
        else global.plyrInstance.pause();
        player.updateAudioControls('toggle:plyr');
      } else if (videoElement?.currentSrc && (videoElement.paused || videoElement.ended)) {
        const source = videoElement.currentSrc;
        videoElement.play().catch(error => {
          if (error.name === 'AbortError' || source !== global._currentObjectUrl ||
              source !== videoElement.currentSrc || videoElement.error) return;
          const message = document.getElementById('local-playback-error');
          ui.setText(message, 'Playback could not start. Try Play again or open another recording.');
        });
        player.updateAudioControls('toggle:video');
      } else if (videoElement?.currentSrc) {
        videoElement.pause();
        player.updateAudioControls('toggle:video');
      }
    });

    player.updateAudioControls('init:controls');
  }

  function watchLocalPlayback(videoElement) {
    if (videoElement) {
      const videoEventHandler = (event) => player.updateAudioControls(`video:${event.type}`);
      ['play', 'pause', 'timeupdate', 'loadedmetadata', 'durationchange', 'ended', 'emptied', 'seeking', 'seeked', 'canplay']
        .forEach(eventName => {
          videoElement.addEventListener(eventName, videoEventHandler);
        });
    }

    player.updateAudioControls('init:controls');
  }

  function attachAudioProgressHandlers(audioProgress, audioVolume) {
    if (!audioProgress && !audioVolume) return;

    if (audioProgress) {
      audioProgress.dataset.scrubbing = audioProgress.dataset.scrubbing || 'false';
    }
    let suppressChangeCommit = false;

    const markScrubbing = (state, context) => {
      if (!audioProgress) return;
      const nextState = state ? 'true' : 'false';
      if (audioProgress.dataset.scrubbing !== nextState) {
        console.debug('[video.js] seek:scrubState', { state: nextState, context });
      }
      audioProgress.dataset.scrubbing = nextState;
    };

    const commitSeek = (val, reason) => {
      const parsed = Number.parseFloat(val);
      if (!Number.isFinite(parsed)) return;

      const videoDuration = Number.isFinite(videoElement?.duration) ? videoElement.duration : null;
      const ytDuration = global.ytPlayer && typeof global.ytPlayer.getDuration === 'function'
        ? global.ytPlayer.getDuration()
        : null;
      const plyrDuration = global.plyrInstance && Number.isFinite(global.plyrInstance.duration)
        ? global.plyrInstance.duration
        : null;
      const dur = ytDuration || plyrDuration || videoDuration || 0;
      const target = Math.max(0, Math.min(parsed, dur > 0 ? dur : parsed));
      console.debug('[video.js] seek:commit', { target, dur, reason });

      if (global.ytPlayer && typeof global.ytPlayer.seekTo === 'function') {
        global.ytPlayer.seekTo(target, true);
      } else if (global.plyrInstance) {
        global.plyrInstance.currentTime = target;
      } else if (videoElement) {
        videoElement.currentTime = target;
      }
      player.updateAudioControls(`seek:${reason}`);
    };

    const finalizeScrub = (context) => {
      if (!audioProgress || audioProgress.dataset.scrubbing !== 'true') return;
      markScrubbing(false, context);
      if (!suppressChangeCommit || document.body.classList.contains('local-media-active')) {
        commitSeek(audioProgress.value, context);
      }
      suppressChangeCommit = false;
    };

    const cancelScrub = (context) => {
      if (audioProgress && audioProgress.dataset.scrubbing === 'true') {
        markScrubbing(false, context);
        player.updateAudioControls(`seek:${context}`);
      }
    };

    if (audioProgress) {
      audioProgress.addEventListener('input', () => {
        if (audioProgress.dataset.scrubbing === 'true') {
          suppressChangeCommit = true;
          player.updateAudioControls('seek:preview');
        }
      });
      audioProgress.addEventListener('change', () => {
        if (audioProgress.dataset.scrubbing === 'true') return;
        if (document.body.classList.contains('local-media-active') && Math.abs(videoElement.currentTime - Number(audioProgress.value)) < .001) return;
        commitSeek(audioProgress.value, 'change');
      });

      audioProgress.addEventListener('pointerdown', () => markScrubbing(true, 'pointerdown'));
      audioProgress.addEventListener('pointerup', () => finalizeScrub('pointerup'));
      audioProgress.addEventListener('pointercancel', () => cancelScrub('pointercancel'));
      audioProgress.addEventListener('mousedown', () => markScrubbing(true, 'mousedown'));
      audioProgress.addEventListener('mouseup', () => finalizeScrub('mouseup'));

      audioProgress.addEventListener('touchstart', () => markScrubbing(true, 'touchstart'), { passive: true });
      audioProgress.addEventListener('touchend', () => finalizeScrub('touchend'));
      audioProgress.addEventListener('touchcancel', () => cancelScrub('touchcancel'));

      audioProgress.addEventListener('blur', () => cancelScrub('blur'));
      audioProgress.addEventListener('mouseleave', () => cancelScrub('mouseleave'));
    }

    if (audioVolume) {
      const applyVolume = (value, reason) => {
        const vol = Number.parseFloat(value);
        if (!Number.isFinite(vol)) return;
        const clamped = Math.max(0, Math.min(100, vol));
        if (global.ytPlayer && typeof global.ytPlayer.setVolume === 'function') {
          global.ytPlayer.setVolume(clamped);
        } else if (global.plyrInstance) {
          global.plyrInstance.volume = clamped / 100;
        } else if (videoElement) {
          videoElement.volume = clamped / 100;
        }
        player.updateAudioControls(`volume:${reason}`);
      };

      audioVolume.addEventListener('input', () => applyVolume(audioVolume.value, 'input'));
      audioVolume.addEventListener('change', () => applyVolume(audioVolume.value, 'change'));
    }
  }

  player.releaseSource = () => {
    clearInterval(global._ytTimeInterval);
    global._ytTimeInterval = null;
    global.ytPlayer?.destroy?.();
    global.ytPlayer = null;
    global.plyrInstance?.destroy?.();
    global.plyrInstance = null;
    if (global._currentObjectUrl) {
      videoElement.pause();
      videoElement.removeAttribute('src');
      videoElement.load();
      URL.revokeObjectURL(global._currentObjectUrl);
      global._currentObjectUrl = null;
    }
    document.getElementById('local-playback-error')?.replaceChildren();
    document.body.classList.remove('youtube-mode', 'youtube-unavailable', 'desktop-youtube', 'desktop-youtube-ended', 'local-media-active');
  };

  player.prepareLocal = (file, signal) => new Promise((resolve, reject) => {
    // Decode in a detached, paused element. Adopt this exact decoder after confirmation.
    const candidate = videoElement.cloneNode(false);
    candidate.removeAttribute('style');
    candidate.preload = 'auto';
    const objectUrl = URL.createObjectURL(file);
    const clean = () => {
      candidate.removeAttribute('src');
      candidate.load();
      URL.revokeObjectURL(objectUrl);
    };
    const abort = () => { clean(); reject(signal.reason); };
    signal.addEventListener('abort', abort, {once:true});
    candidate.addEventListener('error', () => reject(new Error('Invalid media')), {once:true, signal});
    function recheck({reuse}) {
      if ((reuse && (videoElement !== candidate || global._currentObjectUrl !== objectUrl)) ||
          candidate.currentSrc !== objectUrl || candidate.src !== objectUrl || candidate.error ||
          candidate.readyState < candidate.HAVE_FUTURE_DATA) {
        throw new Error('This video could not be opened. Try another local video file.');
      }
    }
    function activate() {
      signal.removeEventListener('abort', abort);
      videoElement.replaceWith(candidate);
      videoElement = candidate;
      global._currentObjectUrl = objectUrl;
      watchLocalPlayback(candidate);
      const playbackError = document.getElementById('local-playback-error');
      candidate.addEventListener('playing', () => playbackError.replaceChildren());
      candidate.addEventListener('error', () => {
        if (candidate === videoElement && global._currentObjectUrl === objectUrl) {
          ui.setText(playbackError, 'Playback could not continue. Save your tags or open another recording.');
        }
      });
      document.body.classList.add('local-media-active');
      // Filenames are user data, even when they happen to spell a UI message.
      document.getElementById('bench-filename').replaceChildren(document.createTextNode(file.name));
      ui.setText(document.getElementById('bench-kind'), 'Local file');
      global.mediaMode = 'audio';
      global.showApp();
      showPlayer();
      player.applyPlaybackSpeed();
    }
    candidate.addEventListener('canplay', () => resolve({activate, recheck}), {once:true, signal});
    candidate.src = objectUrl;
    candidate.load();
  });

  function setupJumpToTime(jumpTimeInput, jumpTimeBtn) {
    if (!jumpTimeInput) return;

    const jumpToTime = () => {
      const inputVal = jumpTimeInput.value.trim();
      if (!inputVal) return;
      const parts = inputVal.split(':');
      let time = 0;
      if (parts.length === 3) {
        time = parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
      } else if (parts.length === 2) {
        time = parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
      } else {
        time = parseFloat(parts[0]);
      }
      if (Number.isNaN(time) || time < 0) return;

      const targetSource = global.ytPlayer ? 'youtube' : (global.plyrInstance ? 'plyr' : 'video');
      console.debug('[video.js] jumpToTime', { input: inputVal, seconds: time, targetSource });

      if (global.ytPlayer && typeof global.ytPlayer.seekTo === 'function') {
        if (global.ytPlayer.seekFromWorkspace) global.ytPlayer.seekFromWorkspace(time);
        else global.ytPlayer.seekTo(time, true);
        player.updateAudioControls('jumpToTime:youtube');
      } else if (global.plyrInstance) {
        global.plyrInstance.currentTime = time;
        global.plyrInstance.play();
        player.updateAudioControls('jumpToTime:plyr');
      } else if (videoElement?.duration && time <= videoElement.duration) {
        videoElement.currentTime = time;
        if (!document.body.classList.contains('local-media-active')) videoElement.focus();
        player.updateAudioControls('jumpToTime:video');
      }
    };

    if (jumpTimeBtn) jumpTimeBtn.addEventListener('click', jumpToTime);
    jumpTimeInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      jumpToTime();
    });
  }

  function setupTimelineHooks(videoElement) {
    if (!videoElement) return;
    videoElement.addEventListener('loadedmetadata', player.drawTimelineRuler);
    const timeline = player.getMediaElements().timeline;
    if (timeline && typeof ResizeObserver === 'function') {
      new ResizeObserver(() => player.drawTimelineRuler()).observe(timeline);
      return;
    }
    let resizeTimeout;
    global.addEventListener('resize', () => {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(player.drawTimelineRuler, 250);
    });
  }

  function initVideo() {
    console.log('[video.js] ===== initVideo() called =====');
    const elements = player.getMediaElements();
    videoElement = elements.video;

    console.log('[video.js] Video element:', videoElement);

    setupSpeedControls(elements);
    if (typeof player.applyPlaybackSpeed === 'function') {
      player.applyPlaybackSpeed();
    }

    attachAudioToggle();
    attachAudioProgressHandlers(elements.audioProgress, elements.audioVolume);
    setupJumpToTime(document.getElementById('jump-time-input'), document.getElementById('jump-time-btn'));
    setupTimelineHooks(videoElement);
  }

  global.initVideo = initVideo;
})(typeof window !== 'undefined' ? window : undefined);
