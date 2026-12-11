/**
 * api.js
 * Async client for the Google Apps Script Web App backend.
 *
 * Requests are sent as JSON in a text/plain body so the browser treats them
 * as "simple" CORS requests (no preflight, which Apps Script does not support).
 * The backend always answers with { ok, data } or { ok:false, error }.
 *
 * Calls are serialized with a small gap and a short cooldown after transport
 * failures. This prevents the burst of parallel requests that made Apps Script
 * return HTTP 429 (rate limit) when a page loaded many endpoints at once.
 */
import { CONFIG } from './config.js';
import { getToken, clearSession } from './store.js';

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

const MIN_GAP_MS = 350;
const NETWORK_COOLDOWN_MS = 5000;
const RATE_COOLDOWN_MS = 15000;

let queue = Promise.resolve();
let lastCallAt = 0;
let blockedUntil = 0;
let lastTransportError = null;

function enqueue(task) {
  const run = async () => {
    if (lastTransportError && Date.now() < blockedUntil) throw lastTransportError;
    const wait = MIN_GAP_MS - (Date.now() - lastCallAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCallAt = Date.now();
    return task();
  };
  const ran = queue.then(run, run);
  queue = ran.then(() => {}, () => {});
  return ran;
}

function transportError(code, message, cooldownMs) {
  const err = new ApiError(code, message);
  lastTransportError = err;
  blockedUntil = Date.now() + cooldownMs;
  return err;
}

export function call(action, payload = {}, options = {}) {
  return enqueue(() => doCall(action, payload, options));
}

async function doCall(action, payload, options) {
  const token = options.token !== undefined ? options.token : getToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, payload }),
      redirect: 'follow',
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') {
      throw transportError('TIMEOUT', 'The server took too long to respond.', NETWORK_COOLDOWN_MS);
    }
    throw transportError('NETWORK', 'Cannot reach the server. It may be busy or rate-limited — wait a moment and try again.', NETWORK_COOLDOWN_MS);
  }
  clearTimeout(timer);

  if (!res.ok) {
    if (res.status === 429) {
      throw transportError('RATE_LIMITED', 'The server is busy (too many requests). Please wait a minute and try again.', RATE_COOLDOWN_MS);
    }
    if (res.status >= 500) {
      throw transportError('SERVER_ERROR', 'The server is temporarily unavailable. Please try again shortly.', NETWORK_COOLDOWN_MS);
    }
    throw new ApiError('HTTP_' + res.status, 'The server returned HTTP ' + res.status + '.');
  }

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw transportError('BAD_RESPONSE', 'The server returned an unexpected response (it may be rate-limited, or the Web App deployment needs a new version).', NETWORK_COOLDOWN_MS);
  }

  if (!json.ok) {
    const e = json.error || {};
    if (e.code === 'UNAUTHORIZED' || e.code === 'SESSION_EXPIRED') clearSession();
    throw new ApiError(e.code || 'ERROR', e.message || 'Request failed.');
  }

  lastTransportError = null;
  blockedUntil = 0;
  return json.data;
}

// Thin typed helpers -------------------------------------------------------
export const api = {
  ping: () => call('ping'),
  login: (username, password) => call('login', { username, password }, { token: '' }),
  logout: () => call('logout'),
  me: () => call('me'),
  changePassword: (currentPassword, newPassword) => call('changePassword', { currentPassword, newPassword }),

  getMajors: (p) => call('getMajors', p),
  getAcademicYears: (p) => call('getAcademicYears', p),
  getSemesters: (p) => call('getSemesters', p),
  getClasses: (p) => call('getClasses', p),
  getSubjects: (p) => call('getSubjects', p),
  getLecturers: (p) => call('getLecturers', p),
  getStudents: (p) => call('getStudents', p),
  getAssignments: (p) => call('getAssignments', p),

  getDashboard: () => call('getDashboard'),
  getAttendanceSheet: (p) => call('getAttendanceSheet', p),
  saveAttendance: (p) => call('saveAttendance', p),
  updateAttendance: (p) => call('updateAttendance', p),
  getAttendanceHistory: (p) => call('getAttendanceHistory', p),
  getAttendanceReport: (p) => call('getAttendanceReport', p),
  getStudentAttendance: (p) => call('getStudentAttendance', p),
  getAttendanceAudit: (p) => call('getAttendanceAudit', p),

  startCheckin: (p) => call('startCheckin', p),
  getCheckinSession: (p) => call('getCheckinSession', p),
  submitCheckin: (p) => call('submitCheckin', p),
  getCheckinRequests: (p) => call('getCheckinRequests', p),
  decideCheckin: (p) => call('decideCheckin', p),
  updateCheckinDuration: (p) => call('updateCheckinDuration', p),
  closeCheckin: (p) => call('closeCheckin', p),

  getBackupInfo: () => call('getBackupInfo'),
  backupDatabase: (p) => call('backupDatabase', p),

  adminList: (entity, filters) => call('adminList', { entity, filters }),
  adminGet: (entity, id) => call('adminGet', { entity, id }),
  adminSave: (entity, id, record) => call('adminSave', { entity, id, record }),
  adminDeactivate: (entity, id) => call('adminDeactivate', { entity, id })
};
