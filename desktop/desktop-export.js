(() => {
  const invoke = window.__TAURI__.core.invoke;
  let usingDestination = false;
  let destination = null;
  let retry = null;
  const byId = (id) => document.getElementById(id);
  const show = (key, values) => ui.setText(byId('csv-status'), key, values);
  const message = (error) => typeof error === 'string' ? error : error?.message || 'The operation did not finish.';
  const showDestination = () => show('Spreadsheet folder: {destination}', { destination });

  function setRetry(action) {
    retry = action;
    ui.setText(byId('choose-csv-folder'), retry ? 'Choose folder and retry' : 'Choose folder');
    ui.setText(byId('reset-csv-folder'), retry ? 'Use default folder and retry' : 'Use default folder');
    byId('cancel-export-retry').hidden = !retry;
  }

  async function write(command, payload, savingMessage, savedMessage) {
    setRetry(null);
    show(savingMessage);
    try {
      const path = await invoke(command, payload);
      show(savedMessage, { path });
    } catch (error) {
      if (message(error) !== 'spreadsheet_destination_unavailable') throw error;
      setRetry(() => write(command, payload, savingMessage, savedMessage));
      show('Could not write the spreadsheet to the selected folder. Choose another folder or use the default to retry.');
    }
  }

  async function useDestination(folder) {
    destination = folder;
    if (retry) await retry();
    else showDestination();
  }

  async function run(action) {
    if (usingDestination) return;
    usingDestination = true;
    const actions = ['export-btn', 'export-xlsx-btn', 'choose-csv-folder', 'reset-csv-folder', 'cancel-export-retry'].map(byId);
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
      await run(() => write('export_csv', { stem, text }, 'Saving CSV…', 'Saved CSV to {path}'));
    },
    async exportXlsx(stem, bytes) {
      await run(async () => {
        // Raw Tauri IPC: UTF-8 filename stem, a NUL separator, then workbook bytes.
        const name = new TextEncoder().encode(stem.replaceAll('\0', '_').slice(0, 120));
        const payload = new Uint8Array(name.length + 1 + bytes.length);
        payload.set(name);
        payload.set(bytes, name.length + 1);
        await write('export_xlsx', payload, 'Saving Excel workbook…', 'Saved Excel workbook to {path}');
      });
    },
  });

  document.addEventListener('DOMContentLoaded', () => {
    byId('choose-csv-folder').addEventListener('click', () => run(async () => {
      const folder = await invoke('choose_csv_folder', { locale: document.documentElement.lang });
      if (folder !== null) await useDestination(folder);
      else if (!retry && destination !== null) showDestination();
    }));
    byId('reset-csv-folder').addEventListener('click', () => run(async () => {
      await useDestination(await invoke('reset_csv_folder'));
    }));
    byId('cancel-export-retry').addEventListener('click', async () => {
      await run(() => {
        setRetry(null);
        if (destination !== null) showDestination();
        else show('Spreadsheet export canceled.');
      });
      byId('choose-csv-folder').focus({ preventScroll: true });
    });
    run(async () => {
      destination = await invoke('csv_folder');
      showDestination();
    });
  });
})();
