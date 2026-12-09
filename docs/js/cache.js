/**
 * cache.js
 * Client-side read cache with stale-while-revalidate.
 *
 * Goal: pages paint instantly from the last known data (memory or
 * localStorage) and only talk to the (relatively slow) Apps Script backend
 * when data is missing or older than its TTL. Writes invalidate the relevant
 * entries so the UI never shows stale results after an edit.
 *
 *   readCache(action, payload)      -> { at, data } | null
 *   getCached(action, payload)      -> data | undefined
 *   swr(action, payload, handlers)  -> Promise<data>
 *   swrAll([{ action, payload }])   -> Promise<data[]>
 *   prefetch([{ action, payload }]) -> Promise
 *   invalidateCache(actions?)       -> void
 *   clearCache()                    -> void
 */
import { call } from './api.js';

const PREFIX = 'uams.cache.v1:';

export const TTL = {
  STATIC: 10 * 60 * 1000,   // majors, subjects, classes, assignments…
  DASHBOARD: 60 * 1000,
  REPORT: 60 * 1000,
  SHEET: 30 * 1000,
  STUDENT: 60 * 1000,
  LIST: 2 * 60 * 1000
};

const mem = new Map();
const inflight = new Map();

function stableStringify(value) {
  if (value === null || value === undefined) return 'null';
  const t = typeof value;
  if (t !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).filter((k) => value[k] !== undefined).sort()
    .map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

function keyFor(action, payload) {
  return PREFIX + action + ':' + stableStringify(payload || {});
}

function actionOfKey(key) {
  return key.slice(PREFIX.length).split(':')[0];
}

function pruneOldest() {
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf(PREFIX) !== 0) continue;
      let at = 0;
      try { at = JSON.parse(localStorage.getItem(k)).at || 0; } catch (e) { /* ignore */ }
      keys.push({ k, at });
    }
  } catch (e) { return; }
  keys.sort((a, b) => a.at - b.at);
  const drop = Math.max(1, Math.ceil(keys.length / 2));
  for (let i = 0; i < drop; i++) {
    try { localStorage.removeItem(keys[i].k); } catch (e) { /* ignore */ }
  }
}

export function readCache(action, payload) {
  const key = keyFor(action, payload);
  if (mem.has(key)) return mem.get(key);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const entry = JSON.parse(raw);
      if (entry && typeof entry.at === 'number') {
        mem.set(key, entry);
        return entry;
      }
    }
  } catch (e) { /* corrupt or unavailable */ }
  return null;
}

export function getCached(action, payload) {
  const entry = readCache(action, payload);
  return entry ? entry.data : undefined;
}

export function writeCache(action, payload, data) {
  const key = keyFor(action, payload);
  const entry = { at: Date.now(), data };
  mem.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch (e) {
    pruneOldest();
    try { localStorage.setItem(key, JSON.stringify(entry)); } catch (e2) { /* memory only */ }
  }
  return entry;
}

export function invalidateCache(actions) {
  const set = actions ? new Set(actions) : null;
  for (const key of Array.from(mem.keys())) {
    if (!set || set.has(actionOfKey(key))) mem.delete(key);
  }
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(PREFIX) === 0) keys.push(k);
    }
    keys.forEach((k) => {
      if (!set || set.has(actionOfKey(k))) localStorage.removeItem(k);
    });
  } catch (e) { /* ignore */ }
}

export function clearCache() {
  invalidateCache(null);
}

function fetchOnce(action, payload) {
  const key = keyFor(action, payload);
  if (inflight.has(key)) return inflight.get(key);
  const promise = call(action, payload).finally(() => { inflight.delete(key); });
  inflight.set(key, promise);
  return promise;
}

function safe(fn, arg, meta, onError) {
  if (!fn) return;
  try { fn(arg, meta); } catch (e) { if (onError) onError(e); }
}

/**
 * Read-through with stale-while-revalidate.
 * handlers: { ttl, force, onData(data, meta), onFresh(data), onError(err),
 *             onBackgroundError(err) }
 */
export function swr(action, payload, handlers) {
  handlers = handlers || {};
  const cached = readCache(action, payload);
  const ttl = handlers.ttl != null ? handlers.ttl : TTL.DASHBOARD;

  if (cached) safe(handlers.onData, cached.data, { fromCache: true, at: cached.at }, handlers.onError);

  const fresh = cached && (Date.now() - cached.at) < ttl;
  if (fresh && !handlers.force) return Promise.resolve(cached.data);

  return fetchOnce(action, payload).then((data) => {
    const changed = !cached || stableStringify(cached.data) !== stableStringify(data);
    writeCache(action, payload, data);
    if (changed) safe(handlers.onData, data, { fromCache: false, at: Date.now() }, handlers.onError);
    if (handlers.onFresh) handlers.onFresh(data);
    return data;
  }).catch((err) => {
    if (cached) {
      if (handlers.onBackgroundError) handlers.onBackgroundError(err);
      return cached.data;
    }
    if (handlers.onError) handlers.onError(err);
    throw err;
  });
}

/**
 * Same as swr but for a set of requests that must be displayed together.
 * onData is called with the cached array first (only if every item is cached),
 * then with the fresh array when anything changed.
 */
export function swrAll(items, handlers) {
  handlers = handlers || {};
  const ttl = handlers.ttl != null ? handlers.ttl : TTL.STATIC;
  const entries = items.map((it) => readCache(it.action, it.payload));
  const allCached = entries.every(Boolean);

  if (allCached) safe(handlers.onData, entries.map((e) => e.data), { fromCache: true }, handlers.onError);

  const tasks = items.map((it, i) => {
    const entry = entries[i];
    const fresh = entry && (Date.now() - entry.at) < ttl;
    if (fresh && !handlers.force) return Promise.resolve(entry.data);
    return fetchOnce(it.action, it.payload).then((data) => {
      writeCache(it.action, it.payload, data);
      return data;
    });
  });

  return Promise.all(tasks).then((results) => {
    const changed = !allCached || items.some((it, i) => stableStringify(entries[i].data) !== stableStringify(results[i]));
    if (changed) safe(handlers.onData, results, { fromCache: false }, handlers.onError);
    return results;
  }).catch((err) => {
    if (allCached) {
      if (handlers.onBackgroundError) handlers.onBackgroundError(err);
      return entries.map((e) => e.data);
    }
    if (handlers.onError) handlers.onError(err);
    throw err;
  });
}

export function prefetch(items) {
  return Promise.all((items || []).map((it) => swr(
    it.action,
    it.payload || {},
    { ttl: it.ttl != null ? it.ttl : TTL.STATIC }
  ).catch(() => null)));
}
