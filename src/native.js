// The Android app (see android/) is a shell around this site. It offers one thing a web page
// cannot do: open a recipe page in a real browser view on the phone and hand back its HTML.
// It appears to the page as window.CrumbsNative. In a normal browser there is no such object
// and everything here answers "not available".

const PAGE_EVENT = 'crumbs-native-page';
const WAIT_MS = 100000; // a little longer than the app itself waits (the user may be answering a human check)

/** The app's bridge, or null in a browser. */
export function nativeBridge(host = globalThis) {
  const bridge = host?.CrumbsNative;
  return bridge && typeof bridge.fetchPage === 'function' && typeof bridge.take === 'function' ? bridge : null;
}

/**
 * A page's HTML, read by the app's own browser view.
 * Rejects with an Error whose message is 'cancelled' (the user closed the reader), 'failed', or 'timeout'.
 */
export function readInApp(url, { bridge, target = globalThis, waitMs = WAIT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    let timer = 0;
    const done = (finish) => {
      clearTimeout(timer);
      target.removeEventListener(PAGE_EVENT, onPage);
      finish();
    };
    function onPage(event) {
      if (event.detail?.id !== id) return;
      if (event.detail.status !== 'ok') { done(() => reject(new Error(event.detail.status === 'cancelled' ? 'cancelled' : 'failed'))); return; }
      const html = bridge.take(id);
      done(() => (html ? resolve(html) : reject(new Error('failed'))));
    }
    target.addEventListener(PAGE_EVENT, onPage);
    timer = setTimeout(() => done(() => reject(new Error('timeout'))), waitMs);
    bridge.fetchPage(id, url);
  });
}
