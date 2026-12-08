// Fixed spreadsheet columns also reserve tag names in the picker.
const SPREADSHEET_COLUMNS = {
  recording: [
    'Video Source', 'VID', 'Start (s)', 'End (s)',
    'Start (HH:MM:SS.mmm)', 'End (HH:MM:SS.mmm)',
  ],
  languages: ['Cantonese', 'English', 'Mandarin'],
  remarks: 'Remarks',
};

// Utility functions (e.g., time formatting)
function formatTime(seconds) {
  const h = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const s = String(Math.floor(seconds % 60)).padStart(2, '0');
  return `${h}:${m}:${s}`;
}
