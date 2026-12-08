(() => {
  const invoke = window.__TAURI__.core.invoke;
  let usingDestination = false;
  let destination = null;
  const byId = (id) => document.getElementById(id);
  const show = (key, values) => ui.setText(byId('csv-status'), key, values);
  const message = (error) => typeof error === 'string' ? error : error?.message || 'The operation did not finish.';
  const showDestination = () => show('Spreadsheet folder: {destination}', { destination });

  async function run(action) {
    if (usingDestination) return;
    usingDestination = true;
    const actions = ['export-btn', 'export-xlsx-btn', 'choose-csv-folder', 'reset-csv-folder'].map(byId);
    actions.forEach(button => { button.disabled = true; });
    try {
      await action();
    } catch (error) {
      show('{reason}', () => ({ reason: ui.errorMessage(message(error)) }));
    } finally {
      actions.forEach(button => { button.disabled = false; });
      usingDestination = false;
    }
  }

  window.videoTaggerDesktop = Object.freeze({
    async exportCsv(stem, text) {
      await run(async () => {
        show('Saving CSV…');
        const path = await invoke('export_csv', { stem, text });
        show('Saved CSV to {path}', { path });
      });
    },
    async exportXlsx(stem, bytes) {
      await run(async () => {
        show('Saving Excel workbook…');
        // Raw Tauri IPC: UTF-8 filename stem, a NUL separator, then workbook bytes.
        const name = new TextEncoder().encode(stem.replaceAll('\0', '_').slice(0, 120));
        const payload = new Uint8Array(name.length + 1 + bytes.length);
        payload.set(name);
        payload.set(bytes, name.length + 1);
        const path = await invoke('export_xlsx', payload);
        show('Saved Excel workbook to {path}', { path });
      });
    },
  });

  document.addEventListener('DOMContentLoaded', () => {
    byId('choose-csv-folder').addEventListener('click', () => run(async () => {
      const folder = await invoke('choose_csv_folder', { locale: document.documentElement.lang });
      if (folder !== null) destination = folder;
      if (destination !== null) showDestination();
    }));
    byId('reset-csv-folder').addEventListener('click', () => run(async () => {
      destination = await invoke('reset_csv_folder');
      showDestination();
    }));
    run(async () => {
      destination = await invoke('csv_folder');
      showDestination();
    });
  });
})();
