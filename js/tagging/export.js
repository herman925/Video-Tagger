// Export logic for Video Tagger (interval tags, with video source)

// Store the handler function to allow removal
let exportClickHandler = null;

function initExport() {
  console.log('initExport called'); // Log initExport call
  const exportBtn = document.getElementById('export-btn');
  if (!exportBtn) {
    console.error('Export button not found!');
    return; // Exit if button not found
  }

  // Define the handler function
  exportClickHandler = () => {
    console.log('Export button clicked!'); // Log click event
    const tags = window._timelineTags || [];
    const videoSource = window.currentVideoSource || '';
    const vid = (window.currentVID || '').trim();
    if (!tags.length) {
      alert(ui.message('No tags to export!'));
      return;
    }
    if (!vid) {
      alert(ui.message('A Recording ID is required before exporting.'));
      return;
    }
    console.log('Export process started.'); // Log export start
    const { header, rows } = spreadsheetRows(tags, videoSource, vid, legacyCsvTime);
    const escapeCsv = (value) => `"${String(value || '').replace(/"/g, '""')}"`;
    let csv = `${header.join(',')}\n`;
    for (const [source, id, start, end, startTime, endTime, ...rest] of rows) {
      // Keep the released CSV bytes, including the legacy double escape in remarks.
      const remarks = escapeCsv(rest.pop().replace(/"/g, '""'));
      csv += [escapeCsv(source), escapeCsv(id), start.toFixed(3), end.toFixed(3),
        startTime, endTime, ...rest, remarks].join(',') + '\n';
    }
    // Add UTF-8 BOM for Excel/Unicode compatibility
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = spreadsheetStem(vid);
    a.download = `${base}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    reportSpreadsheetDownload(a.download);
    console.log('Export process finished.'); // Log export end
  };

  // Remove any existing listener before adding the new one
  if (exportClickHandler) {
      console.log('Removing existing export click listener.');
      exportBtn.removeEventListener('click', exportClickHandler);
  }
  console.log('Adding new export click listener.');
  exportBtn.addEventListener('click', exportClickHandler);

  const excelBtn = document.getElementById('export-xlsx-btn');
  if (excelBtn) excelBtn.addEventListener('click', exportExcel);
}

function spreadsheetRows(tags, videoSource, vid, formatTimestamp) {
  const normalizeLabels = (raw) => {
    if (Array.isArray(raw)) {
      return raw.filter(label => label && label !== '9999').map(label => String(label).trim()).filter(Boolean);
    }
    if (raw && raw !== '9999') {
      return String(raw)
        .split(';')
        .map(part => part.trim())
        .filter(part => part && part !== '9999');
    }
    return [];
  };

  const uniqueTagLabels = new Set();
  tags.forEach(tag => {
    normalizeLabels(tag.label).forEach(label => uniqueTagLabels.add(label));
  });
  const sortedTagLabels = Array.from(uniqueTagLabels).sort((a, b) => a.localeCompare(b));

  const headerParts = [
    'Video Source',
    'VID',
    'Start (s)',
    'End (s)',
    'Start (HH:MM:SS.mmm)',
    'End (HH:MM:SS.mmm)',
    'Cantonese',
    'English',
    'Mandarin',
    ...sortedTagLabels,
    'Remarks'
  ];

  const rows = tags
    .slice()
    .sort((a, b) => a.start - b.start)
    .map(tag => {
      const labels = normalizeLabels(tag.label);
      const tagPresence = sortedTagLabels.map(label => labels.includes(label) ? 1 : 0);

      // Languages as 0/1 columns
      const languages = Array.isArray(tag.languages) ? tag.languages : [];
      const cantonese = languages.includes('Cantonese') ? 1 : 0;
      const english = languages.includes('English') ? 1 : 0;
      const mandarin = languages.includes('Mandarin') ? 1 : 0;

      const remarks = (tag.remarks && tag.remarks.trim()) ? tag.remarks.trim() : '9999';
      return [videoSource, vid, tag.start || 0, tag.end || 0,
        formatTimestamp(tag.start), formatTimestamp(tag.end),
        cantonese, english, mandarin, ...tagPresence, remarks];
    });
  return { header: headerParts, rows };
}

function spreadsheetStem(vid) {
  const now = new Date();
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}_${vid || 'tags'}`;
}

function reportSpreadsheetDownload(filename) {
  ui.setText(document.getElementById('csv-status'), 'Download requested: {filename}. Check your browser’s downloads for the destination and result.', { filename });
}

function legacyCsvTime(seconds) {
  const h = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const s = String(Math.floor(seconds % 60)).padStart(2, '0');
  const ms = String(Math.floor((seconds % 1) * 1000)).padStart(3, '0');
  return `${h}:${m}:${s}.${ms}`;
}

function workbookTime(seconds) {
  const totalMs = Math.round(seconds * 1000);
  const h = String(Math.floor(totalMs / 3600000)).padStart(2, '0');
  const m = String(Math.floor(totalMs / 60000) % 60).padStart(2, '0');
  const s = String(Math.floor(totalMs / 1000) % 60).padStart(2, '0');
  const ms = String(totalMs % 1000).padStart(3, '0');
  return `${h}:${m}:${s}.${ms}`;
}

async function exportExcel() {
  const tags = window._timelineTags || [];
  const vid = (window.currentVID || '').trim();
  const status = document.getElementById('csv-status');
  if (!tags.length || !vid) {
    ui.setText(status, tags.length ? 'A Recording ID is required before exporting.' : 'No tags to export!');
    return;
  }
  try {
    const { header, rows } = spreadsheetRows(tags, window.currentVideoSource || '', vid, workbookTime);
    const bytes = createTagWorkbook(header, rows);
    const stem = spreadsheetStem(vid);
    if (window.videoTaggerDesktop) {
      await window.videoTaggerDesktop.exportXlsx(stem, bytes);
      return;
    }
    const file = `${stem}.xlsx`;
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = file;
      document.body.appendChild(a);
      try { a.click(); } finally { document.body.removeChild(a); }
    } finally {
      URL.revokeObjectURL(url);
    }
    reportSpreadsheetDownload(file);
  } catch (error) {
    ui.setText(status, 'Could not export Excel: {detail}', () => ({ detail: ui.errorMessage(String(error.message || error)) }));
  }
}
