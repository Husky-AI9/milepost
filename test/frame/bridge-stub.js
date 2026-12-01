// Stand-in for @forge/bridge so the chart frame can be exercised in a plain browser
// (test/frame/harness). Never deployed: the real build uses the npm package.
const listeners = new Map();
const host = (typeof window !== 'undefined' && window) || {};
export const events = {
  on(name, cb) {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(cb);
    return Promise.resolve({ unsubscribe() { listeners.set(name, (listeners.get(name) || []).filter((x) => x !== cb)); } });
  },
  emit(name, payload) {
    (host.__mpEmitted || (host.__mpEmitted = [])).push({ name, payload });
    if (typeof host.__mpOnEmit === 'function') host.__mpOnEmit(name, payload); // a stand-in for the UI Kit host page
    setTimeout(() => (listeners.get(name) || []).forEach((cb) => cb(payload)), 0);
    return Promise.resolve();
  },
};
host.__mpBridge = { deliver: (name, payload) => (listeners.get(name) || []).forEach((cb) => cb(payload)) };
export async function invoke(name, payload) {
  if (typeof host.__mpInvoke === 'function') return host.__mpInvoke(name, payload);
  return { ok: false, error: `No handler for ${name}` };
}
export const view = {
  theme: { enable: async () => { if (host.document && host.__mpTheme) host.document.documentElement.setAttribute('data-color-mode', host.__mpTheme); } },
  getContext: async () => ({}),
};
