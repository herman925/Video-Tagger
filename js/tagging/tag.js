// Tag list and interval tagging logic
(function(global) {
'use strict';

const LANGUAGE_OPTIONS = [...SPREADSHEET_COLUMNS.languages];
window.LANGUAGE_OPTIONS = LANGUAGE_OPTIONS;

const lib = window.VideoTagger.tagging.library;
const tagNameKey = lib.key;
const customTagProblem = lib.problem;
const pickerCollator = new Intl.Collator("zh-Hant-u-co-stroke", { numeric: true, sensitivity: "base" });
function comparePickerLabels(a, b) {
  return pickerCollator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}
const storedLabels = intervalScoring.labels;

function initTags() {
  const tagListBody = document.getElementById('tag-list-body');
  const remarksInput = document.getElementById('tag-remarks-input');
  const sessionLanguageButtons = Array.from(document.querySelectorAll('.session-language-pill'));
  const localVideo = () => document.getElementById('video');
  const startTagBtn = document.getElementById('start-tag-btn');
  const endTagBtn = document.getElementById('end-tag-btn');
  const addIntervalBtn = document.getElementById('add-interval-btn');
  const cancelIntervalBtn = document.getElementById('cancel-interval-btn');
  const markStatus = document.getElementById('bench-mark-status');
  const openAddTagModalBtn = document.getElementById('open-add-tag-modal-btn');
  const addTagModal = document.getElementById('add-tag-modal');
  const addInitialTagsList = document.getElementById('add-initial-tags-list');

  // Initialize timeline tags if not already initialized
  if (!window._timelineTags) {
    window._timelineTags = [];
  }

  // Track tag in progress
  let tagInProgress = null;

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
  
  let draftLabels = [];
  const draftScores = intervalScoring.editor(document.getElementById('draft-label-scores'));
  const scaleChanged = intervalScoring.scaleControls(() => {
    draftScores.refresh();
    editingScores.refresh();
  });
  let draftGeneration = 0;
  let library = lib.empty();
  let pickerSession = window._timelineTags;
  function sessionLabels() {
    return window._timelineTags.flatMap(tag => storedLabels(tag.label));
  }

  let libraryOperation = 0;
  async function updateLibrary(change) {
    const operation = ++libraryOperation;
    const state = await lib.transaction(change);
    // An older read may finish after a later refresh or a committed edit.
    if (change || operation === libraryOperation) {
      library = state;
      renderInlineTags();
    }
  }

  function pickerLabels(selected) {
    const keys = new Set();
    const labels = new Set(selected);
    selected.forEach(label => keys.add(tagNameKey(label)));
    // Prefer reusable spellings. Resolve equivalent imported names independently of row order.
    const imported = [...new Set(sessionLabels())].sort(comparePickerLabels);
    for (const label of [...library.tags, ...imported]) {
      const key = tagNameKey(label);
      if (keys.has(key) || lib.sessionNameProblem(label)) continue;
      labels.add(label);
      keys.add(key);
    }
    // Total tie-breaker keeps equivalent spellings stable independently of insertion order.
    return [...labels].sort(comparePickerLabels);
  }

  function renderPicker(list, selected, toggle) {
    if (!list) return;
    const sorted = pickerLabels(selected);
    list.replaceChildren(...sorted.map(label => {
      const pill = createTagPill(label, selected.has(label), () => {
        const active = pill.classList.toggle("active");
        pill.setAttribute("aria-pressed", String(active));
        toggle(label, active);
      });
      return pill;
    }));
  }

  const search = document.getElementById('draft-tag-search');
  const results = document.getElementById('draft-tag-results');
  const inlineTags = document.getElementById('draft-tag-options');
  const inlineManage = document.getElementById('draft-manage-tags');
  const wideEditor = window.matchMedia('(min-width: 891px) and (min-height: 651px)');
  let searchRevision = 0;
  let pickerOpening = 0;

  function renderInlineTags() {
    const selected = new Set(draftLabels);
    const archived = new Set(library.archived.map(tagNameKey));
    const labels = pickerLabels(selected).filter(label => selected.has(label) || !archived.has(tagNameKey(label)));
    let pills = [...inlineTags.children];
    if (labels.length !== pills.length || labels.some((label, index) => label !== pills[index].dataset.tagValue)) {
      const focused = pills.includes(document.activeElement) ? document.activeElement.dataset.tagValue : null;
      const scroll = inlineTags.scrollTop;
      pills = labels.map(label => createTagPill(label, selected.has(label), () => {
        if (!remarksInput.disabled) updateSelection(label, !draftLabels.includes(label));
      }));
      inlineTags.replaceChildren(...pills);
      inlineTags.scrollTop = scroll;
      if (focused !== null) {
        (pills.find(pill => pill.dataset.tagValue === focused) || search).focus({preventScroll:true});
      }
    }
    inlineTags.hidden = Boolean(search.value) || labels.length === 0;
    for (const pill of pills) {
      const active = selected.has(pill.dataset.tagValue);
      pill.classList.toggle('active', active);
      pill.setAttribute('aria-pressed', String(active));
      pill.disabled = remarksInput.disabled;
    }
  }

  function clearTagSearch() {
    ++searchRevision;
    search.value = '';
    results.replaceChildren();
    results.hidden = true;
    inlineTags.hidden = !inlineTags.childElementCount;
  }
  const pickerSearch = document.getElementById('picker-tag-search');
  const pickerStatus = document.getElementById('picker-tag-status');
  const manageButton = document.getElementById('open-library');
  const starterButton = document.getElementById('picker-empty-starter');

  function tagError(target, error) {
    ui.setText(target, 'Could not update tags: {detail}', () => ({ detail: ui.errorMessage(error.message || String(error)) }));
    target.hidden = false;
  }
  function updateSelection(label, selected) {
    draftLabels = draftLabels.filter(value => value !== label);
    if (selected) draftLabels.push(label);
    updateAddTagsButtonText();
    renderInlineTags();
    updateDraftActions();
  }
  function searchTags(inDialog = false) {
    const input = inDialog ? pickerSearch : search;
    const list = inDialog ? addInitialTagsList : results;
    const raw = input.value;
    const query = raw.trim();
    if (inDialog) starterButton.hidden = Boolean(query || library.tags.length);
    if (!inDialog && !raw) return clearTagSearch();
    if (!inDialog) inlineTags.hidden = true;
    const key = tagNameKey(query);
    const labels = pickerLabels(new Set(draftLabels));
    const matches = labels.filter(label => tagNameKey(label).includes(key));
    const options = [];
    const session = window._timelineTags, generation = draftGeneration;
    const revision = searchRevision;
    const currentDraft = () => window._timelineTags === session && draftGeneration === generation;
    const currentSearch = () => currentDraft() && searchRevision === revision && (!inDialog || !addTagModal.hidden);
    const finish = () => {
      const restoreFocus = input === document.activeElement || list.contains(document.activeElement);
      if (inDialog) {
        searchTags(true);
        if (restoreFocus && !addTagModal.hidden) input.focus({preventScroll:true});
      } else {
        clearTagSearch();
        if (restoreFocus) input.focus({preventScroll:true});
      }
    };
    const createAction = (message, label, operation, select = true) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'preset-tag-pill';
      ui.setText(option, message, {label});
      option.onclick = async () => {
        if (option.getAttribute('aria-disabled') === 'true') return;
        option.setAttribute('aria-disabled', 'true');
        try {
          await updateLibrary(operation);
          if (!currentDraft()) return;
          if (select) updateSelection(label, true);
          if (!currentSearch()) return;
          if (inDialog) ui.setText(pickerStatus, select ? 'Added and selected: {label}' : 'Tag saved.', {label});
          finish();
        } catch (error) {
          if (currentSearch()) tagError(inDialog ? pickerStatus : results, error);
        }
        finally { option.removeAttribute('aria-disabled'); }
      };
      return option;
    };
    for (const label of inDialog || wideEditor.matches ? matches : matches.slice(0, 6)) {
      const selected = draftLabels.includes(label);
      options.push(createTagPill(label, selected, () => {
        updateSelection(label, !selected);
        finish();
      }));
      if ((inDialog || key === tagNameKey(label)) && !library.tags.some(value => tagNameKey(value) === tagNameKey(label))) {
        const archived = library.archived.find(value => tagNameKey(value) === tagNameKey(label));
        options.push(createAction('Save “{label}” to library', label, state => archived
          ? lib.restore(state, archived) : lib.create(state, label, {fromSession:true}), false));
      }
    }
    const problem = customTagProblem(raw);
    if (query && !labels.some(label => tagNameKey(label) === key) && !problem) {
      const archived = library.archived.find(label => tagNameKey(label) === key);
      options.push(archived
        ? createAction('Restore “{label}”', archived, state => lib.restore(state, archived))
        : createAction('Create “{label}”', query, state => lib.create(state, raw)));
    }
    const focused = document.activeElement;
    const restore = list.contains(focused) && focused.matches('button');
    list.replaceChildren(...options);
    if (raw && !options.length && problem) ui.setText(list, problem);
    list.hidden = !list.textContent;
    if (restore) {
      // A literal session name can have the same text as a translated command.
      const match = options.find(option => option.dataset.tagValue === focused.dataset.tagValue &&
        option.textContent === focused.textContent);
      (match || input).focus({preventScroll:true});
    }
  }
  function syncPickerAvailability() {
    search.disabled = openAddTagModalBtn.disabled = inlineManage.disabled = remarksInput.disabled;
    if (search.disabled) clearTagSearch();
    renderInlineTags();
  }
  new MutationObserver(syncPickerAvailability).observe(remarksInput, {attributes:true, attributeFilter:['disabled']});
  syncPickerAvailability();
  function wireSearch(input, list, inDialog) {
    input.addEventListener('input', () => {
      ++searchRevision;
      if (inDialog) pickerStatus.replaceChildren();
      searchTags(inDialog);
    });
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (!inDialog && event.key === 'Escape') clearTagSearch();
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        list.querySelector('button')?.focus();
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        list.querySelector('button')?.click();
      }
    });
  }
  wireSearch(search, results, false);
  wireSearch(pickerSearch, addInitialTagsList, true);
  wideEditor.addEventListener('change', () => {
    if (search.value && !search.disabled) searchTags();
  });
  search.addEventListener('focus', async () => {
    const revision = searchRevision;
    try { await updateLibrary(); if (search.value && document.activeElement === search) searchTags(); }
    catch (error) { if (revision === searchRevision && document.activeElement === search) tagError(results, error); }
  });

  function customTagForm(id, getSelection, select) {
    const form = document.getElementById(id + "-custom-tag-form");
    if (!form) return () => {};
    const input = document.getElementById(id + "-custom-tag");
    const status = document.getElementById(id + "-custom-tag-status");
    const reset = () => {
      input.value = "";
      input.removeAttribute("aria-invalid");
      status.textContent = "";
    };
    input.addEventListener("input", () => {
      input.removeAttribute("aria-invalid");
      status.textContent = "";
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const label = input.value.trim();
      const key = tagNameKey(label);
      let problem = customTagProblem(input.value);
      if (!problem && [...library.tags, ...sessionLabels(), ...getSelection()].some(value => tagNameKey(value) === key)) {
        problem = "A tag with that name already exists. Choose it from the list.";
      }
      if (problem) {
        input.setAttribute("aria-invalid", "true");
        ui.setText(status, problem);
        input.focus();
        return;
      }
      select(label);
      reset();
      ui.setText(status, 'Added and selected: {label}', { label });
      input.focus();
    });
    return reset;
  }

  document.addEventListener('video-tagger:session-cleared', () => {
    scaleChanged();
    if (tagLabelModal && !tagLabelModal.hidden) closeTagLabelModal();
    resetDraft();
  });

  function getCurrentTime() {
    if (!recordingClockAvailable()) return NaN;
    if (window.ytPlayer && typeof window.ytPlayer.getCurrentTime === 'function') {
      return window.ytPlayer.getCurrentTime();
    } else if (localVideo()) {
      return localVideo().currentTime;
    }
    return 0;
  }

  function seekPlayer(time) {
    if (window.ytPlayer && typeof window.ytPlayer.seekTo === 'function') {
      (window.ytPlayer.seekFromWorkspace || window.ytPlayer.seekTo).call(window.ytPlayer, time, true);
    } else if (localVideo()) {
      localVideo().currentTime = time;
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
      if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) closeRemarksModal();
    });
  }

  // Tag Label Modal
  let editingLabels = new Set();
  const editingScores = intervalScoring.editor(existingTagsList);
  const resetEditCustomTag = customTagForm("edit", () => editingLabels, label => {
    editingLabels.add(label);
    populateTagLabelOptions();
  });

  async function openTagLabelModal(index) {
    const tag = window._timelineTags[index];
    if (!tag || !tagLabelModal) return;
    editingTagIndex = index;
    editingLabels = new Set(storedLabels(tag.label));
    editingScores.reset(tag.scores);
    resetEditCustomTag();
    populateTagLabelOptions();
    tagLabelModal.hidden = false;
    tagLabelModal.querySelector("button")?.focus();
    try {
      await updateLibrary();
      if (!tagLabelModal.hidden && window._timelineTags[editingTagIndex] === tag) populateTagLabelOptions();
    } catch (error) { tagError(document.getElementById('edit-custom-tag-status'), error); }
  }

  function populateTagLabelOptions() {
    renderPicker(tagLabelOptionsList, editingLabels, (label, active) => {
      if (active) editingLabels.add(label);
      else editingLabels.delete(label);
      editingScores.render(editingLabels);
    });
    editingScores.render(editingLabels);
  }

  function closeTagLabelModal() {
    if (tagLabelModal) tagLabelModal.hidden = true;
    editingScores.reset();
    editingTagIndex = null;
    restoreRowFocus(".bench-tag-label");
  }

  if (tagLabelSaveBtn) {
    tagLabelSaveBtn.addEventListener("click", () => {
      const tag = window._timelineTags[editingTagIndex];
      if (!tag) return closeTagLabelModal();
      const scores = editingScores.commit(editingLabels);
      if (!scores) return;
      const before = Object.entries(tag.scores || {});
      const scoresChanged = before.length !== Object.keys(scores).length ||
        before.some(([label, value]) => intervalScoring.get(scores, label) !== value);
      const previous = new Set(storedLabels(tag.label));
      const added = [...editingLabels].filter(label => !previous.has(label));
      const removed = [...previous].filter(label => !editingLabels.has(label));
      if (added.length || removed.length) {
        // Keep raw fragments and duplicates from legacy data unless explicitly deselected.
        const scalar = typeof tag.label === "string";
        const raw = Array.isArray(tag.label) ? tag.label : scalar ? tag.label.split(";") : [];
        const labels = raw.filter(label => editingLabels.has(label) || !previous.has(label)).concat(added);
        if (!editingLabels.size) tag.label = "9999";
        else if (!previous.size) tag.label = added.length === 1 ? added[0] : added;
        else if (scalar && tag.label.includes(";")) tag.label = labels.join(";");
        else tag.label = Array.isArray(tag.label) || labels.length > 1 ? labels : labels[0];
      }
      if (added.length || removed.length || scoresChanged) {
        if (Object.keys(scores).length) tag.scores = scores;
        else delete tag.scores;
        window.markDirty();
        renderTagList();
        window.updateTimelineMarkers(window._timelineTags);
        window.updateTagSummary();
      }
      closeTagLabelModal();
    });
  }
  tagLabelCloseEls.forEach(el => el.addEventListener("click", closeTagLabelModal));
  tagLabelModal?.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.isComposing && event.keyCode !== 229) closeTagLabelModal();
  });

  const languageModal = document.getElementById('language-modal');
  const languageOptions = Array.from(languageModal.querySelectorAll('[data-language]'));
  let editingLanguageTag = null;
  function openLanguageModal(tag, index) {
    editingLanguageTag = tag;
    returnToRow = index;
    for (const option of languageOptions) {
      option.setAttribute('aria-pressed', String(tag.languages?.includes(option.dataset.language) || false));
    }
    languageModal.hidden = false;
    languageOptions[0].focus();
  }
  function closeLanguages() {
    languageModal.hidden = true;
    editingLanguageTag = null;
    restoreRowFocus('.bench-languages');
  }
  languageOptions.forEach(button => button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
  }));
  languageModal.querySelectorAll('[data-language-close]').forEach(button => button.addEventListener('click', closeLanguages));
  languageModal.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) closeLanguages();
  });
  document.getElementById('language-save-btn').addEventListener('click', () => {
    if (window._timelineTags.includes(editingLanguageTag)) {
      const selected = languageOptions.filter(button => button.getAttribute('aria-pressed') === 'true').map(button => button.dataset.language);
      if (LANGUAGE_OPTIONS.some(lang => Boolean(editingLanguageTag.languages?.includes(lang)) !== selected.includes(lang))) {
        const previous = editingLanguageTag.languages || [];
        editingLanguageTag.languages = previous.filter(lang => !LANGUAGE_OPTIONS.includes(lang) || selected.includes(lang))
          .concat(selected.filter(lang => !previous.includes(lang)));
        window.markDirty();
        renderTagRows();
      }
    }
    closeLanguages();
  });

  // Contain keyboard navigation in the four interval dialogs.
  for (const modal of [remarksModal, tagLabelModal, languageModal, addTagModal]) {
    modal.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || event.isComposing) return;
      const items = [...modal.querySelectorAll('button:enabled, textarea:enabled, input:enabled')]
        .filter(el => el.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  function renderTagList() {
    if (pickerSession !== window._timelineTags) {
      pickerSession = window._timelineTags;
      draftLabels = [];
      draftScores.reset();
      updateAddTagsButtonText();
    }
    renderInlineTags();
    renderTagRows();
  }

  function renderTagRows() {
    tagListBody.replaceChildren();
    const sortedTags = [...window._timelineTags].sort((a, b) => a.start - b.start);
    const count = document.getElementById('bench-tag-count');
    const empty = document.getElementById('bench-tag-empty');
    if (count) ui.setText(count, sortedTags.length === 1 ? '{count} interval' : '{count} intervals', { count: sortedTags.length });
    ui.setText(document.getElementById('review-toggle'), 'Review ({count})', {count: sortedTags.length});
    if (empty) empty.hidden = sortedTags.length > 0;
    document.getElementById('summary-empty')?.toggleAttribute('hidden', Boolean(sortedTags.length));
    document.getElementById('tag-summary-table')?.toggleAttribute('hidden', !sortedTags.length);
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

      const labels = (Array.isArray(tag.label) ? tag.label : [tag.label]).filter(label => label && label !== '9999');
      const labelText = (tag.scores ? storedLabels(tag.label).map(label => {
        const score = intervalScoring.get(tag.scores, label);
        return score === undefined ? label : ui.message('{label} (score: {score})', { label, score });
      }) : labels).join(', ') || ui.message('No labels');
      const editTag = rowButton(labelText, ui.message('Edit tags for interval {number}: {labels}', { number: index + 1, labels: labelText }),
        () => { returnToRow = index; openTagLabelModal(window._timelineTags.indexOf(tag)); }, 'bench-tag-label');
      const languageText = tag.languages?.map(language => ui.message(language)).join(', ') || ui.message('No languages');
      const languages = rowButton(languageText, ui.message('Edit languages for interval {number}: {languages}', { number: index + 1, languages: languageText }),
        () => openLanguageModal(tag, index), 'bench-languages');
      const remarks = typeof tag.remarks === 'string' ? tag.remarks.trim() : '';
      const editRemarks = rowButton(remarks || ui.message('Add remarks'), ui.message('Edit remarks for interval {number}{suffix}', { number: index + 1, suffix: remarks ? ': ' + remarks : '' }),
        () => { returnToRow = index; openRemarksModal(window._timelineTags.indexOf(tag)); }, 'bench-remarks');
      row.insertCell().append(editTag);
      row.insertCell().append(languages);
      row.insertCell().append(editRemarks);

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

  window.hasIntervalDraft = () => {
    return Boolean(tagInProgress || draftLabels.length ||
      window.sessionLanguages?.length || remarksInput?.value.trim());
  };

  function updateDraftActions() {
    addIntervalBtn.disabled = tagInProgress?.end == null;
    cancelIntervalBtn.disabled = !window.hasIntervalDraft();
    document.dispatchEvent(new Event('video-tagger:draft-change'));
  }

  function updateMarkStatus(message, values) {
    if (!markStatus) return;
    markStatus.toggleAttribute('data-pending', Boolean(tagInProgress));
    ui.setText(markStatus, message, values);
  }

  function resetDraft() {
    ++draftGeneration;
    clearTagSearch();
    tagInProgress = null;
    window.removeStartDotFromTimeline?.();
    draftLabels = [];
    draftScores.reset();
    setSessionLanguages([]);
    updateAddTagsButtonText();
    renderInlineTags();
    if (remarksInput) remarksInput.value = '';
    updateDraftActions();
    updateMarkStatus('Seek to the beginning, then mark start.');
  }

  window.renderTagList = renderTagList;
  document.addEventListener('interface-language-change', renderTagRows);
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
    const duration = window.ytPlayer ? window.ytPlayer.getDuration() : localVideo()?.duration;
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
    const duration = window.ytPlayer ? window.ytPlayer.getDuration() : localVideo()?.duration;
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
    updateMarkStatus('Draft interval: {time} – {end}', { time, end: formatTime(end, true) });
    if (moveFocus) addIntervalBtn.focus({ preventScroll: true });
  });

  addIntervalBtn.addEventListener('click', event => {
    if (tagInProgress?.end == null) return;
    const scores = draftScores.commit(draftLabels);
    if (!scores) return;
    const moveFocus = moveFocusAfterMark(event, addIntervalBtn);
    window._timelineTags.push({
      ...tagInProgress,
      label: draftLabels.length ? [...draftLabels] : ['9999'],
      ...(Object.keys(scores).length ? { scores } : {}),
      languages: window.getSessionLanguages(),
      remarks: remarksInput?.value.trim() || '',
    });
    resetDraft();
    startTagBtn.disabled = !recordingClockAvailable();
    if (moveFocus && !startTagBtn.disabled) startTagBtn.focus();
    updateMarkStatus('Interval added. Seek to the next start to mark another.');
    renderTagList();
    window.updateTimelineMarkers(window._timelineTags);
    window.updateTagSummary();
    window.markDirty();
  });

  window.discardIntervalDraft = () => {
    if (tagInProgress) startTagBtn.disabled = !recordingClockAvailable();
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
  
  function createTagPill(tagValue, isActive, clickHandler) {
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "preset-tag-pill";
    pill.dataset.tagValue = tagValue;
    pill.textContent = tagValue;
    pill.dir = "auto";
    pill.setAttribute("aria-pressed", String(isActive));
    if (isActive) pill.classList.add("active");
    pill.addEventListener("click", clickHandler);
    return pill;
  }



  function updateAddTagsButtonText() {
    draftScores.render(draftLabels);
    if (!openAddTagModalBtn) return;
    const preview = document.getElementById('draft-selected-tags');
    if (preview) {
      preview.textContent = draftLabels.join(', ');
      preview.title = preview.textContent;
      preview.hidden = !draftLabels.length;
    }
    if (draftLabels.length === 0) {
      ui.setText(openAddTagModalBtn, 'Browse tags');
    } else {
      ui.setText(openAddTagModalBtn, 'Browse tags ({count} selected)', { count: draftLabels.length });
    }
  }

  async function openPicker() {
    const opening = ++pickerOpening;
    const current = () => opening === pickerOpening && !addTagModal.hidden;
    clearTagSearch();
    pickerSearch.value = '';
    pickerStatus.replaceChildren();
    addTagModal.hidden = false;
    pickerSearch.focus();
    searchTags(true);
    try { await updateLibrary(); if (current()) searchTags(true); }
    catch (error) { if (current()) tagError(pickerStatus, error); }
  }
  function closePicker() {
    addTagModal.hidden = true;
    openAddTagModalBtn.focus({preventScroll:true});
  }
  const openLibrary = window.VideoTagger.tagging.initLibraryDialog({
    snapshot: () => library, refresh: updateLibrary, change: updateLibrary, compare: comparePickerLabels, reportError: tagError,
    returnToPicker() {
      const opening = ++pickerOpening;
      ++searchRevision;
      addTagModal.hidden = false;
      pickerStatus.replaceChildren();
      searchTags(true);
      manageButton.focus({preventScroll:true});
      return error => {
        if (addTagModal.hidden) return;
        searchTags(true);
        if (error && opening === pickerOpening) tagError(pickerStatus, error);
      };
    }
  });
  manageButton.onclick = () => { addTagModal.hidden = true; openLibrary(); };
  inlineManage.onclick = () => openLibrary(false, () => {
    if (inlineManage.getClientRects().length) inlineManage.focus({preventScroll:true});
    else if (openAddTagModalBtn.getClientRects().length) openAddTagModalBtn.focus({preventScroll:true});
    else document.getElementById('editor-toggle').focus({preventScroll:true});
    return error => { if (error) tagError(results, error); };
  });
  starterButton.onclick = () => { addTagModal.hidden = true; openLibrary(true); };
  openAddTagModalBtn.onclick = openPicker;
  addTagModal.querySelectorAll('[data-add-tag-close]').forEach(button => { button.onclick = closePicker; });
  addTagModal.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) closePicker();
  });
  updateLibrary().catch(() => { /* The search and manager retry and report read failures on demand. */ });
}

window.initTags = initTags;
})(window);
