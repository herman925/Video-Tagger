// Main application logic, theme switching, initialization

let hasUnsavedChanges = false;
let sessionRevision = 0;
window.getSessionRevision = () => sessionRevision;
let sessionState = 'New session';
function refreshSessionState() {
  const state = document.getElementById('session-state');
  if (!state) return;
  const draft = Boolean(window.hasIntervalDraft?.());
  state.dataset.pending = String(hasUnsavedChanges || draft);
  ui.setText(state, draft ? '{state} · Interval draft' : '{state}', () => ({ state: ui.message(sessionState) }));
}
document.addEventListener('video-tagger:draft-change', refreshSessionState);
window.markDirty = () => { sessionRevision++; hasUnsavedChanges = true; sessionState = 'Unsaved changes'; refreshSessionState(); };
window.markSaved = (state = 'Saved') => { sessionRevision++; hasUnsavedChanges = false; sessionState = state; refreshSessionState(); };
// Warn user if they attempt to close with unsaved changes
window.addEventListener('beforeunload', e => {
  if (!hasUnsavedChanges && !window.hasIntervalDraft?.()) return;
  const msg = ui.message('You have unsaved changes. Add or cancel any draft before saving your session.');
  e.preventDefault();
  e.returnValue = msg;
  return msg;
});

document.addEventListener('DOMContentLoaded', () => {
  const videoTaggerNamespace = window.VideoTagger = window.VideoTagger || {};
  videoTaggerNamespace.core = videoTaggerNamespace.core || {};
  const videoTaggerCore = videoTaggerNamespace.core;
  // Media mode setup (audio/video) - default to audio
  window.mediaMode = window.mediaMode || 'audio';
  window.currentVID = window.currentVID || '';
  if (typeof window.applyMediaMode === 'function') {
    window.applyMediaMode();
  }
  // Theme toggle logic using data-theme attribute
  const storageKey = 'theme-preference';
  function getColorPreference() {
    const stored = localStorage.getItem(storageKey);
    if (stored === 'light' || stored === 'dark') return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const theme = { value: getColorPreference() };
  function reflectPreference() {
    document.documentElement.setAttribute('data-theme', theme.value);
    document.body.classList.toggle('dark-theme', theme.value === 'dark');
    
    // Update icon based on theme: dark mode shows sun, light mode shows crescent moon
    const iconText = theme.value === 'dark' ? 'light_mode' : 'dark_mode';
    const toggleBtn = document.querySelector('#theme-toggle');
    const toggleBtnHeader = document.querySelector('#theme-toggle-header');
    
    if (toggleBtn) {
      const iconSpan = toggleBtn.querySelector('.material-symbols-outlined');
      if (iconSpan) iconSpan.textContent = iconText;
      ui.setAttr(toggleBtn, 'aria-label', theme.value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    }
    
    if (toggleBtnHeader) {
      ui.setText(toggleBtnHeader, theme.value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    }
  }
  function setPreference() {
    localStorage.setItem(storageKey, theme.value);
    reflectPreference();
  }
  function onClick() {
    theme.value = theme.value === 'light' ? 'dark' : 'light';
    setPreference();
  }
  // set early so no page flash
  reflectPreference();
  document.querySelector('#theme-toggle')?.addEventListener('click', onClick);
  document.querySelector('#theme-toggle-header')?.addEventListener('click', onClick);

  // Test page removed.

  // Initialize other components if they exist
  if (typeof initVideo === 'function') initVideo();
  if (typeof initTags === 'function') initTags();
  if (typeof initTagSummary === 'function') initTagSummary();
  if (typeof initExport === 'function') initExport();
  if (typeof initSaveLoad === 'function') initSaveLoad();
  if (typeof initShortcuts === 'function') initShortcuts();
  if (typeof initShortcutHelp === 'function') initShortcutHelp();

  // Initial setup for button states etc.
  const startTagBtn = document.getElementById('start-tag-btn');
  const endTagBtn = document.getElementById('end-tag-btn');
  const remarksInput = document.getElementById('tag-remarks-input');
  const sessionLanguageButtons = Array.from(document.querySelectorAll('.session-language-pill'));
  const vidInput = document.getElementById('vid-input');


  if (startTagBtn) startTagBtn.disabled = true; // Disabled until video loaded
  if (endTagBtn) endTagBtn.disabled = true;
  if (remarksInput) remarksInput.disabled = true;
  sessionLanguageButtons.forEach(btn => { btn.disabled = true; btn.setAttribute('aria-disabled', 'true'); });

  let recordingIdIsExplicit = Boolean(vidInput?.value);
  videoTaggerCore.resetRecordingId = () => { recordingIdIsExplicit = false; };
  videoTaggerCore.keepRecordingId = () => { recordingIdIsExplicit = true; };
  videoTaggerCore.suggestRecordingId = (kind, name) => {
    if (!vidInput || recordingIdIsExplicit) return;
    // File.name is normally a basename; strip either path separator defensively.
    const basename = name.split(/[\\/]/).pop();
    const stem = kind === 'local' ? basename.replace(/^(.+)\.[^.]+$/, '$1') : basename;
    vidInput.value = stem.trim();
    window.currentVID = vidInput.value;
  };

  if (vidInput) {
    window.currentVID = vidInput.value.trim();
    vidInput.addEventListener('input', () => {
      videoTaggerCore.keepRecordingId();
      window.currentVID = vidInput.value.trim();
      window.markDirty();
    });
  }

  // No session lock. Controls are available once a video is loaded.

  const controlsColumn = document.getElementById('controls-column');
  const controlsToggleBtn = document.getElementById('controls-collapse-btn');
  // Audio mode toggle - update button text
  const updateAudioModeToggle = () => {
    const audioModeToggleBtn = document.getElementById('audio-mode-toggle');
    if (!audioModeToggleBtn) return;
    const provider = Boolean(window.ytPlayer) || document.body.classList.contains('youtube-mode') ||
      document.body.classList.contains('desktop-youtube');
    const local = document.body.classList.contains('local-media-active') && !provider;
    audioModeToggleBtn.hidden = !local || !(document.getElementById('video')?.videoWidth > 0);
    const isAudio = !provider && (window.mediaMode || 'audio') === 'audio';
    ui.setText(audioModeToggleBtn, isAudio ? 'Switch to Video Mode' : 'Switch to Audio Mode');
    ui.setAttr(audioModeToggleBtn, 'aria-label', isAudio ? 'Switch to video mode' : 'Switch to audio mode');
    const modeLabel = document.getElementById('bench-mode');
    ui.setText(modeLabel, provider ? 'YouTube video' : isAudio ? 'Audio-only — picture hidden' : 'Video mode');
  };
  updateAudioModeToggle();
  window.updateAudioModeToggle = updateAudioModeToggle;

  if (controlsColumn && controlsToggleBtn) {
    controlsToggleBtn.addEventListener('click', () => {
      const collapsed = controlsColumn.classList.toggle('controls-collapsed');
      controlsToggleBtn.setAttribute('aria-expanded', String(!collapsed));
      ui.setText(controlsToggleBtn, collapsed ? 'Expand' : 'Collapse');
      ui.setAttr(controlsToggleBtn, 'aria-label', collapsed ? 'Expand control panel' : 'Collapse control panel');
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.toggle('sidecar-collapsed', collapsed);
      }
    });
  }

  initSourceOpener();
  document.querySelector('[data-home-trigger]')?.addEventListener('click', () => videoTaggerCore.openSource('youtube'));

  const audioModeToggleBtn = document.getElementById('audio-mode-toggle');
  if (audioModeToggleBtn) {
    audioModeToggleBtn.addEventListener('click', () => {
      if (!document.body.classList.contains('local-media-active') || window.ytPlayer || !document.getElementById('video')?.videoWidth) return;
      window.mediaMode = (window.mediaMode === 'audio') ? 'video' : 'audio';
      if (typeof window.applyMediaMode === 'function') {
        window.applyMediaMode();
      }
      if (typeof window.updateAudioModeToggle === 'function') {
        window.updateAudioModeToggle();
      }
    });
  }
});
