import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Isolated export/save tests use a single text node as their status element.
export function statusElement() {
  const text = { nodeType: 3, data: '' };
  return { firstChild: text, childNodes: [text], get textContent() { return text.data; } };
}

export function localizedContext(globals) {
  // These tests start the feature explicitly, before any full-page initialization.
  const context = vm.createContext({ ...globals, Node: { TEXT_NODE: 3 }, document: { addEventListener() {} } });
  for (const name of ['namespace', 'messages', 'i18n']) {
    vm.runInContext(readFileSync(new URL('../../js/core/' + name + '.js', import.meta.url), 'utf8'), context);
  }
  context.document = globals.document;
  context.document.documentElement ??= { lang: 'en' };
  return context;
}
