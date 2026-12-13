/* Disney+ Episode Guard v1.6.1
 * Detect and recover from unexpected watch-to-watch transitions without
 * intercepting History APIs, media setters, or Disney+ player controls.
 * Unofficial; compatibility with the live player is not guaranteed.
 */
(() => {
  'use strict';
  if (window.__disneyEpisodeGuardInstalled) return;
  Object.defineProperty(window, '__disneyEpisodeGuardInstalled', { value: true });

  const SOURCE = 'disneyplus-episode-guard-v1';
  const RECOVERY_KEY = 'episode-guard-v16-pending-recovery';
  const ATTEMPTS_KEY = 'episode-guard-v16-attempts';
  const settings = { enabled: true, autoRestore: false, showExit: true };
  const seen = new WeakSet();
  const shadowRoots = new Set();
  const now = () => Date.now();
  const round = n => Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null;
  const nextPattern = /next\s*(episode|ep\b)|up\s*next|play\s*next|following\s*episode|الحلقة\s*(?:التالية|القادمة)|next[-_ ]?episode/i;
  const episodePattern = /\bepisodes?\b|season\s*\d+|s\d+\s*e\d+|الحلقات/i;
  const playerPath = url => /(?:^|\/)play(?:\/|$)/i.test(url.pathname);
  const parseUrl = raw => { try { return new URL(raw, location.href); } catch { return null; } };
  const onWatchPage = () => playerPath(location);
  const mediaInfo = () => ({ t: round(currentTime), d: round(currentDuration) });

  let previousUrl = location.href;
  let previousPath = location.pathname;
  let currentTime = 0;
  let currentDuration = NaN;
  let stableTime = 0;
  let lastProgressAt = 0;
  let ended = false;
  let reset = null;
  let activeVideo = null;
  let manualNavigationUntil = 0;
  let overrideUntil = 0;
  let reloadingForRecovery = false;
  let scanScheduled = false;
  let exitButton = null;
  let catalogUrl = safeCatalog(document.referrer);
  let pendingRecovery = readSession(RECOVERY_KEY);

  function trace(kind, data = {}) {
    // Never send episode IDs/URLs, protected video, cookies, or credentials.
    window.postMessage({ source: SOURCE, type: 'trace', kind, at: new Date().toISOString(), ...data }, location.origin);
  }
  function notify(type, data = {}) {
    window.postMessage({ source: SOURCE, type, ...data }, location.origin);
  }
  function readSession(key) {
    try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; }
  }
  function writeSession(key, value) {
    try { sessionStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }
  function clearSession(key) { try { sessionStorage.removeItem(key); } catch {} }
  function safeCatalog(raw) {
    const candidate = parseUrl(raw);
    if (!candidate || candidate.origin !== location.origin || playerPath(candidate)) return null;
    return candidate.origin + candidate.pathname;
  }
  function catalogDestination() {
    if (catalogUrl) return catalogUrl;
    const locale = location.pathname.match(/^\/([a-z]{2}-[a-z]{2})(?=\/|$)/i);
    return location.origin + (locale ? `/${locale[1]}/home` : '/home');
  }
  function showToast(message) {
    if (!document.body) return;
    let element = document.getElementById('disney-episode-guard-notice');
    if (!element) {
      element = document.createElement('div');
      element.id = 'disney-episode-guard-notice';
      element.style.cssText = 'position:fixed;bottom:72px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;max-width:75vw;padding:10px 14px;border-radius:9px;color:white;background:#172e45;box-shadow:0 4px 20px #0009;font:600 13px system-ui,sans-serif';
      document.body.appendChild(element);
    }
    element.textContent = message;
    setTimeout(() => { if (element.isConnected) element.remove(); }, 4500);
  }
  function showExit() {
    // Duration can be Infinity/unknown, so do not wait for a 'near credits' signal.
    const show = settings.enabled && settings.showExit && onWatchPage() && !!activeVideo;
    if (!show) { if (exitButton) exitButton.style.display = 'none'; return; }
    if (!document.body) return;
    if (!exitButton) {
      exitButton = document.createElement('button');
      exitButton.id = 'disney-episode-guard-exit';
      exitButton.type = 'button';
      exitButton.textContent = '← Exit player';
      exitButton.setAttribute('aria-label', 'Exit Disney+ player to browsing');
      exitButton.style.cssText = 'position:fixed;bottom:20px;left:20px;z-index:2147483647;pointer-events:auto;padding:8px 11px;border-radius:9px;border:1px solid #8be9fa;background:#112842;color:#fff;font:600 12px system-ui,sans-serif;cursor:pointer;box-shadow:0 3px 14px #0009';
      exitButton.addEventListener('click', e => {
        if (!e.isTrusted) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        trace('manual-exit', mediaInfo());
        clearSession(RECOVERY_KEY);
        location.assign(catalogDestination());
      });
    }
    if (!exitButton.isConnected) document.body.appendChild(exitButton);
    exitButton.style.display = 'block';
  }
  function manualControl(target) {
    for (let element = target; element && element.nodeType === 1; element = element.parentElement) {
      const tag = element.tagName || '';
      const role = element.getAttribute?.('role') || '';
      if (!['A', 'BUTTON'].includes(tag) && !/^(button|link)$/i.test(role)) continue;
      const value = [element.getAttribute('aria-label'), element.getAttribute('title'),
        element.getAttribute('data-testid'), (element.textContent || '').slice(0, 100)]
        .filter(Boolean).join(' ');
      const href = element.getAttribute('href');
      const url = href && parseUrl(href);
      return nextPattern.test(value) || episodePattern.test(value) ||
        !!(url && url.origin === location.origin && playerPath(url));
    }
    return false;
  }
  function markManual(event) {
    if (!event.isTrusted) return;
    const path = event.composedPath?.() || [event.target];
    if (path.some(node => node && node.nodeType === 1 && manualControl(node))) {
      manualNavigationUntil = now() + 8000;
      trace('manual-episode-selection');
    }
  }
  window.addEventListener('pointerdown', markManual, true);
  window.addEventListener('click', markManual, true);
  window.addEventListener('keydown', e => {
    if (!e.isTrusted) return;
    if (e.altKey && e.key === 'ArrowLeft') { manualNavigationUntil = now() + 8000; return; }
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') markManual(e);
  }, true);
  window.addEventListener('popstate', () => { manualNavigationUntil = now() + 2000; });

  function tryRestoreSeek(video) {
    if (!settings.autoRestore || !pendingRecovery) return;
    if (now() - pendingRecovery.at > 35000) { pendingRecovery = null; clearSession(RECOVERY_KEY); return; }
    if (location.href !== pendingRecovery.url || video.readyState < 1) return;
    let target = Number(pendingRecovery.seekTo);
    if (!Number.isFinite(target) || target <= 0) { pendingRecovery = null; clearSession(RECOVERY_KEY); return; }
    // When seekable ranges are exposed, do not seek to an unavailable time.
    try {
      if (video.seekable?.length) {
        const first = video.seekable.start(0), last = video.seekable.end(video.seekable.length - 1);
        if (Number.isFinite(first) && Number.isFinite(last) && last > first) {
          target = Math.min(Math.max(target, first + 0.1), Math.max(first + 0.1, last - 0.1));
        }
      }
      if (Math.abs(video.currentTime - target) > 3) video.currentTime = target;
      trace('recovery-seek-requested', { t: round(target) });
      pendingRecovery = null;
      clearSession(RECOVERY_KEY);
    } catch {
      // Some media providers do not allow seeking until playable.
    }
  }
  function recordVideo(video) {
    if (seen.has(video)) return;
    seen.add(video);
    trace('video-found');
    const update = eventName => {
      if (!onWatchPage()) return;
      if (!activeVideo || !activeVideo.isConnected || (!video.paused && activeVideo.paused)) activeVideo = video;
      if (activeVideo !== video) return;
      const t = Number(video.currentTime), d = Number(video.duration);
      currentTime = t;
      currentDuration = d;
      if (eventName === 'ended') {
        ended = true;
        trace('video-ended', { t: round(t), d: round(d) });
      }
      // Preserve the pre-reset time: Disney+ has already zeroed currentTime when
      // an unwanted episode transition starts, before its route changes.
      if (Number.isFinite(t) && stableTime > 20 && t < 3 && stableTime - t > 20 && !ended) {
        reset = { at: now(), url: previousUrl, time: stableTime };
        trace('timeline-reset', { from: round(stableTime), to: round(t), d: round(d) });
      }
      if (Number.isFinite(t) && t >= 3 && t > 0) {
        stableTime = t;
        lastProgressAt = now();
      }
      if (eventName === 'play' || eventName === 'playing') ended = false;
      if (eventName === 'loadedmetadata' || eventName === 'durationchange' || eventName === 'playing' || eventName === 'timeupdate') tryRestoreSeek(video);
      if (eventName === 'timeupdate' || eventName === 'playing') showExit();
    };
    for (const type of ['play', 'playing', 'timeupdate', 'ended', 'emptied', 'loadstart', 'loadedmetadata', 'durationchange']) {
      video.addEventListener(type, () => update(type));
    }
    if (!video.paused) update('playing');
  }
  function scanVideos(root) {
    if (!root.querySelectorAll) return;
    for (const video of root.querySelectorAll('video')) recordVideo(video);
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot && !shadowRoots.has(element.shadowRoot)) {
        shadowRoots.add(element.shadowRoot);
        scanVideos(element.shadowRoot);
      }
    }
  }
  function scan() {
    scanScheduled = false;
    if (!onWatchPage()) return;
    scanVideos(document);
    for (const root of shadowRoots) scanVideos(root);
    showExit();
  }
  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scan, 350);
  }
  new MutationObserver(scheduleScan).observe(document, { childList: true, subtree: true });

  function restore(fromUrl, seekFrom, reason) {
    const source = parseUrl(fromUrl);
    if (!source || source.origin !== location.origin || !playerPath(source)) return;
    const recent = readSession(ATTEMPTS_KEY);
    const same = recent && recent.url === source.href && now() - recent.at < 600000;
    const count = same ? recent.count + 1 : 1;
    if (count > 1) {
      trace('recovery-limit-reached', { reason });
      showToast('Recovery paused: repeated episode switching detected.');
      return;
    }
    const marker = { url: source.href, seekTo: Math.max(0, seekFrom - 12), at: now() };
    writeSession(ATTEMPTS_KEY, { url: source.href, count, at: now() });
    writeSession(RECOVERY_KEY, marker);
    reloadingForRecovery = true;
    trace('auto-restore-started', { reason, attempt: count, from: round(seekFrom), seekTo: round(marker.seekTo) });
    notify('recovered', { reason });
    // A normal hard navigation restores Disney+'s internal app state alongside
    // the URL. No cancelled pushState/replaceState or blocked video setters.
    location.replace(source.href);
  }
  function inspectRoute() {
    if (reloadingForRecovery || location.href === previousUrl) return;
    const from = parseUrl(previousUrl), to = parseUrl(location.href);
    if (!from || !to) return;
    const wasWatch = playerPath(from), isWatch = playerPath(to);
    const manual = now() < manualNavigationUntil || now() < overrideUntil;
    const samePath = from.pathname === to.pathname;
    const freshReset = reset && reset.url === previousUrl && now() - reset.at < 7000;
    const oldPosition = freshReset ? reset.time : stableTime;
    const activeRecently = lastProgressAt && now() - lastProgressAt < 20000;
    const candidate = settings.enabled && settings.autoRestore && wasWatch && isWatch &&
      !samePath && from.origin === to.origin && !manual && !ended && oldPosition >= 12 &&
      (freshReset || activeRecently);
    trace('route-changed', { watchToWatch: wasWatch && isWatch, manual,
      suspectedAutomatic: !!candidate, resetBeforeRoute: !!freshReset, ...mediaInfo() });
    previousUrl = location.href;
    previousPath = location.pathname;
    if (!wasWatch && isWatch) catalogUrl = safeCatalog(from.href) || catalogUrl;
    if (candidate) restore(from.href, oldPosition, freshReset ? 'timeline-reset-before-route' : 'unrequested-watch-route');
    if (!isWatch) { activeVideo = null; stableTime = 0; ended = false; reset = null; }
    if (isWatch && !candidate && !samePath) { activeVideo = null; stableTime = 0; ended = false; reset = null; }
    showExit();
  }
  setInterval(inspectRoute, 250);
  setInterval(scheduleScan, 2500);
  scheduleScan();
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== SOURCE) return;
    if (msg.type === 'config') {
      settings.enabled = msg.enabled !== false;
      settings.autoRestore = msg.autoRestore === true;
      if (!settings.autoRestore) { pendingRecovery = null; clearSession(RECOVERY_KEY); }
      settings.showExit = msg.showExit !== false;
      showExit();
    } else if (msg.type === 'allow-once') {
      overrideUntil = now() + 15000;
      trace('temporary-override');
    }
  });
  trace('guard-ready', { version: '1.6.1', strategy: 'diagnostics-and-exit-with-opt-in-single-recovery' });
  notify('page-ready');
})();
