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
        remarks: tag.remarks || ''
      };
    });

    const revision = window.getSessionRevision();
    function saveFeedback(key, values, hasDraft = window.hasIntervalDraft?.()) {
      showSaveStatus(key, () => ({ ...values, notice: hasDraft ? ' ' + ui.message('The interval draft is not included.') : '' }));
    }
    // Loading media or JSON replaces the tags array, even for the same filename.
    const sameSession = () => window._timelineTags === tags && window.currentVideoSource === videoSource;
    const json = JSON.stringify({ videoSource: videoSource || '', vid, tags: processedTags }, null, 2);
    const now = new Date();
    const y = String(now.getFullYear());
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const safeVID = Array.from(vid.replace(/[\x00-\x1f\x7f-\x9f<>:"/\\|?*]/g, '_')).slice(0, 100).join('');
    const filename = `${y}${m}${d}_${safeVID}.json`;

    saveBtn.disabled = true;
    showSaveStatus('Saving session…');
    try {
      let destination;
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

  // Load functionality
  const loadBtn = document.getElementById('load-btn');
  if (!loadBtn) return;
  loadBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function(evt) {
        try {
          const data = JSON.parse(evt.target.result);
          if (!data.tags || !Array.isArray(data.tags)) throw new Error('Invalid session file.');
          const vid = data.vid ?? '';
          const source = data.videoSource ?? '';
          if (typeof vid !== 'string' || typeof source !== 'string') throw new Error('Invalid recording details.');
          const tags = data.tags.map(tag => {
            const { start, end } = tag;
            const label = tag.label ?? '9999';
            const remarks = tag.remarks ?? '';
            const labels = Array.isArray(label) ? label : [label];
            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start ||
                !labels.every(value => typeof value === 'string') || typeof remarks !== 'string') {
              throw new Error('Invalid interval.');
            }
            return {
              start, end, label: label || '9999', remarks,
              languages: Array.isArray(tag.languages) ? tag.languages.filter(l => window.LANGUAGE_OPTIONS.includes(l)) : [],
            };
          });
          // Replace both parts of the session only after the whole file is valid.
          window.discardIntervalDraft?.();
          window._timelineTags = tags;
          window.currentVideoSource = source;
          window.currentVID = vid.trim();
          const vidInput = document.getElementById('vid-input');
          if (vidInput) vidInput.value = window.currentVID;
          window.VideoTagger?.core?.keepRecordingId?.();
          if (typeof window.renderTagList === 'function') window.renderTagList();
          if (typeof window.updateTimelineMarkers === 'function') window.updateTimelineMarkers(window._timelineTags);
          if (typeof window.updateTagSummary === 'function') window.updateTagSummary();
          window.markSaved();
          showSaveStatus('');
          alert(ui.message('Session loaded!'));
        } catch (err) {
          alert(ui.message('Failed to load session: {reason}', { reason: ui.message(err.message) }));
        }
      };
      reader.readAsText(file);
    });
    input.click();
  });
}
