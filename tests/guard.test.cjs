'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'page-guard.js'), 'utf8');

function harness({ startUrl = 'https://www.disneyplus.com/en-gb/play/episode-a', store = new Map(), referrer = 'https://www.disneyplus.com/en-gb/browse/a' } = {}) {
  let url = startUrl;
  const messages = [];
  const events = {};
  const timeouts = [];
  const intervals = [];
  class Element {
    constructor(tag, attrs = {}, value = '') {
      this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = attrs;
      this.textContent = value; this.parentElement = null; this.children = [];
      this.style = {}; this.id = ''; this.isConnected = true; this.handlers = {};
      this.paused = false; this.currentTime = 0; this.duration = Infinity;
      this.ended = false; this.readyState = 2; this.seekable = { length: 0 };
    }
    addEventListener(name, cb) { (this.handlers[name] ||= []).push(cb); }
    emit(name, evt = {}) { for (const cb of this.handlers[name] || []) cb(evt); }
    append(...elements) { for (const el of elements) { el.parentElement = this; el.isConnected = true; this.children.push(el); } return this; }
    appendChild(el) { this.append(el); return el; }
    getAttribute(name) { return this.attrs[name] ?? null; }
    setAttribute(name, value) { this.attrs[name] = value; }
    remove() { this.isConnected = false; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(el => el !== this); }
    querySelectorAll(selector) {
      const found = [];
      const traverse = node => { for (const child of node.children) { found.push(child); traverse(child); } };
      traverse(this);
      if (selector === '*') return found;
      if (selector === 'video') return found.filter(e => e.tagName === 'VIDEO');
      return [];
    }
  }
  const video = new Element('video');
  const back = new Element('button', { 'aria-label': 'Back' });
  const rewind = new Element('button', { 'aria-label': 'Jump Back 10 Seconds' });
  const pause = new Element('button', { 'aria-label': 'Pause' });
  const next = new Element('button', { 'aria-label': 'Next Episode' });
  const episode = new Element('a', { href: '/en-gb/play/episode-b' }, 'Season 1 Episode 2');
  const close = new Element('button', { 'aria-label': 'Close' }, '×');
  const body = new Element('body').append(video, back, rewind, pause, next, episode, close);
  const document = {
    referrer, body,
    createElement: tag => { const e = new Element(tag); e.isConnected = false; return e; },
    querySelectorAll: selector => body.querySelectorAll(selector),
    getElementById: id => body.querySelectorAll('*').find(e => e.id === id && e.isConnected) || null,
    addEventListener: (type, handler) => (events[type] ||= []).push(handler)
  };
  const location = {
    get href() { return url; }, get pathname() { return new URL(url).pathname; },
    get origin() { return new URL(url).origin; },
    assign(target) { url = new URL(target, url).href; this.lastAssigned = url; },
    replace(target) { url = new URL(target, url).href; this.lastReplaced = url; this.replaceCount = (this.replaceCount || 0) + 1; }
  };
  const history = {
    pushState(_state, _title, target) { url = new URL(target, url).href; return 'native-push'; },
    replaceState(_state, _title, target) { url = new URL(target, url).href; return 'native-replace'; }
  };
  const originalPush = history.pushState, originalReplace = history.replaceState;
  const sessionStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  };
  const window = {
    addEventListener: (type, handler) => (events[type] ||= []).push(handler),
    postMessage: msg => messages.push(msg),
    innerWidth: 1280, innerHeight: 720,
    location
  };
  vm.runInNewContext(source, { window, location, history, sessionStorage, document,
    URL, Date, Object, Number, Math, JSON, WeakSet, Set, RegExp,
    MutationObserver: class { observe() {} },
    setTimeout(fn) { timeouts.push(fn); return timeouts.length; },
    setInterval(fn) { intervals.push(fn); return intervals.length; }
  }, { filename: 'page-guard.js' });
  // Initial scan schedules video event listeners.
  for (const callback of timeouts.splice(0)) callback();
  const fire = (type, event) => { for (const fn of events[type] || []) fn(event); };
  const tick = () => { for (const cb of intervals) cb(); };
  function event(target, trusted = true, type = 'click') {
    return { target, type, isTrusted: trusted,
      composedPath() { const elements = []; for (let el = target; el; el = el.parentElement) elements.push(el); return [...elements, document, window]; },
      preventDefault() { this.prevented = true; },
      stopImmediatePropagation() { this.stopped = true; },
      stopPropagation() { this.stopped = true; }
    };
  }
  function click(target, trusted = true) { const e = event(target, trusted); fire('click', e); if (!e.stopped) target.emit('click', e); return e; }
  function pointerdown(target, trusted = true) { const e = event(target, trusted, 'pointerdown'); fire('pointerdown', e); return e; }
  function progress(t, duration = Infinity) { video.currentTime = t; video.duration = duration; video.emit('timeupdate'); }
  function config(items = {}) { fire('message', { source: window, origin: location.origin,
    data: { source: 'disneyplus-episode-guard-v1', type: 'config', ...items } }); }
  function override() { fire('message', { source: window, origin: location.origin,
    data: { source: 'disneyplus-episode-guard-v1', type: 'allow-once' } }); }
  return {video, back, rewind, pause, next, episode, close, body, document, store,
    history, originalPush, originalReplace, sessionStorage, location, messages,
    fire, tick, event, click, pointerdown, progress, config, override, intervals};
}

