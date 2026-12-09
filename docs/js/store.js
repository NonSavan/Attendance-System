/**
 * store.js
 * Tiny client-side session store backed by localStorage.
 * Holds ONLY the opaque session token and public user info.
 */
import { CONFIG } from './config.js';

let session = load();

function load() {
  try {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.token && parsed.user) return parsed;
  } catch (e) { /* ignore corrupt storage */ }
  return null;
}

export function getSession() {
  return session;
}

export function setSession(next) {
  session = next || null;
  try {
    if (session) localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(CONFIG.STORAGE_KEY);
  } catch (e) { /* storage may be unavailable */ }
  return session;
}

export function clearSession() {
  setSession(null);
}

export function isAuthed() {
  return !!(session && session.token);
}

export function getUser() {
  return session ? session.user : null;
}

export function getRole() {
  return session && session.user ? session.user.role : null;
}

export function getToken() {
  return session ? session.token : '';
}
