// Keyboard shortcuts for Video Tagger (requirements.md compliant)
function showShortcutTooltip(message) {
  let tooltip = document.getElementById('shortcut-tooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.id = 'shortcut-tooltip';
    tooltip.style.position = 'fixed';
    tooltip.style.bottom = '40px';
    tooltip.style.left = '50%';
    tooltip.style.transform = 'translateX(-50%)';
    tooltip.style.background = 'rgba(40,40,40,0.95)';
    tooltip.style.color = '#fff';
    tooltip.style.padding = '10px 24px';
    tooltip.style.borderRadius = '8px';
    tooltip.style.fontSize = '1.1em';
    tooltip.style.zIndex = 9999;
    tooltip.style.boxShadow = '0 2px 8px rgba(0,0,0,0.2)';
    document.body.appendChild(tooltip);
  }
  ui.setText(tooltip, message);
  tooltip.style.display = 'block';
  clearTimeout(tooltip._timeout);
  tooltip._timeout = setTimeout(() => {
    tooltip.style.display = 'none';
  }, 1500);
}

function isEditingTagOrInput() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  // Exclude all input fields, textareas, selects, and contenteditable elements
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable
  );
}

function initShortcuts() {
  // Helper to get current player and seek
  function seekMedia(delta) {
    const video = document.getElementById('video');
    if (window.ytPlayer && typeof window.ytPlayer.seekTo === 'function') {
      // YouTube player
      const current = window.ytPlayer.getCurrentTime();
      const duration = window.ytPlayer.getDuration();
      const newTime = Math.max(0, Math.min(duration, current + delta));
      window.ytPlayer.seekTo(newTime, true);
    } else if (video && video.currentTime !== undefined) {
      // HTML5 video
      video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + delta));
    }
  }

  // Let focused widgets handle their own keys before global shortcuts.
  document.addEventListener('keydown', (e) => {
    // Some IMEs report keyCode 229 at composition boundaries, before isComposing is set.
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || isEditingTagOrInput()) return;
    if (!document.body.matches('.player-active:not(.source-selecting)') ||
        document.querySelector('.modal:not([hidden]), dialog[open], .command-panel:not([hidden])')) return;
    if (e.target.closest?.('.command-nav, #timeline-context-menu, iframe, video[controls], audio[controls]')) return;
    if (e.key === ' ' && e.target.closest?.('button, a[href], [role=button], summary')) return;
    if (e.metaKey || ((e.ctrlKey || e.altKey) && !['ArrowLeft', 'ArrowRight'].includes(e.key))) return;
    const key = e.key.toLowerCase();
    if (e.repeat && (key === 'i' || key === 'o' || key === ' ')) {
      e.preventDefault();
      return;
    }
    const startTagBtn = document.getElementById('start-tag-btn');
    const endTagBtn = document.getElementById('end-tag-btn');
    
    // Ctrl + Left/Right: jump 30s
    if (e.ctrlKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      seekMedia(-30);
    } else if (e.ctrlKey && e.key === 'ArrowRight') {
      e.preventDefault();
      seekMedia(30);
    }
    // Alt + Left/Right: jump 1s
    else if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      seekMedia(-1);
    } else if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      seekMedia(1);
    }
    // Left/Right Arrow: jump 5s
    else if (!e.ctrlKey && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      if (e.key === 'ArrowLeft') seekMedia(-5);
      else seekMedia(5);
    }
    // Space bar: play/pause
    else if (e.key === ' ') {
      if (document.body.classList.contains('desktop-youtube')) return;
      e.preventDefault();
      document.getElementById('play-pause-btn')?.click();
    }
    // I: Add start time to tag list
    else if (key === 'i') {
      e.preventDefault();
      if (startTagBtn && !startTagBtn.disabled) {
        startTagBtn.click();
      } else {
        showShortcutTooltip('You need to load a video before marking a start tag.');
      }
    }
    // O: Add end time to tag list
    else if (key === 'o') {
      e.preventDefault();
      if (endTagBtn && !endTagBtn.disabled) {
        endTagBtn.click();
      } else {
        showShortcutTooltip('You need to mark a start tag before marking an end tag.');
      }
    }
  });
}

// Export for main.js to call
if (typeof window !== 'undefined') {
  window.initShortcuts = initShortcuts;
}