let total = 0;
function check(description, fn) { fn(); total++; console.log('PASS:', description); }
const lastUrl = 'https://www.disneyplus.com/en-gb/play/episode-a';
const nextUrl = 'https://www.disneyplus.com/en-gb/play/episode-b';
function automaticJump(h, t=47.5, enableRecovery=true) {
  if (enableRecovery) h.config({autoRestore:true});
  h.progress(t); h.progress(0);
  h.history.pushState({}, '', '/en-gb/play/episode-b'); h.tick();
}
check('History pushState remains native', () => {
  const h=harness(); assert.strictEqual(h.history.pushState,h.originalPush);
});
check('History replaceState remains native', () => {
  const h=harness(); assert.strictEqual(h.history.replaceState,h.originalReplace);
});
check('Media video.src is never intercepted', () => {
  const h=harness(); h.video.src='blob:new'; assert.equal(h.video.src,'blob:new');
});
check('Back click is unblocked', () => {
  const h=harness(); assert.equal(h.click(h.back).prevented,undefined);
});
check('Rewind click is unblocked', () => {
  const h=harness(); assert.equal(h.click(h.rewind).prevented,undefined);
});
check('Next Episode click is unblocked', () => {
  const h=harness(); assert.equal(h.click(h.next).prevented,undefined);
});
check('Player X/Close click is unblocked', () => {
  const h=harness(); assert.equal(h.click(h.close).prevented,undefined);
});
check('User keyboard input is unblocked', () => {
  const h=harness(); const evt={isTrusted:true,target:h.back,key:'Escape'};h.fire('keydown',evt);
  assert.equal(evt.prevented,undefined);
});
check('Duration Infinity is safely represented as null in trace', () => {
  const h=harness(); h.progress(47.5); h.progress(0);
  assert.equal(h.messages.find(e=>e.kind==='timeline-reset').d,null);
});
check('Automatic jump after a timeline reset triggers a return to old route', () => {
  const h=harness(); automaticJump(h);
  assert.equal(h.location.lastReplaced,lastUrl);
  assert.ok(h.messages.some(e=>e.kind==='auto-restore-started'));
});
check('Original 47.5-second position becomes seek-to-35.5 recovery marker', () => {
  const h=harness();automaticJump(h);
  const pending=JSON.parse(h.store.get('episode-guard-v16-pending-recovery'));
  assert.equal(pending.seekTo,35.5); assert.equal(pending.url,lastUrl);
});
check('Auto recovery does not modify Back history methods', () => {
  const h=harness(); automaticJump(h);
  assert.strictEqual(h.history.pushState,h.originalPush);
});
check('Unrequested watch-to-watch change without timeline reset also recovers with progress', () => {
  const h=harness();h.config({autoRestore:true});h.progress(41);h.history.pushState({},'', '/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,lastUrl);
});
check('Manual Next click permits transition even after timeline reset', () => {
  const h=harness();h.progress(47.5);h.click(h.next);h.progress(0);
  h.history.pushState({},'', '/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('Manual episode-list click permits transition', () => {
  const h=harness();h.progress(40);h.click(h.episode);
  h.history.pushState({},'', '/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('Unrelated Pause click does not mistakenly authorize an automatic next episode', () => {
  const h=harness();h.config({autoRestore:true});h.progress(47.5);h.click(h.pause);h.progress(0);
  h.history.pushState({},'', '/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,lastUrl);
});
check('Back navigation from watch page to browsing is never auto-restored', () => {
  const h=harness();h.progress(40);h.history.pushState({},'','/en-gb/browse/series');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('No restoration before video is sufficiently progressed', () => {
  const h=harness();h.progress(8);h.history.pushState({},'', '/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('Video end event allows normal episode transition', () => {
  const h=harness();h.progress(48);h.video.ended=true;h.video.emit('ended');
  h.history.pushState({},'', '/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('Disabled protection does not restore', () => {
  const h=harness();h.config({enabled:false,autoRestore:true});automaticJump(h,47.5,false);
  assert.equal(h.location.lastReplaced,undefined);
});
check('Recovery is disabled by default for safety', () => {
  const h=harness();h.progress(47.5);h.progress(0);
  h.history.pushState({}, '', '/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('Disabled autoRestore does not restore', () => {
  const h=harness();h.config({autoRestore:false});automaticJump(h,47.5,false);
  assert.equal(h.location.lastReplaced,undefined);
});
check('Temporary manual override permits a next episode', () => {
  const h=harness();h.override();automaticJump(h);
  assert.equal(h.location.lastReplaced,undefined);
});
check('Same path query update is not treated as a new episode', () => {
  const h=harness();h.progress(42);h.history.pushState({},'','/en-gb/play/episode-a?foo=bar');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('User-initiated back keyboard can permit watch-to-watch history', () => {
  const h=harness();h.progress(42);h.fire('keydown',{isTrusted:true,altKey:true,key:'ArrowLeft'});
  h.history.pushState({},'','/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('No full URL in outgoing trace messages', () => {
  const h=harness();automaticJump(h);
  for(const msg of h.messages) assert.ok(!JSON.stringify(msg).includes('/en-gb/play/episode-a'));
});
check('Exit player button is available throughout episode', () => {
  const h=harness();h.progress(22);
  const exit=h.body.querySelectorAll('*').find(e=>e.id==='disney-episode-guard-exit');
  assert.ok(exit);assert.equal(exit.style.display,'block');
});
check('Exit button can navigate even when duration is Infinity', () => {
  const h=harness();h.progress(22);
  const exit=h.body.querySelectorAll('*').find(e=>e.id==='disney-episode-guard-exit');
  h.click(exit);assert.equal(h.location.lastAssigned,'https://www.disneyplus.com/en-gb/browse/a');
});
check('Exit button does not respond to scripted clicks', () => {
  const h=harness();h.progress(22);
  const exit=h.body.querySelectorAll('*').find(e=>e.id==='disney-episode-guard-exit');
  h.click(exit,false);assert.equal(h.location.lastAssigned,undefined);
});
check('Disabling fallback exit hides it', () => {
  const h=harness();h.config({showExit:false});h.progress(22);
  const exit=h.body.querySelectorAll('*').find(e=>e.id==='disney-episode-guard-exit');
  assert.ok(!exit || exit.style.display==='none');
});
check('Restored episode seeks to stored playback time', () => {
  const store=new Map();const a=harness({store});automaticJump(a);
  const b=harness({store});b.config({autoRestore:true});b.video.emit('loadedmetadata');assert.equal(b.video.currentTime,35.5);
  assert.equal(store.has('episode-guard-v16-pending-recovery'),false);
  assert.ok(b.messages.some(e=>e.kind==='recovery-seek-requested'));
});
check('Disabled recovery does not seek an old pending marker', () => {
  const store=new Map();const a=harness({store});automaticJump(a);
  const b=harness({store});b.video.emit('loadedmetadata');
  assert.equal(b.video.currentTime,0);
  b.config({autoRestore:false});
  assert.equal(store.has('episode-guard-v16-pending-recovery'),false);
});
check('Only one attempt is made before recovery stops', () => {
  const store=new Map();
  const a=harness({store});automaticJump(a);
  const b=harness({store});automaticJump(b);
  const c=harness({store});automaticJump(c);
  assert.equal(a.location.lastReplaced,lastUrl);
  assert.equal(b.location.lastReplaced,undefined);
  assert.equal(c.location.lastReplaced,undefined);
  assert.ok(c.messages.some(e=>e.kind==='recovery-limit-reached'));
});
check('No recovery initiated for any playlist when no video has played', () => {
  const h=harness();h.history.pushState({},'','/en-gb/play/episode-b');h.tick();
  assert.equal(h.location.lastReplaced,undefined);
});
check('Normal route observation still emits diagnostics', () => {
  const h=harness();h.progress(42);h.history.pushState({},'','/en-gb/browse/home');h.tick();
  assert.ok(h.messages.some(e=>e.kind==='route-changed'));
});
console.log(`PASS: ${total} simulated regression checks.`);
