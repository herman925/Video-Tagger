// Save tagging session to JSON
function initSaveLoad() {
  const saveBtn = document.getElementById('save-btn');
  if (!saveBtn) return;
  const saveStatus = document.getElementById('session-save-status');
  const showSaveStatus = (message, values) => ui.setText(saveStatus, message, values);
  document.addEventListener('video-tagger:session-cleared', () => showSaveStatus(''));

  saveBtn.addEventListener('click', async () => {
    if (saveBtn.disabled) return;
    const tags = window._timelineTags;
    const videoSource = window.currentVideoSource;
    const vid = (window.currentVID || '').trim();

    if (!vid) {
      alert(ui.message('A Recording ID is required before saving the session.'));
      return;
    }

    const processedTags = (tags || []).slice().map(tag => {
      const languages = Array.isArray(tag.languages) ? tag.languages.filter(Boolean) : [];
      return {
        start: tag.start,
        end: tag.end,
        label: tag.label || '9999',
        languages: languages.slice(),
        remarks: tag.remarks || '',
        ...(tag.scores && Object.keys(tag.scores).length ? { scores: tag.scores } : {})
      };
    });

    const revision = window.getSessionRevision();
    function saveFeedback(key, values, hasDraft = window.hasIntervalDraft?.()) {
      showSaveStatus(key, () => ({ ...values, notice: hasDraft ? ' ' + ui.message('The interval draft is not included.') : '' }));
    }
    // Loading media or JSON replaces the tags array, even for the same filename.
    const sameSession = () => window._timelineTags === tags && window.currentVideoSource === videoSource;
    const scoreScale = window.sessionScoreScale ?? (processedTags.some(tag => tag.scores) ? intervalScoring.current() : undefined);
    const json = JSON.stringify({ videoSource: videoSource || '', vid, scoreScale, tags: processedTags }, null, 2);
    const now = new Date();
    const y = String(now.getFullYear());
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const safeVID = Array.from(vid.replace(/[\x00-\x1f\x7f-\x9f<>:"/\\|?*]/g, '_')).slice(0, 100).join('');
    const filename = `${y}${m}${d}_${safeVID}.json`;

    saveBtn.disabled = true;
    showSaveStatus('Saving session…');
    try {
      let destination, savedHandle;
      if (window.__TAURI__?.core?.invoke) {
        destination = await window.__TAURI__.core.invoke('save_session_json', { filename, text: json, locale: document.documentElement.lang });
        if (destination === null) {
          if (sameSession()) showSaveStatus('No file selected or saved.');
          return;
        }
      } else if (typeof window.showSaveFilePicker === 'function') {
        let file;
        try {
          file = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: ui.message('Video Tagger session'), accept: { 'application/json': ['.json'] } }],
          });
        } catch (error) {
          if (error?.name !== 'AbortError') throw error;
          if (sameSession()) showSaveStatus('Save canceled.');
          return;
        }
        const stream = await file.createWritable();
        try {
          await stream.write(json);
          await stream.close();
        } catch (error) {
          try { await stream.abort(); } catch { /* The stream may already be closed. */ }
          throw error;
        }
        destination = file.name;
        savedHandle = file;
      } else {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        try {
          link.click();
          saveFeedback('Download requested: {filename}. Check your browser’s Downloads to verify it finished.{notice}', { filename });
        } finally {
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 0);
        }
        return;
      }
      if (typeof destination !== 'string' || !destination) throw new Error('No saved filename was confirmed.');
      await window.VideoTagger.core.rememberSession?.(destination, savedHandle);
      if (!sameSession()) return;
      if (window.getSessionRevision() === revision) {
        window.markSaved();
        const hasDraft = window.hasIntervalDraft?.();
        saveFeedback(hasDraft ? 'Saved committed intervals: {destination}.{notice}' : 'Saved session: {destination}', { destination }, hasDraft);
      } else {
        saveFeedback('Saved earlier session snapshot: {destination}. Newer edits are still unsaved.{notice}', { destination });
      }
    } catch (error) {
      if (sameSession()) {
        const detail = typeof error === 'string' ? error : error?.message;
        showSaveStatus('Could not confirm the session save.{detail}', () => ({ detail: detail ? ' ' + ui.errorMessage(detail) : '' }));
      }
    } finally {
      saveBtn.disabled = false;
    }
  });

}

function parseSession(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Invalid session file.'); }
  if (!data || !Array.isArray(data.tags)) throw new Error('Invalid session file.');
  const vid = data.vid ?? '';
  const source = data.videoSource ?? '';
  if (typeof vid !== 'string' || typeof source !== 'string') throw new Error('Invalid recording details.');
  let scoreScale;
  if (Object.hasOwn(data, 'scoreScale')) {
    if (!intervalScoring.validScale(data.scoreScale)) throw new Error('Invalid score scale.');
    const { min, max, step } = data.scoreScale;
    scoreScale = { min, max, step };
  }
  const tags = data.tags.map(tag => {
    if (!tag || typeof tag !== 'object') throw new Error('Invalid interval.');
    const { start, end } = tag;
    const label = tag.label ?? '9999';
    const remarks = tag.remarks ?? '';
    const labels = Array.isArray(label) ? label : [label];
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start ||
        !labels.every(value => typeof value === 'string') || typeof remarks !== 'string') {
      throw new Error('Invalid interval.');
    }
    const scores = tag.scores;
    if (Object.hasOwn(tag, 'scores')) {
      const selected = new Set(intervalScoring.labels(label));
      // An older score may be outside today's scale; never coerce or discard it.
      if (!scores || typeof scores !== 'object' || Array.isArray(scores) ||
          Object.entries(scores).some(([label, score]) => !selected.has(label) || !Number.isFinite(score))) {
        throw new Error('Invalid interval scores.');
      }
    }
    return {
      ...(scores && Object.keys(scores).length ? { scores } : {}),
      start, end, label: label || '9999', remarks,
      languages: Array.isArray(tag.languages) ? tag.languages.filter(l => window.LANGUAGE_OPTIONS.includes(l)) : [],
    };
  });
  return { source, vid: vid.trim(), tags, ...(scoreScale ? { scoreScale } : {}) };
}
