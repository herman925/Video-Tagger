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
    if (!canExportSpreadsheet(tags, vid)) return;
    console.log('Export process started.'); // Log export start
    const csv = spreadsheetCsv(tags, videoSource, vid);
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

function spreadsheetCsv(tags, videoSource, vid) {
  const { header, rows, rawHeaders } = spreadsheetRows(tags, videoSource, vid, legacyCsvTime, true);
  const escapeCsv = value => `"${value.replace(/"/g, '""')}"`;
  // Quoting a CSV field alone does not prevent spreadsheet formula interpretation.
  // Normalize only for detection; keep the original text after a visible prefix that is not stripped as CSV quoting.
  const needsTextPrefix = value => /^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(value.normalize('NFKC')) ||
    /^[\p{Zs}\p{Cf}]*[\t\r\n]/u.test(value);
  const marker = '[text] ';
  // Strip exactly one marker to decode a protected value, including literal markers.
  const needsEncoding = value => value.startsWith(marker) || needsTextPrefix(value);
  const encode = value => needsEncoding(value) ? marker + value : value;
  const textCell = value => escapeCsv(encode(value));
  const names = header.map(encode);
  const key = name => name.normalize('NFKC').trim().toLowerCase();
  const fixedStart = SPREADSHEET_COLUMNS.recording.length + SPREADSHEET_COLUMNS.languages.length;
  const used = new Set([...names.slice(0, fixedStart), names.at(-1)].map(key));
  const compareRaw = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const preferred = new Map();
  const rank = i => rawHeaders[i] === header[i] ? 0 : 1;
  for (let i = fixedStart; i < names.length - 1; i++) {
    const k = key(names[i]);
    if (used.has(k)) continue;
    const previous = preferred.get(k);
    if (previous === undefined || rank(i) < rank(previous) ||
        (rank(i) === rank(previous) && compareRaw(rawHeaders[i], rawHeaders[previous]) < 0)) {
      preferred.set(k, i);
    }
  }
  const reserved = new Set(names.map(key));
  const nextSuffix = new Map();
  const csvHeader = names.map((base, i) => {
    let name = base;
    const k = key(base);
    if (i >= fixedStart && i < names.length - 1 && preferred.get(k) !== i) {
      // One forward-only suffix cursor per normalized base. Never steal an original name.
      let suffix = nextSuffix.get(k) ?? 2;
      do { name = `${base.trim()} [${suffix++}]`; } while (reserved.has(key(name)));
      nextSuffix.set(k, suffix);
      reserved.add(key(name));
    }
    return needsEncoding(header[i]) || /[,;"\t\r\n]/.test(name) ? escapeCsv(name) : name;
  });
  let csv = `${csvHeader.join(',')}\n`;
  for (const [source, id, start, end, startTime, endTime, ...rest] of rows) {
    const note = rest.pop();
    // Preserve the released double escaping for ordinary remarks only.
    const remarks = needsEncoding(note) ? textCell(note) : escapeCsv(note.replace(/"/g, '""'));
    csv += [textCell(source), textCell(id), start.toFixed(3), end.toFixed(3),
      startTime, endTime, ...rest, remarks].join(',') + '\n';
  }
  return csv;
}

function spreadsheetRows(tags, videoSource, vid, formatTimestamp, preserveLabelIdentity = false) {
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

  const scoredLabels = new Set(tags.flatMap(tag => Object.keys(tag.scores || {})));
  const scored = scoredLabels.size > 0;
  // The released normalization is unchanged unless scoring would merge distinct raw labels.
  const csvLabels = raw => !scored
    ? (Array.isArray(raw) ? raw : String(raw || '').split(';')).filter(label =>
        typeof label === 'string' && (Array.isArray(raw) ? label !== '9999' : label.trim() !== '9999') && label.trim())
    : intervalScoring.labels(raw);
  const exportLabels = tag => preserveLabelIdentity ? csvLabels(tag.label) : scored
    ? intervalScoring.labels(tag.label).map(label => scoredLabels.has(label) || scoredLabels.has(label.trim()) ? label : label.trim())
    : normalizeLabels(tag.label);
  const uniqueTagLabels = new Set(tags.flatMap(exportLabels));
  const display = label => preserveLabelIdentity && !scoredLabels.has(label) && !scoredLabels.has(label.trim()) ? label.trim() : label;
  const sortedTagLabels = Array.from(uniqueTagLabels).sort((a, b) =>
    display(a).localeCompare(display(b)) || (preserveLabelIdentity ? (a < b ? -1 : a > b ? 1 : 0) : 0));

  const reserved = new Set([...SPREADSHEET_COLUMNS.recording, ...SPREADSHEET_COLUMNS.languages,
    ...sortedTagLabels.map(display), SPREADSHEET_COLUMNS.remarks].map(name => name.trim().toLowerCase()));
  const scoreHeaders = new Map();
  const nextScoreSuffix = new Map();
  for (const label of sortedTagLabels) {
    if (!scoredLabels.has(label)) continue;
    const base = `${display(label)} (score)`;
    let name = base;
    const baseKey = base.trim().toLowerCase();
    let suffix = nextScoreSuffix.get(baseKey) ?? 2;
    while (reserved.has(name.trim().toLowerCase())) name = `${base} [${suffix++}]`;
    nextScoreSuffix.set(baseKey, suffix);
    reserved.add(name.trim().toLowerCase());
    scoreHeaders.set(label, name);
  }

  const headerParts = [
    ...SPREADSHEET_COLUMNS.recording,
    ...SPREADSHEET_COLUMNS.languages,
    ...sortedTagLabels.flatMap(label => scoreHeaders.has(label) ? [display(label), scoreHeaders.get(label)] : [display(label)]),
    SPREADSHEET_COLUMNS.remarks,
  ];

  const rows = tags
    .slice()
    .sort((a, b) => a.start - b.start)
    .map(tag => {
      const labels = new Set(exportLabels(tag));
      const tagPresence = sortedTagLabels.flatMap(label => {
        const flag = labels.has(label) ? 1 : 0;
        return scoreHeaders.has(label) ? [flag, intervalScoring.get(tag.scores, label) ?? ''] : [flag];
      });

      const languages = Array.isArray(tag.languages) ? tag.languages : [];
      const languagePresence = SPREADSHEET_COLUMNS.languages.map(language => languages.includes(language) ? 1 : 0);

      const remarks = (tag.remarks && tag.remarks.trim()) ? tag.remarks.trim() : '9999';
      return [videoSource, vid, tag.start || 0, tag.end || 0,
        formatTimestamp(tag.start), formatTimestamp(tag.end),
        ...languagePresence, ...tagPresence, remarks];
    });
  const rawHeaders = preserveLabelIdentity ? [
    ...SPREADSHEET_COLUMNS.recording, ...SPREADSHEET_COLUMNS.languages,
    ...sortedTagLabels.flatMap(label => scoreHeaders.has(label) ? [label, scoreHeaders.get(label)] : [label]),
    SPREADSHEET_COLUMNS.remarks,
  ] : undefined;
  return { header: headerParts, rows, rawHeaders };
}

function spreadsheetStem(vid) {
  const now = new Date();
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}_${vid || 'tags'}`;
}

function canExportSpreadsheet(tags, vid) {
  if (tags.length && vid) return true;
  ui.setText(document.getElementById('csv-status'), tags.length ? 'A Recording ID is required before exporting.' : 'No tags to export!');
  return false;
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
  if (!canExportSpreadsheet(tags, vid)) return;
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
