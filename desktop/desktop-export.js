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
    const folderButtons = [byId('choose-csv-folder'), byId('reset-csv-folder')];
    folderButtons.forEach(button => { button.disabled = true; });
    try {
      await action();
    } catch (error) {
      show('{reason}', () => ({ reason: ui.errorMessage(message(error)) }));
    } finally {
      folderButtons.forEach(button => { button.disabled = false; });
      usingDestination = false;
    }
  }

  window.videoTaggerDesktop = Object.freeze({
    async exportCsv(stem, text) {
      await run(async () => {
        const button = byId('export-btn');
        button.disabled = true;
        show('Saving CSV…');
        try {
          const path = await invoke('export_csv', { stem, text });
          show('Saved CSV to {path}', { path });
        } finally {
          button.disabled = false;
        }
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
