/* Presentation state only. Keep the media element, draft and interval rows mounted. */
document.addEventListener('DOMContentLoaded', () => {
  const core = window.VideoTagger.core;
  const body = document.body;
  const drawer = document.getElementById('workspace-review');
  if (!drawer) return;
  const reviewToggle = document.getElementById('review-toggle');
  const closeReview = document.getElementById('review-close');
  const editorToggle = document.getElementById('editor-toggle');
  const fields = document.getElementById('draft-fields');
  const tabs = [...drawer.querySelectorAll('[role="tab"]')];
  let layout = 'workbench';
  let review = 'list';
  let reviewOpen = false;
  let editorOpen = false;
  let hadDraft = false;

  function render() {
    const focus = layout === 'focus';
    body.dataset.layout = layout;
    body.dataset.review = review;
    closeReview.hidden = editorToggle.hidden = !focus;
    if (focus) reviewToggle.setAttribute('aria-expanded', String(reviewOpen));
    else reviewToggle.removeAttribute('aria-expanded');
    editorToggle.setAttribute('aria-expanded', String(editorOpen));
    ui.setText(editorToggle, editorOpen ? 'Collapse draft' : 'Edit draft');
    drawer.hidden = focus && !reviewOpen;
    fields.hidden = focus && !editorOpen;
    tabs.forEach((tab, index) => {
      const selected = (index === 0) === (review === 'list');
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    });
  }

  core.getLayout = () => layout;
  core.getReview = () => review;
  core.setLayout = value => {
    if (value !== 'workbench' && value !== 'focus') return;
    if (layout !== value) {
      layout = value;
      editorOpen = fields.contains(document.activeElement) || Boolean(window.hasIntervalDraft?.());
      if (layout === 'focus' && drawer.contains(document.activeElement)) reviewOpen = true;
      render();
      document.dispatchEvent(new Event('video-tagger:layout-change'));
    }
  };
  core.setReview = value => {
    if (value !== 'list' && value !== 'summary') return;
    review = value;
    reviewOpen = true;
    render();
    document.dispatchEvent(new Event('video-tagger:layout-change'));
  };
  reviewToggle.addEventListener('click', () => {
    reviewOpen = layout !== 'focus' || !reviewOpen;
    render();
    if (reviewOpen) tabs.find(tab => tab.tabIndex === 0).focus();
  });
  function dismissReview() {
    reviewOpen = false;
    render();
    reviewToggle.focus();
  }
  closeReview.addEventListener('click', dismissReview);
  drawer.addEventListener('keydown', event => {
    if (event.key === 'Escape' && layout === 'focus' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      dismissReview();
    }
  });
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => core.setReview(index === 0 ? 'list' : 'summary'));
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = 1 - index;
      else return;
      event.preventDefault();
      tabs[next].click();
      tabs[next].focus();
    });
  });
  editorToggle.addEventListener('click', () => { editorOpen = !editorOpen; render(); });
  document.addEventListener('video-tagger:draft-change', () => {
    const hasDraft = Boolean(window.hasIntervalDraft?.());
    if (hasDraft !== hadDraft) {
      hadDraft = hasDraft;
      editorOpen = hasDraft || fields.contains(document.activeElement);
      render();
    }
  });
  render();
});
