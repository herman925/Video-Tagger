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
      alert(ui.message('VID is required before saving the session.'));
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
          showSaveStatus('Download requested: {filename}. Check your browser’s Downloads to verify it finished.', { filename });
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
        showSaveStatus('Saved session: {destination}', { destination });
      } else {
        showSaveStatus('Saved earlier session snapshot: {destination}. Newer edits are still unsaved.', { destination });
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
          window._timelineTags = data.tags.map(tag => ({
            start: typeof tag.start === 'number' ? tag.start : 0,
            end: typeof tag.end === 'number' ? tag.end : 0,
            label: tag.label || '9999',
            languages: Array.isArray(tag.languages) ? tag.languages.filter(l => window.LANGUAGE_OPTIONS.includes(l)) : [],
            remarks: tag.remarks || ''
          }));
          window.currentVideoSource = data.videoSource || '';
          window.currentVID = (data.vid || '').trim();
          const vidInput = document.getElementById('vid-input');
          if (vidInput) vidInput.value = window.currentVID;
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
