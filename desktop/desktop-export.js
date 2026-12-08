(() => {
  const invoke = window.__TAURI__.core.invoke;
  let usingDestination = false;
  const byId = (id) => document.getElementById(id);
  const show = (key, values) => ui.setText(byId('csv-status'), key, values);
  const message = (error) => typeof error === 'string' ? error : error?.message || 'The operation did not finish.';
  const showFolder = (folder) => { byId('csv-folder').textContent = folder; };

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
      show('');
      const folder = await invoke('choose_csv_folder', { locale: document.documentElement.lang });
      if (folder !== null) showFolder(folder);
    }));
    byId('reset-csv-folder').addEventListener('click', () => run(async () => {
      show('');
      showFolder(await invoke('reset_csv_folder'));
    }));
    run(async () => {
      try {
        showFolder(await invoke('csv_folder'));
      } catch (error) {
        ui.setText(byId('csv-folder'), 'Unavailable');
        throw error;
      }
    });
  });
})();
