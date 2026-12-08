// Library edits do not touch the interval draft or the media controller.
window.VideoTagger.tagging.initLibraryDialog = function ({snapshot, refresh, change, returnToPicker, compare}) {
  const lib = window.VideoTagger.tagging.library;
  const id = name => document.getElementById('library-' + name);
  const modal = document.getElementById('manage-tags-modal');
  const form = id('form'), input = id('input'), status = id('status');
  let menu, renaming, archived = false, busy = false, composing = false;

  function report(error) {
    ui.setText(status, 'Could not update tags: {detail}', () => ({detail: ui.errorMessage(error.message || String(error))}));
  }
  function closeMenu(restoreFocus = false) {
    if (!menu) return;
    menu.panel.hidden = true;
    menu.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) menu.trigger.focus();
    menu = undefined;
  }
  function toggleMenu(trigger, panel) {
    const opening = panel.hidden;
    closeMenu();
    if (!opening) return;
    form.hidden = id('starters').hidden = true;
    menu = {trigger, panel};
    trigger.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    panel.querySelector('button').focus();
  }
  function resetTools() {
    closeMenu();
    form.hidden = id('starters').hidden = true;
    status.replaceChildren();
    input.value = '';
    input.removeAttribute('aria-invalid');
    renaming = undefined;
  }
  function showStarters() {
    resetTools();
    id('starters').hidden = false;
    (id('starters').querySelector('button:enabled') || id('add')).focus();
  }
  function edit(label) {
    resetTools();
    renaming = label;
    input.value = label ?? '';
    form.hidden = false;
    input.focus();
    input.select();
  }
  function action(key, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    ui.setText(button, key);
    button.addEventListener('click', callback);
    return button;
  }
  function render() {
    closeMenu();
    const state = snapshot();
    const labels = archived ? state.archived : state.tags;
    id('back').hidden = !archived;
    id('add').hidden = id('more').hidden = archived;
    id('archived').disabled = !state.archived.length;
    ui.setText(id('title'), archived ? 'Archived tags' : 'Manage tags');
    id('empty').hidden = labels.length > 0;
    ui.setText(id('empty'), archived ? 'No archived tags.' : 'No reusable tags yet.');
    id('empty-starter').hidden = archived || labels.length > 0;
    id('general').disabled = state.packs.includes('general');
    id('legacy').disabled = state.packs.includes('legacy');
    id('list').replaceChildren(...[...labels].sort(compare).map(label => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'library-name';
      name.dir = 'auto';
      name.textContent = label;
      row.append(name);
      if (archived) {
        row.append(action('Restore', () => apply(state => lib.restore(state, label), 'Tag restored.')));
      } else {
        const panel = document.createElement('div');
        panel.className = 'library-actions';
        panel.hidden = true;
        const trigger = action('⋯', () => toggleMenu(trigger, panel));
        trigger.className = 'library-row-more';
        ui.setAttr(trigger, 'aria-label', 'More actions for {label}', {label});
        trigger.setAttribute('aria-expanded', 'false');
        panel.append(action('Rename', () => edit(label)), action('Archive', () => apply(state => lib.archive(state, label), 'Tag archived.')));
        row.append(trigger, panel);
      }
      return row;
    }));
  }
  async function apply(editState, success) {
    if (busy) return;
    busy = true;
    try {
      await change(editState);
      resetTools();
      render();
      ui.setText(status, success);
      if (!modal.hidden) (archived ? id('back') : id('add')).focus();
    } catch (error) {
      report(error);
      if (!form.hidden) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
    } finally { busy = false; }
  }
  id('add').onclick = () => edit();
  id('cancel').onclick = () => { resetTools(); id('add').focus(); };
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; });
  form.onsubmit = event => {
    event.preventDefault();
    if (composing) return;
    const label = input.value, previous = renaming;
    apply(state => previous === undefined ? lib.create(state, label) : lib.rename(state, previous, label), 'Tag saved.');
  };
  id('more').onclick = event => toggleMenu(event.currentTarget, id('menu'));
  for (const button of modal.querySelectorAll('[data-starters]')) button.onclick = showStarters;
  id('general').onclick = () => apply(state => lib.add(state, lib.general, 'general'), 'Starter tags loaded.');
  id('legacy').onclick = async () => {
    try {
      const response = await fetch('data/preset_tags.txt');
      if (!response.ok) throw Error('Could not read the bundled tags.');
      const labels = (await response.text()).split(/\r?\n/).filter(Boolean);
      if (!labels.length) throw Error('Could not read the bundled tags.');
      await apply(state => lib.add(state, labels, 'legacy'), 'Starter tags loaded.');
    } catch (error) { report(error); }
  };
  id('import').onclick = () => { resetTools(); id('more').focus(); id('file').click(); };
  id('file').onchange = async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > lib.maxBytes) throw Error('Tag packs must be 64 KiB or smaller.');
      const labels = lib.parsePack(await file.text());
      await apply(state => lib.add(state, labels), 'Tag pack imported.');
    } catch (error) { report(error); }
  };
  id('archived').onclick = () => { resetTools(); archived = true; render(); id('back').focus(); };
  id('back').onclick = () => { resetTools(); archived = false; render(); id('more').focus(); };
  function close() {
    resetTools();
    modal.hidden = true;
    returnToPicker();
  }
  for (const button of modal.querySelectorAll('[data-library-close]')) button.onclick = close;
  modal.addEventListener('click', event => {
    if (menu && event.target !== menu.trigger && !menu.panel.contains(event.target)) closeMenu();
  });
  modal.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (menu) closeMenu(true);
      else if (!form.hidden || !id('starters').hidden) { resetTools(); id('add').focus(); }
      else close();
    }
  });
  return async function open(startWithPacks = false) {
    archived = false;
    resetTools();
    render();
    modal.hidden = false;
    id('add').focus();
    try {
      await refresh();
      if (modal.hidden) return;
      render();
      if (startWithPacks) showStarters();
    } catch (error) { report(error); }
  };
};
