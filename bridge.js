/* Isolated-world bridge for Disney+ Episode Guard v1.6.1. No remote telemetry. */
(() => {
  'use strict';
  const SOURCE = 'disneyplus-episode-guard-v1';
  const DEFAULTS = { enabled: true, autoRestore: false, autoRestoreConsentV161: false, showExit: true, restoreCountV16: 0, diagnosticsV16: [] };
  function sendConfig(items) {
    window.postMessage({ source: SOURCE, type: 'config',
      enabled: items.enabled !== false,
      autoRestore: items.autoRestoreConsentV161 === true && items.autoRestore === true,
      showExit: items.showExit !== false
    }, location.origin);
  }
  chrome.storage.local.get(DEFAULTS, sendConfig);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ['enabled', 'autoRestore', 'autoRestoreConsentV161', 'showExit'].some(k => k in changes)) {
      chrome.storage.local.get(DEFAULTS, sendConfig);
    }
  });

  let pending = [];
  let flushTimer = 0;
  let flushing = false;
  function queueLog(msg) {
    // Deliberate allowlist. Never persist episode URLs, account IDs, video sources,
    // captions, or any streaming/DRM material.
    pending.push({ at: msg.at || new Date().toISOString(), kind: msg.kind || 'unknown',
      t: msg.t, d: msg.d, from: msg.from, to: msg.to, watchToWatch: msg.watchToWatch,
      manual: msg.manual, suspectedAutomatic: msg.suspectedAutomatic,
      resetBeforeRoute: msg.resetBeforeRoute, reason: msg.reason, attempt: msg.attempt,
      seekTo: msg.seekTo, version: msg.version, strategy: msg.strategy });
    if (pending.length > 180) pending = pending.slice(-180);
    if (!flushTimer) flushTimer = setTimeout(flush, 200);
  }
  async function flush() {
    clearTimeout(flushTimer);
    flushTimer = 0;
    if (flushing) return;
    flushing = true;
    try {
      while (pending.length) {
        const batch = pending.splice(0, 180);
        const { diagnosticsV16 = [] } = await chrome.storage.local.get({ diagnosticsV16: [] });
        await chrome.storage.local.set({ diagnosticsV16: [...diagnosticsV16, ...batch].slice(-180) });
      }
    } catch {
      // A closing tab might make storage unavailable; never affect playback.
    } finally {
      flushing = false;
      if (pending.length && !flushTimer) flushTimer = setTimeout(flush, 200);
    }
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== SOURCE) return;
    if (msg.type === 'page-ready') chrome.storage.local.get(DEFAULTS, sendConfig);
    if (msg.type === 'trace') queueLog(msg);
    if (msg.type === 'recovered') {
      chrome.storage.local.get({ restoreCountV16: 0 }, r => {
        chrome.storage.local.set({ restoreCountV16: r.restoreCountV16 + 1 });
      });
    }
  });
  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (msg && msg.type === 'allow-once') {
      window.postMessage({ source: SOURCE, type: 'allow-once' }, location.origin);
      respond({ ok: true });
    }
  });
})();
