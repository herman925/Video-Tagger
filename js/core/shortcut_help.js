// Keyboard Shortcut Help Popup
function initShortcutHelp() {
  // Create modal HTML with modern design
  const modal = document.createElement('dialog');
  modal.id = 'shortcut-help-modal';
  modal.className = 'modal';
  modal.setAttribute('aria-labelledby', 'shortcut-modal-title');
  modal.hidden = true;
  modal.innerHTML = `
    <div class="modal-backdrop" data-shortcut-close></div>
    <div class="modal-dialog" style="max-width: 800px;">
      <div class="modal-content">
        <div class="modal-header">
          <h2 id="shortcut-modal-title" data-message="shortcuts.title">Keyboard Shortcuts</h2>
          <button class="icon-btn" data-shortcut-close type="button" aria-label="Close" data-message-label="shortcuts.close" autofocus>
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>
        <div class="modal-body">
          <p>On the workbench, Space plays or pauses. On a focused button, Space or Enter activates that button. You can type in a text field without triggering shortcuts.</p>
          <p>When the YouTube player has focus, it handles its own keys. To use I and O again, Tab back to the workbench or click Mark Start or Mark End beside the player.</p>
          <div class="shortcuts-grid" style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px;">
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.playPause">Play/Pause</span>
              <kbd class="kbd">Space</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.markStart">Mark draft start</span>
              <kbd class="kbd">I</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.seekBack5">Seek Backward (5s)</span>
              <kbd class="kbd">←</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.markEnd">Mark draft end (does not add interval)</span>
              <kbd class="kbd">O</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.seekForward5">Seek Forward (5s)</span>
              <kbd class="kbd">→</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.show">Show Help</span>
              <kbd class="kbd">?</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.seekBack1">Seek Backward (1s)</span>
              <kbd class="kbd">Alt + ←</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.seekForward1">Seek Forward (1s)</span>
              <kbd class="kbd">Alt + →</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.seekBack30">Seek Backward (30s)</span>
              <kbd class="kbd">Ctrl + ←</kbd>
            </div>
            <div class="shortcut-item" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border-color);">
              <span style="font-size: 14px; color: var(--text-secondary);" data-message="shortcuts.seekForward30">Seek Forward (30s)</span>
              <kbd class="kbd">Ctrl + →</kbd>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-primary" data-shortcut-close type="button" data-message="shortcuts.close">Close</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  ui.translateMarkup(modal);

  function showModal() {
    if (modal.open) return;
    modal.hidden = false;
    modal.showModal();
  }
  function hideModal() {
    modal.close();
    modal.hidden = true;
  }

  modal.querySelectorAll('[data-shortcut-close]').forEach(control => {
    control.addEventListener('click', hideModal);
  });
  modal.addEventListener('cancel', event => {
    event.preventDefault();
    hideModal();
  });

  const [firstClose, lastClose] = modal.querySelectorAll('button[data-shortcut-close]');
  modal.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const [from, to] = event.shiftKey ? [firstClose, lastClose] : [lastClose, firstClose];
    if (event.target === from) {
      event.preventDefault();
      to.focus();
    }
  });

  // Keyboard shortcut: ? to open
  document.addEventListener('keydown', (e) => {
    if (e.key === '?' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || isEditingTagOrInput()) return;
      e.preventDefault();
      showModal();
    }
  });
  
  // Wire up help button in header
  const headerHelpBtn = document.querySelector('[data-keyboard-help]');
  if (headerHelpBtn) {
    headerHelpBtn.addEventListener('click', showModal);
  }
}

// Export for main.js to call
if (typeof window !== 'undefined') {
  window.initShortcutHelp = initShortcutHelp;
}
