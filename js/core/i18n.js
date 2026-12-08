// Bind only application markup and explicit presentation messages. Session values never enter this registry.
const ui = (() => {
  const bindings = new WeakMap();
  const messageKeys = {
    "recording.id": "Recording ID",
    "interval.languages": "Interval languages",
    "shortcuts.title": "Keyboard Shortcuts",
    "shortcuts.close": "Close",
    "shortcuts.playPause": "Play/Pause",
    "shortcuts.markStart": "Mark draft start",
    "shortcuts.markEnd": "Mark draft end (does not add interval)",
    "shortcuts.show": "Show Help",
    "shortcuts.seekBack1": "Seek Backward (1s)",
    "shortcuts.seekForward1": "Seek Forward (1s)",
    "shortcuts.seekBack5": "Seek Backward (5s)",
    "shortcuts.seekForward5": "Seek Forward (5s)",
    "shortcuts.seekBack30": "Seek Backward (30s)",
    "shortcuts.seekForward30": "Seek Forward (30s)"
  };
  const supported = ['en', 'zh-Hant', 'zh-Hans'];
  let locale = 'en';

  function message(key, values = {}) {
    const source = key.trim();
    const pair = Object.hasOwn(interfaceMessages, source) ? interfaceMessages[source] : undefined;
    const translation = locale === 'zh-Hant' ? pair?.[0] : locale === 'zh-Hans' ? pair?.[1] : undefined;
    const format = translation ? key.replace(source, () => translation) : key;
    return format.replace(/\{(\w+)\}/g, (token, name) => Object.hasOwn(values, name) ? values[name] : token);
  }

  // Native commands also return OS diagnostics and paths embedded in fixed application messages.
  const diagnosticTemplates = Object.keys(interfaceMessages).filter(key => key.includes('{detail}'));
  function errorMessage(text) {
    if (Object.hasOwn(interfaceMessages, text)) return message(text);
    for (const template of diagnosticTemplates) {
      const [prefix, suffix] = template.split('{detail}');
      if (text.startsWith(prefix) && text.endsWith(suffix)) {
        const detail = text.slice(prefix.length, text.length - suffix.length);
        return message(template, { detail: message(detail) });
      }
    }
    return text;
  }

  function bind(node, attr, key, values) {
    if (!bindings.has(node)) bindings.set(node, new Map());
    bindings.get(node).set(attr, { key, values });
    render(node, attr, key, values);
  }

  function render(node, attr, key, values) {
    const value = message(key, typeof values === 'function' ? values() : values);
    if (attr) {
      if (node.getAttribute(attr) !== value) node.setAttribute(attr, value);
    } else if (node.data !== value) node.data = value;
  }

  function setText(element, key, values) {
    if (!element) return;
    if (element.childNodes.length !== 1 || element.firstChild.nodeType !== Node.TEXT_NODE) {
      element.replaceChildren(document.createTextNode(''));
    }
    bind(element.firstChild, '', key, values);
  }

  function setAttr(element, attr, key, values) {
    if (element) bind(element, attr, key, values);
  }

  function visit(root, callback) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) callback(node);
  }

  // Run only on newly constructed, application-owned markup, before it contains any user data.
  function translateMarkup(root) {
    visit(root, node => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.parentElement?.closest('option, kbd, script, style, textarea, .material-symbols-outlined')) return;
        const hook = node.parentElement?.dataset.message;
        const key = Object.hasOwn(messageKeys, hook) ? messageKeys[hook] : node.data;
        if (Object.hasOwn(interfaceMessages, key.trim())) bind(node, '', key);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        for (const attr of ['aria-label', 'placeholder', 'title']) {
          const hook = attr === 'aria-label' ? node.dataset.messageLabel : undefined;
          const key = Object.hasOwn(messageKeys, hook) ? messageKeys[hook] : node.getAttribute(attr);
          if (key && Object.hasOwn(interfaceMessages, key)) setAttr(node, attr, key);
        }
      }
    });
  }

  function setLocale(requested) {
    locale = supported.includes(requested) ? requested : 'en';
    document.documentElement.lang = locale;
    const picker = document.getElementById('interface-language');
    if (picker) picker.value = locale;
    visit(document.documentElement, node => {
      bindings.get(node)?.forEach(({ key, values }, attr) => {
        if (!attr || node.hasAttribute(attr)) render(node, attr, key, values);
      });
    });
    document.dispatchEvent(new Event('interface-language-change'));
    return locale;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.getElementById('interface-language');
    if (!picker) return;
    translateMarkup(document.documentElement);
    let initial;
    try { initial = localStorage.getItem('vt-interface-language'); } catch { /* storage is optional */ }
    setLocale(initial);
    picker.addEventListener('change', () => {
      setLocale(picker.value);
      try { localStorage.setItem('vt-interface-language', locale); } catch { /* session still works */ }
    });
  });
  return Object.freeze({ message, errorMessage, setText, setAttr, setLocale, translateMarkup });
})();
window.VideoTagger.core.i18n = ui;
