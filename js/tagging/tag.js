// Tag list and interval tagging logic
(function(global) {
'use strict';

const LANGUAGE_OPTIONS = ['Cantonese', 'English', 'Mandarin'];
window.LANGUAGE_OPTIONS = LANGUAGE_OPTIONS;

const PRESET_TAGS_URL = 'data/preset_tags.txt';
let PRESET_TAGS_CACHE = [];

function initTags() {
  const tagListBody = document.getElementById('tag-list-body');
  const remarksInput = document.getElementById('tag-remarks-input');
  const sessionLanguageButtons = Array.from(document.querySelectorAll('.session-language-pill'));
  const video = document.getElementById('video'); // HTML5 video
  const startTagBtn = document.getElementById('start-tag-btn');
  const endTagBtn = document.getElementById('end-tag-btn');
  const addIntervalBtn = document.getElementById('add-interval-btn');
  const cancelIntervalBtn = document.getElementById('cancel-interval-btn');
  const markStatus = document.getElementById('bench-mark-status');
  const openAddTagModalBtn = document.getElementById('open-add-tag-modal-btn');
  const addInitialTagsList = document.getElementById('add-initial-tags-list');

  // Initialize timeline tags if not already initialized
  if (!window._timelineTags) {
    window._timelineTags = [];
  }

  // Track tag in progress
  let tagInProgress = null;
  let preventModalReopenUntilLoaded = false;

  function normalizeLanguages(langs) {
    if (!Array.isArray(langs)) return [];
    return langs
      .map(lang => {
        if (!lang) return null;
        const match = LANGUAGE_OPTIONS.find(option => option.toLowerCase() === String(lang).toLowerCase());
        return match || String(lang).trim();
      })
      .filter(Boolean);
  }

  function ensureSessionLanguages() {
    if (!Array.isArray(window.sessionLanguages)) window.sessionLanguages = [];
    window.sessionLanguages = normalizeLanguages(window.sessionLanguages);
  }

  function updateSessionLanguageButtons() {
    if (sessionLanguageButtons.length === 0) return;
    ensureSessionLanguages();
    const activeSet = new Set(window.sessionLanguages);
    sessionLanguageButtons.forEach(btn => {
      const isActive = activeSet.has(btn.dataset.lang);
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  function setSessionLanguages(nextLanguages, { markDirty = false } = {}) {
    window.sessionLanguages = normalizeLanguages(nextLanguages);
    updateSessionLanguageButtons();
    if (markDirty) window.markDirty?.();
  }

  function toggleSessionLanguage(btn) {
    const lang = btn.dataset.lang;
    if (!lang) return;
    const activeSet = new Set(window.sessionLanguages || []);
    if (activeSet.has(lang)) activeSet.delete(lang);
    else activeSet.add(lang);
    setSessionLanguages(Array.from(activeSet));
    updateDraftActions();
  }

  window.getSessionLanguages = () => Array.from(window.sessionLanguages || []);
  window.setSessionLanguages = (langs, options) => setSessionLanguages(langs, options);

  setSessionLanguages([], { markDirty: false });

  sessionLanguageButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      toggleSessionLanguage(btn);
    });
  });

  updateSessionLanguageButtons();

  if (!startTagBtn || !endTagBtn || !addIntervalBtn || !cancelIntervalBtn || !tagListBody) {
    console.warn('[initTags] Missing required elements:', { startTagBtn, endTagBtn, tagListBody });
    return;
  }
  
  // Storage for tags from modal (populated by Add Tags modal)
  let pendingTagsFromModal = [];
  let pendingTags = [];

  function loadPresetTags({ force = false } = {}) {
    if (!force && PRESET_TAGS_CACHE.length > 0) {
      return Promise.resolve(PRESET_TAGS_CACHE);
    }

    preventModalReopenUntilLoaded = true;
    return fetch(PRESET_TAGS_URL)
      .then(response => {
        if (!response.ok) {
          throw new Error(`Failed to load preset tags (${response.status})`);
        }
        return response.text();
      })
      .then(text => {
        PRESET_TAGS_CACHE = text
          .split(/\r?\n/)
          .map(line => line.trim())
          .filter(Boolean);
        return PRESET_TAGS_CACHE;
      })
      .catch(err => {
        console.error('[tag] Unable to load preset tags:', err);
        PRESET_TAGS_CACHE = [];
        return PRESET_TAGS_CACHE;
      })
      .finally(() => {
        preventModalReopenUntilLoaded = false;
      });
  }

  document.addEventListener('video-tagger:session-cleared', () => resetDraft());

  function getCurrentTime() {
    if (window.ytPlayer && typeof window.ytPlayer.getCurrentTime === 'function') {
      return window.ytPlayer.getCurrentTime();
    } else if (video) {
      return video.currentTime;
    }
    return 0;
  }

  function seekPlayer(time) {
    if (window.ytPlayer && typeof window.ytPlayer.seekTo === 'function') {
      (window.ytPlayer.seekFromWorkspace || window.ytPlayer.seekTo).call(window.ytPlayer, time, true);
    } else if (video) {
      video.currentTime = time;
    }
  }

  function formatTime(seconds, showMs = false) {
    if (isNaN(seconds) || seconds === null || seconds === undefined) {
      return '00:00:00' + (showMs ? '.000' : '');
    }
    const totalSeconds = Math.max(0, seconds);
    const h = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
    const m = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const s = String(Math.floor(totalSeconds % 60)).padStart(2, '0');
    if (showMs) {
      const ms = String(Math.floor((totalSeconds % 1) * 1000)).padStart(3, '0');
      return `${h}:${m}:${s}.${ms}`;
    }
    return `${h}:${m}:${s}`;
  }

  // Modal helpers for editing tags
  const remarksModal = document.getElementById('remarks-modal');
  const remarksTextarea = document.getElementById('remarks-modal-text');
  const remarksSaveBtn = document.getElementById('remarks-save-btn');
  const remarksCloseEls = document.querySelectorAll('[data-remarks-close]');
  
  const tagLabelModal = document.getElementById('tag-label-modal');
  const tagLabelSaveBtn = document.getElementById('tag-label-save-btn');
  const tagLabelCloseEls = document.querySelectorAll('[data-taglabel-close]');
  const tagLabelOptionsList = document.getElementById('tag-label-options-list');
  const existingTagsList = document.getElementById('existing-tags-list');

  
  let editingTagIndex = null;
  let returnToRow = null;

  function restoreRowFocus(selector) {
    const row = returnToRow == null ? null : tagListBody.rows[returnToRow];
    row?.querySelector(selector)?.focus({ preventScroll: true });
    returnToRow = null;
  }

  // Remarks Modal
  function openRemarksModal(index) {
    editingTagIndex = index;
    const tag = window._timelineTags[index];
    if (!tag) return;
    if (remarksTextarea) remarksTextarea.value = tag.remarks || '';
    if (remarksModal) remarksModal.hidden = false;
    if (remarksTextarea) remarksTextarea.focus();
  }

  function closeRemarksModal() {
    if (remarksModal) remarksModal.hidden = true;
    editingTagIndex = null;
    restoreRowFocus('.bench-remarks');
  }

  if (remarksSaveBtn) {
    remarksSaveBtn.addEventListener('click', () => {
      if (editingTagIndex === null) return closeRemarksModal();
      const tag = window._timelineTags[editingTagIndex];
      if (!tag) return closeRemarksModal();
      tag.remarks = (remarksTextarea?.value || '').trim();
      window.markDirty();
      renderTagList();
      window.updateTagSummary();
      closeRemarksModal();
    });
  }
  remarksCloseEls.forEach(el => el.addEventListener('click', closeRemarksModal));
  if (remarksModal) {
    remarksModal.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeRemarksModal();
    });
  }

  // Tag Label Modal
  function openTagLabelModal(index) {
    editingTagIndex = index;
    const tag = window._timelineTags[index];
    if (!tag) return;

    const showModal = () => {
      populateTagLabelOptions(index);
      populateExistingTags(index);
      if (tagLabelModal) {
        tagLabelModal.hidden = false;
        tagLabelModal.querySelector('button')?.focus();
      }
    };

    if (PRESET_TAGS_CACHE.length === 0) {
      initializePresetTags().then(showModal);
    } else {
      showModal();
    }
  }

  function renderSelectedTagsPreview(labels) {
    const existingTagsList = document.getElementById('existing-tags-list');
    if (!existingTagsList) return;
    existingTagsList.innerHTML = '';
    labels.forEach(label => {
      const pill = document.createElement('span');
      pill.className = 'preset-tag-pill active';
      pill.textContent = label;
      existingTagsList.appendChild(pill);
    });
  }

  function populateExistingTags(index) {
    const tag = window._timelineTags[index];
    if (!tag) return;
    const labels = Array.isArray(tag.label)
      ? tag.label.filter(l => l && l !== '9999')
      : (tag.label && tag.label !== '9999'
        ? String(tag.label)
            .split(';')
            .map(v => v.trim())
            .filter(v => v && v !== '9999')
        : []);
    renderSelectedTagsPreview(labels);
  }

  function populateTagLabelOptions(index) {
    if (!tagLabelOptionsList) return;

    const tag = window._timelineTags[index];
    const selectedLabels = new Set(
      (Array.isArray(tag?.label) ? tag.label : [tag?.label])
        .filter(label => label && label !== '9999')
    );

    tagLabelOptionsList.innerHTML = '';

    const updatePreview = () => {
      renderSelectedTagsPreview(Array.from(selectedLabels));
    };

    PRESET_TAGS_CACHE.forEach(tagValue => {
      const pill = createTagPill(tagValue, selectedLabels.has(tagValue), () => {
        const isActive = pill.classList.toggle('active');
        if (isActive) selectedLabels.add(tagValue);
        else selectedLabels.delete(tagValue);
        updatePreview();
      });
      tagLabelOptionsList.appendChild(pill);
    });

    updatePreview();
  }

  function closeTagLabelModal() {
    if (tagLabelModal) tagLabelModal.hidden = true;
    editingTagIndex = null;
    restoreRowFocus('.bench-tag-label');
  }

  if (tagLabelSaveBtn) {
    tagLabelSaveBtn.addEventListener('click', () => {
      if (editingTagIndex === null) return closeTagLabelModal();
      
      // Save the changes: collect all tags from the list
      const tag = window._timelineTags[editingTagIndex];
      if (tag) {
        const selectedValues = Array.from(tagLabelOptionsList?.querySelectorAll('.preset-tag-pill.active') || [])
          .map(pill => pill.dataset.tagValue)
          .filter(Boolean);
        const labels = selectedValues.length > 0 ? selectedValues : ['9999'];
        tag.label = labels.length === 1 ? labels[0] : labels;
        renderSelectedTagsPreview(Array.isArray(tag.label) ? tag.label.filter(label => label !== '9999') : (tag.label !== '9999' ? [tag.label] : []));
        window.markDirty();
      }
      
      renderTagList();
      window.updateTimelineMarkers(window._timelineTags);
      window.updateTagSummary();
      closeTagLabelModal();
    });
  }
  tagLabelCloseEls.forEach(el => el.addEventListener('click', closeTagLabelModal));
  if (tagLabelModal) {
    tagLabelModal.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeTagLabelModal();
    });
  }

  function renderTagList() {
    tagListBody.replaceChildren();
    const sortedTags = [...window._timelineTags].sort((a, b) => a.start - b.start);
    const count = document.getElementById('bench-tag-count');
    const empty = document.getElementById('bench-tag-empty');
    if (count) ui.setText(count, sortedTags.length === 1 ? '{count} interval' : '{count} intervals', { count: sortedTags.length });
    if (empty) empty.hidden = sortedTags.length > 0;
    document.getElementById('bench-summary')?.toggleAttribute('hidden', !sortedTags.length);
    tagListBody.closest('table')?.toggleAttribute('hidden', !sortedTags.length);

    function rowButton(text, name, action, className) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = text;
      btn.setAttribute('aria-label', name);
      if (className) btn.className = className;
      btn.addEventListener('click', action);
      return btn;
    }

    sortedTags.forEach((tag, index) => {
      const row = document.createElement('tr');
      const timeCell = row.insertCell();
      const times = document.createElement('div');
      times.className = 'bench-times';
      for (const point of ['start', 'end']) {
        const stamp = formatTime(tag[point], true);
        const displayStamp = stamp.startsWith('00:') ? stamp.slice(3) : stamp;
        times.append(rowButton(displayStamp, ui.message(point === 'start' ? 'Seek to start of interval {number}: {stamp}' : 'Seek to end of interval {number}: {stamp}', { number: index + 1, stamp }), () => seekPlayer(tag[point])));
      }
      timeCell.append(times);

      const detailCell = row.insertCell();
      const details = document.createElement('div');
      details.className = 'bench-tag-details';
      const labels = (Array.isArray(tag.label) ? tag.label : [tag.label]).filter(label => label && label !== '9999');
      const labelText = labels.join(', ') || ui.message('No labels');
      const editTag = rowButton(labelText, ui.message('Edit tags for interval {number}: {labels}', { number: index + 1, labels: labelText }),
        () => { returnToRow = index; openTagLabelModal(window._timelineTags.indexOf(tag)); }, 'bench-tag-label');
      const languages = document.createElement('small');
      languages.textContent = tag.languages?.map(language => ui.message(language)).join(', ') || ui.message('No languages');
      const remarks = typeof tag.remarks === 'string' ? tag.remarks.trim() : '';
      const editRemarks = rowButton(remarks || ui.message('Add remarks'), ui.message('Edit remarks for interval {number}{suffix}', { number: index + 1, suffix: remarks ? ': ' + remarks : '' }),
        () => { returnToRow = index; openRemarksModal(window._timelineTags.indexOf(tag)); }, 'bench-remarks');
      details.append(editTag, languages, editRemarks);
      detailCell.append(details);

      const deleteBtn = rowButton('', ui.message('Delete interval {number}', { number: index + 1 }), () => {
        if (!confirm(ui.message('Are you sure you want to delete this tag?'))) return;
        const position = window._timelineTags.indexOf(tag);
        if (position === -1) return;
        window._timelineTags.splice(position, 1);
        renderTagList();
        window.updateTimelineMarkers(window._timelineTags);
        window.updateTagSummary();
        window.markDirty();
        (tagListBody.rows[Math.min(index, tagListBody.rows.length - 1)]?.querySelector('.tag-delete-btn') || startTagBtn).focus();
      }, 'tag-delete-btn');
      const ns = 'http://www.w3.org/2000/svg';
      const icon = document.createElementNS(ns, 'svg');
      icon.setAttribute('class', 'bench-icon');
      icon.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(ns, 'use');
      use.setAttribute('href', '#bench-trash');
      icon.append(use);
      deleteBtn.append(icon);
      row.insertCell().append(deleteBtn);
      tagListBody.append(row);
    });
  }

  window.hasIntervalDraft = () => Boolean(tagInProgress || pendingTagsFromModal.length ||
    window.sessionLanguages?.length || remarksInput?.value.trim());

  function updateDraftActions() {
    addIntervalBtn.disabled = tagInProgress?.end == null;
    cancelIntervalBtn.disabled = !window.hasIntervalDraft();
  }

  function updateMarkStatus(message, values) {
    if (!markStatus) return;
    markStatus.toggleAttribute('data-pending', Boolean(tagInProgress));
    ui.setText(markStatus, message, values);
  }

  function resetDraft() {
    tagInProgress = null;
    window.removeStartDotFromTimeline?.();
    pendingTagsFromModal = [];
    pendingTags = [];
    setSessionLanguages([]);
    updateAddTagsButtonText();
    if (remarksInput) remarksInput.value = '';
    updateDraftActions();
    updateMarkStatus('Seek to the beginning, then mark start.');
  }

  window.renderTagList = renderTagList;
  document.addEventListener('interface-language-change', renderTagList);
  remarksInput?.addEventListener('input', updateDraftActions);

  // A held Enter must not activate the next button after focus moves.
  for (const button of [startTagBtn, endTagBtn, addIntervalBtn, cancelIntervalBtn]) {
    button.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.repeat) event.preventDefault();
    });
  }

  // Pointer activation returns Space to playback. Keyboard activation follows the draft controls.
  function moveFocusAfterMark(event, button) {
    if (document.activeElement !== button) return false;
    if (event.detail === 0) return true;
    button.blur();
    return false;
  }

  startTagBtn.addEventListener('click', event => {
    if (tagInProgress || startTagBtn.disabled) return;
    const vidField = document.getElementById('vid-input');
    const currentVID = (vidField?.value ?? window.currentVID ?? '').trim();
    if (!currentVID) {
      alert(ui.message('Enter a Recording ID before marking an interval.'));
      vidField?.focus();
      return;
    }

    const start = getCurrentTime();
    const duration = window.ytPlayer ? window.ytPlayer.getDuration() : video?.duration;
    if (!Number.isFinite(start) || start < 0 || !(duration > 0) || start > duration) return;
    const moveFocus = moveFocusAfterMark(event, startTagBtn);
    tagInProgress = { start, end: null };
    window.showStartDotOnTimeline?.(start);
    updateMarkStatus('Start: {time}. Find the end, then mark it.', { time: formatTime(start, true) });
    startTagBtn.disabled = true;
    endTagBtn.disabled = false;
    updateDraftActions();
    if (moveFocus) endTagBtn.focus({ preventScroll: true });
  });

  endTagBtn.addEventListener('click', event => {
    if (!tagInProgress || tagInProgress.end !== null || endTagBtn.disabled) return;
    const end = getCurrentTime();
    const duration = window.ytPlayer ? window.ytPlayer.getDuration() : video?.duration;
    const time = formatTime(tagInProgress.start, true);
    if (!Number.isFinite(end) || !(duration > 0) || end > duration) {
      updateMarkStatus('Start: {time}. End time is unavailable. Try Mark End again.', { time });
      return;
    }
    if (end < tagInProgress.start) {
      updateMarkStatus('Start: {time}. End cannot be before start. Seek forward and try again.', { time });
      return;
    }

    const moveFocus = moveFocusAfterMark(event, endTagBtn);
    tagInProgress.end = end;
    endTagBtn.disabled = true;
    updateDraftActions();
    updateMarkStatus('Start: {time}. End: {end}. Review, then select Add Interval.', { time, end: formatTime(end, true) });
    if (moveFocus) addIntervalBtn.focus({ preventScroll: true });
  });

  addIntervalBtn.addEventListener('click', event => {
    if (tagInProgress?.end == null) return;
    const moveFocus = moveFocusAfterMark(event, addIntervalBtn);
    window._timelineTags.push({
      ...tagInProgress,
      label: pendingTagsFromModal.length ? [...pendingTagsFromModal] : ['9999'],
      languages: window.getSessionLanguages(),
      remarks: remarksInput?.value.trim() || '',
    });
    resetDraft();
    startTagBtn.disabled = document.body.classList.contains('desktop-youtube-ended');
    if (moveFocus && !startTagBtn.disabled) startTagBtn.focus();
    updateMarkStatus('Interval added. Seek to the next start to mark another.');
    renderTagList();
    window.updateTimelineMarkers(window._timelineTags);
    window.updateTagSummary();
    window.markDirty();
  });

  window.discardIntervalDraft = () => {
    if (tagInProgress && !document.body.classList.contains('desktop-youtube-ended')) startTagBtn.disabled = false;
    endTagBtn.disabled = true;
    resetDraft();
  };

  cancelIntervalBtn.addEventListener('click', event => {
    if (!window.hasIntervalDraft()) return;
    const moveFocus = moveFocusAfterMark(event, cancelIntervalBtn);
    window.discardIntervalDraft();
    if (moveFocus && !startTagBtn.disabled) startTagBtn.focus();
    updateMarkStatus('Draft canceled. Previously added intervals are unchanged.');
  });

  renderTagList();
  
  // Add Tag Modal (for initial tag setup before marking)
  const addTagModal = document.getElementById('add-tag-modal');
  const addTagModalSaveBtn = document.getElementById('add-tag-modal-save-btn');
  const addTagModalCloseEls = document.querySelectorAll('[data-add-tag-close]');

  function openAddTagModal() {
    if (preventModalReopenUntilLoaded) return;
    function showModal() {
      pendingTags = [...pendingTagsFromModal];
      updateAddInitialTagsList();
      addTagModal.hidden = false;
    }

    loadPresetTags().then(showModal);
  }

  function createTagPill(tagValue, isActive, clickHandler) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'preset-tag-pill';
    pill.dataset.tagValue = tagValue;
    pill.textContent = tagValue;
    if (isActive) pill.classList.add('active');
    pill.addEventListener('click', clickHandler);
    return pill;
  }

  loadPresetTags().then(() => {
    updateAddInitialTagsList();
    updateAddTagsButtonText();
  });

  function updateAddTagsButtonText() {
    if (!openAddTagModalBtn) return;
    if (pendingTagsFromModal.length === 0) {
      ui.setText(openAddTagModalBtn, '+ Add Tags');
    } else {
      ui.setText(openAddTagModalBtn, 'Edit Tags ({count})', { count: pendingTagsFromModal.length });
    }
  }

  function closeAddTagModal() {
    if (!addTagModal) return;
    addTagModal.hidden = true;
  }

  function updateAddInitialTagsList() {
    if (!addInitialTagsList) return;
    addInitialTagsList.innerHTML = '';
    const currentSelection = new Set(pendingTags);

    PRESET_TAGS_CACHE.forEach(tagValue => {
      const pill = createTagPill(tagValue, currentSelection.has(tagValue), () => {
        const isActive = pill.classList.toggle('active');
        if (isActive) {
          if (!pendingTags.includes(tagValue)) pendingTags.push(tagValue);
        } else {
          pendingTags = pendingTags.filter(tag => tag !== tagValue);
        }
      });
      addInitialTagsList.appendChild(pill);
    });
  }

  if (openAddTagModalBtn) {
    openAddTagModalBtn.addEventListener('click', openAddTagModal);
  }

  if (addTagModalSaveBtn) {
    addTagModalSaveBtn.addEventListener('click', () => {
      pendingTags = pendingTags.filter(tag => PRESET_TAGS_CACHE.includes(tag));
      pendingTagsFromModal = [...pendingTags];
      updateAddTagsButtonText();
      updateDraftActions();
      closeAddTagModal();
    });
  }
  
  // Wire up close buttons
  addTagModalCloseEls.forEach(el => el.addEventListener('click', closeAddTagModal));
  if (addTagModal) {
    addTagModal.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAddTagModal();
    });
  }
}

window.initTags = initTags;
})(window);
