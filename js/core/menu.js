// Command disclosures contain ordinary buttons and a native language picker.
document.addEventListener('DOMContentLoaded', () => {
  const nav = document.querySelector('.command-nav');
  if (!nav) return;
  const core = window.VideoTagger.core;
  const triggers = [...nav.querySelectorAll('[aria-controls]')];
  const panelOf = trigger => document.getElementById(trigger.getAttribute('aria-controls'));
  const focusables = root => [...root.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')]
    .filter(el => !el.disabled && el.getClientRects().length);
  let current;

  function close(restore = false) {
    if (!current) return;
    const trigger = current;
    current = null;
    trigger.setAttribute('aria-expanded', 'false');
    if (restore) trigger.focus({ preventScroll: true });
    panelOf(trigger).hidden = true;
  }

  function muteState() {
    if (window.ytPlayer) return window.ytPlayer.isMuted?.();
    return (window.plyrInstance || document.getElementById('video')).muted;
  }

  function commandTarget(button) {
    const selector = button.dataset.clickControl || button.dataset.focusControl;
    const target = document.querySelector(selector);
    if (selector === '.playback-speed-control') {
      return target?.querySelector('.active:not(:disabled)') || target?.querySelector('button:not(:disabled)');
    }
    return target;
  }

  function update(panel) {
    const active = document.body.matches('.player-active:not(.source-selecting)');
    const nativePlayer = document.body.classList.contains('desktop-youtube');
    for (const button of panel.querySelectorAll('[data-click-control], [data-focus-control]')) {
      const target = commandTarget(button);
      button.disabled = !active || !target || target.disabled || !target.getClientRects().length;
      if (panel.id === 'playback-commands') button.hidden = nativePlayer && button.disabled;
    }
    if (panel.id === 'playback-commands') {
      const mute = panel.querySelector('[data-toggle-mute]');
      mute.hidden = nativePlayer;
      mute.disabled = !active || nativePlayer || (window.ytPlayer &&
        !['isMuted', 'mute', 'unMute'].every(method => typeof window.ytPlayer[method] === 'function'));
      ui.setText(mute, active && !mute.disabled && muteState() ? 'Unmute' : 'Mute');
      panel.querySelector('.provider-controls').hidden = !nativePlayer;
    }
    for (const button of panel.querySelectorAll('[data-set-layout], [data-set-review]')) {
      button.disabled = !active;
      const selected = button.hasAttribute('data-set-layout')
        ? button.dataset.setLayout === core.getLayout?.()
        : button.dataset.setReview === core.getReview?.();
      button.setAttribute('aria-pressed', String(selected));
    }
  }

  function open(trigger, last = false) {
    close();
    current = trigger;
    const panel = panelOf(trigger);
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    update(panel);
    const choices = focusables(panel);
    (choices.at(last ? -1 : 0) || trigger).focus({ preventScroll: true });
  }

  nav.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    // An asynchronous Windows export disables the focused button during the write.
    if (button.disabled) {
      if (current && document.activeElement === document.body) current.focus({ preventScroll: true });
      return;
    }
    if (triggers.includes(button)) {
      if (current === button) close(true);
      else open(button);
      return;
    }
    // Destination changes and exports report progress inside File. Keep this panel visible.
    if (button.closest('.bench-spreadsheet')) return;
    close(true);
    const command = button.dataset;
    if (command.openSource) core.openSource(command.openSource);
    else if (command.setLayout) core.setLayout(command.setLayout);
    else if (command.setReview) core.setReview(command.setReview);
    else if (command.clickControl) commandTarget(button)?.click();
    else if (command.focusControl) commandTarget(button)?.focus();
    else if (button.hasAttribute('data-keyboard-help')) core.showShortcutHelp();
    else if (button.hasAttribute('data-toggle-mute')) {
      if (window.ytPlayer) {
        if (muteState()) window.ytPlayer.unMute();
        else window.ytPlayer.mute();
      } else {
        const player = window.plyrInstance || document.getElementById('video');
        player.muted = !player.muted;
      }
    }
  });

  nav.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    const { key, target } = event;
    if (current && key === 'Escape') {
      event.preventDefault();
      close(true);
      return;
    }
    if (!target.matches('button')) return; // Native inputs own their editing/navigation keys.
    const trigger = triggers.includes(target) ? target : current;
    if (!trigger) return;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      event.preventDefault();
      const index = triggers.indexOf(trigger) + (key === 'ArrowLeft' ? -1 : 1);
      const next = triggers.at(index % triggers.length);
      if (current) open(next);
      else next.focus();
    } else if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End') {
      event.preventDefault();
      if (target === trigger) {
        open(trigger, key === 'ArrowUp' || key === 'End');
        return;
      }
      const choices = focusables(panelOf(trigger));
      const index = choices.indexOf(target) + (key === 'ArrowUp' ? -1 : 1);
      const next = key === 'Home' ? choices[0] : key === 'End' ? choices.at(-1) : choices.at(index % choices.length);
      next?.focus();
    }
  });

  function dismissOutside(event) {
    if (current && !current.parentElement.contains(event.target)) close();
  }
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
  window.addEventListener('blur', () => {
    setTimeout(() => { if (document.activeElement?.tagName === 'IFRAME') close(); }, 0);
  });
  function refreshOpenPanel() {
    if (current) update(panelOf(current));
  }
  document.addEventListener('video-tagger:layout-change', refreshOpenPanel);
  const stateObserver = new MutationObserver(refreshOpenPanel);
  stateObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  for (const target of document.querySelectorAll('#save-btn, #play-pause-btn, #volume-slider, .speed-pill')) {
    stateObserver.observe(target, { attributes: true, attributeFilter: ['disabled', 'aria-pressed'] });
  }

  // The tag/remarks editors are ARIA dialogs. Their own close handlers restore row or draft focus.
  document.addEventListener('keydown', event => {
    const dialog = event.target.closest?.('.modal[role="dialog"]:not([hidden])');
    if (!dialog || event.key !== 'Tab' || event.isComposing || event.keyCode === 229) return;
    const choices = focusables(dialog);
    const from = choices.at(event.shiftKey ? 0 : -1);
    if (event.target === from) {
      event.preventDefault();
      choices.at(event.shiftKey ? -1 : 0)?.focus();
    }
  });
});
