import { ledgerStore } from './secure-store.mjs';
export const demo = globalThis.location?.search?.split(/[?&]/).includes('demo=1') ?? false;
let value = null;
const sandbox = {
  getItem: () => value,
  setItem: (_, v) => {
    value = v;
  },
};
export const budgetStore = () => (demo ? sandbox : ledgerStore);
export function backupSent(label) {
  if (demo) return;
  try {
    localStorage.setItem('ember-exported', JSON.stringify({ label, time: Date.now() }));
    window.dispatchEvent(new Event('ember-exported'));
  } catch {
    /* A blocked preference must not invalidate an export. */
  }
}
