/**
 * UAMS ALL-IN-ONE BACKEND
 * Paste this ENTIRE file into a single Apps Script file named "Code".
 * Do NOT create appsscript.json as a script file. See DEPLOYMENT.md.
 * This is the exact same code as the modular files in apps-script/,
 * concatenated in dependency order.
 */

// ==========================================================================
// FILE: Config.gs
// ==========================================================================
/**
 * Config.gs
 * Global configuration, sheet definitions and entity metadata.
 *
 * IMPORTANT: Nothing in this file is secret except the optional spreadsheet id,
 * which is read from Script Properties (Project Settings > Script Properties >
 * SPREADSHEET_ID) so it is never hard-coded or exposed to the browser.
 */

var CONFIG = {
  APP_NAME: 'University Attendance Management System',
  VERSION: '1.0.0',

  // Leave empty to use the spreadsheet this script is bound to.
  // Otherwise set the Script Property SPREADSHEET_ID.
  SPREADSHEET_ID: (function () {
    try {
      return PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '';
    } catch (e) {
      return '';
    }
  })(),

  SESSION_TTL_HOURS: 12,
  PASSWORD_ITERATIONS: 1000,
  MAX_LOGIN_ATTEMPTS: 5,
  LOGIN_LOCK_MINUTES: 10,
  MIN_PASSWORD_LENGTH: 6,

  // Self check-in: lecturer opens a short-lived session, students scan a QR
  // (or enter the short code) and the lecturer approves each request.
  CHECKIN_TTL_MINUTES: 15,
  CHECKIN_TTL_OPTIONS: [15, 30, 60],
  CHECKIN_CODE_LENGTH: 6,

  // Evening sessions use a fixed 5:30 PM start. Scans up to 15 minutes after
  // the start are on time; later scans are Late and record minutes from 5:30 PM.
  EVENING_START_TIME: '17:30',
  EVENING_GRACE_MINUTES: 15,
  EVENING_END_TIME: '20:30'
};

// Canonical attendance statuses.
var ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Excused'];
var ROLES = ['Admin', 'Lecturer', 'Student'];

/**
 * Sheet column definitions. Order matters: it is the physical column order.
 * A sheet is created with these headers if missing.
 */
var SHEETS = {
  Majors: ['MajorID', 'MajorCode', 'MajorName', 'Description', 'Active', 'CreatedAt'],
  AcademicYears: ['YearID', 'MajorID', 'YearLabel', 'StartDate', 'EndDate', 'Active', 'CreatedAt'],
  Semesters: ['SemesterID', 'YearID', 'MajorID', 'SemesterName', 'StartDate', 'EndDate', 'Active', 'CreatedAt'],
  Classes: ['ClassID', 'MajorID', 'YearID', 'ClassName', 'Description', 'Active', 'CreatedAt'],
  Students: ['StudentID', 'StudentCode', 'FullName', 'Gender', 'Email', 'Phone', 'ClassID', 'MajorID', 'Active', 'CreatedAt'],
  Lecturers: ['LecturerID', 'FullName', 'Gender', 'Email', 'Phone', 'Title', 'Active', 'CreatedAt'],
  Subjects: ['SubjectID', 'SubjectCode', 'SubjectName', 'Credits', 'MajorID', 'Active', 'CreatedAt'],
  SubjectAssignments: ['AssignmentID', 'MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'Active', 'CreatedAt'],
  Users: ['UserID', 'Username', 'PasswordHash', 'PasswordSalt', 'Role', 'LinkedID', 'FullName', 'Email', 'Active', 'CreatedAt', 'LastLogin'],
  Attendance: ['AttendanceID', 'MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'AssignmentID', 'StudentID', 'AttendanceDate', 'Session', 'Status', 'Notes', 'RecordedBy', 'CreatedAt', 'UpdatedAt'],
  AttendanceAuditLog: ['LogID', 'AttendanceID', 'Action', 'OldStatus', 'NewStatus', 'OldNotes', 'NewNotes', 'ChangedBy', 'ChangedAt', 'Reason'],
  // Self check-in sessions started by a lecturer, and the student requests
  // they approve or reject.
  CheckinSessions: ['CheckinSessionID', 'AssignmentID', 'MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'AttendanceDate', 'Session', 'Token', 'Code', 'Status', 'ExpiresAt', 'CreatedBy', 'CreatedAt', 'ClosedAt'],
  CheckinRequests: ['RequestID', 'CheckinSessionID', 'AssignmentID', 'StudentID', 'Status', 'RequestedAt', 'DecidedBy', 'DecidedAt', 'AttendanceID', 'Note'],
  // Internal, not part of the public data model. Used for auth sessions.
  Sessions: ['SessionID', 'UserID', 'Role', 'CreatedAt', 'ExpiresAt', 'LastSeen', 'UserAgent']
};

/**
 * Generic entity metadata used by the admin CRUD endpoints.
 * fields = writable columns (the ID and CreatedAt are managed by the server).
 */
var ENTITIES = {
  majors: {
    label: 'Major', sheet: 'Majors', idField: 'MajorID', prefix: 'MAJ',
    fields: ['MajorCode', 'MajorName', 'Description', 'Active'],
    required: ['MajorCode', 'MajorName']
  },
  academicYears: {
    label: 'Academic Year', sheet: 'AcademicYears', idField: 'YearID', prefix: 'AY',
    fields: ['MajorID', 'YearLabel', 'StartDate', 'EndDate', 'Active'],
    required: ['MajorID', 'YearLabel']
  },
  semesters: {
    label: 'Semester', sheet: 'Semesters', idField: 'SemesterID', prefix: 'SEM',
    fields: ['YearID', 'MajorID', 'SemesterName', 'StartDate', 'EndDate', 'Active'],
    required: ['YearID', 'SemesterName']
  },
  classes: {
    label: 'Class', sheet: 'Classes', idField: 'ClassID', prefix: 'CLS',
    fields: ['MajorID', 'YearID', 'ClassName', 'Description', 'Active'],
    required: ['MajorID', 'YearID', 'ClassName']
  },
  students: {
    label: 'Student', sheet: 'Students', idField: 'StudentID', prefix: 'STU',
    fields: ['StudentCode', 'FullName', 'Gender', 'Email', 'Phone', 'ClassID', 'MajorID', 'Active'],
    required: ['StudentCode', 'FullName', 'ClassID', 'MajorID']
  },
  lecturers: {
    label: 'Lecturer', sheet: 'Lecturers', idField: 'LecturerID', prefix: 'LEC',
    fields: ['FullName', 'Gender', 'Email', 'Phone', 'Title', 'Active'],
    required: ['FullName']
  },
  subjects: {
    label: 'Subject', sheet: 'Subjects', idField: 'SubjectID', prefix: 'SUB',
    fields: ['SubjectCode', 'SubjectName', 'Credits', 'MajorID', 'Active'],
    required: ['SubjectCode', 'SubjectName', 'MajorID']
  },
  subjectAssignments: {
    label: 'Subject Assignment', sheet: 'SubjectAssignments', idField: 'AssignmentID', prefix: 'ASG',
    fields: ['MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'Active'],
    required: ['MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID']
  },
  users: {
    label: 'User', sheet: 'Users', idField: 'UserID', prefix: 'USR',
    fields: ['Username', 'Role', 'LinkedID', 'FullName', 'Email', 'Active'],
    required: ['Username', 'Role'],
    special: 'user'
  }
};

// ==========================================================================
// FILE: Utils.gs
// ==========================================================================
/**
 * Utils.gs
 * Infrastructure helpers: errors, responses, spreadsheet DAO, dates,
 * IDs, locking, validation and password cryptography.
 * No business logic lives here.
 */

// ---------------------------------------------------------------------------
// Errors & responses
// ---------------------------------------------------------------------------

/**
 * Throw an error carrying a machine-readable code that the router converts
 * into a JSON error response.
 */
function throwErr(code, message) {
  var err = new Error(message || code);
  err.code = code;
  err.isAppError = true;
  throw err;
}

function ok(data) {
  return { ok: true, data: data === undefined ? {} : data };
}

function fail(code, message) {
  return { ok: false, error: { code: code || 'ERROR', message: message || 'Something went wrong' } };
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------------------
// Request parsing
// ---------------------------------------------------------------------------

/**
 * Supports both POST (JSON body, text/plain or json content type) and GET
 * (?action=...&payload=<url-encoded JSON>). Returns a normalised request:
 *   { action: string, token: string, payload: object }
 */
function parseRequest(e) {
  var body = {};
  if (e && e.postData && e.postData.contents) {
    try {
      body = JSON.parse(e.postData.contents);
    } catch (err) {
      throwErr('BAD_JSON', 'Request body is not valid JSON');
    }
  }
  var params = (e && e.parameter) || {};

  // GET payload (optional)
  if ((!body || !body.action) && params.payload) {
    try {
      var decoded = JSON.parse(params.payload);
      for (var k in decoded) body[k] = decoded[k];
    } catch (err2) {
      throwErr('BAD_PAYLOAD', 'payload parameter is not valid JSON');
    }
  }

  var action = body.action || params.action || '';
  var token = body.token || params.token || '';
  var payload = body.payload || {};
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch (err3) { throwErr('BAD_PAYLOAD', 'payload is not valid JSON'); }
  }
  return { action: action, token: token, payload: payload || {} };
}

// ---------------------------------------------------------------------------
// Spreadsheet DAO
// ---------------------------------------------------------------------------

function getSS() {
  if (CONFIG.SPREADSHEET_ID) {
    return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throwErr('NO_SPREADSHEET', 'No spreadsheet bound. Set Script Property SPREADSHEET_ID.');
  }
  return ss;
}

function getSheet(name) {
  return getSS().getSheetByName(name);
}

function ensureSheet(name, headers) {
  var ss = getSS();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1f3b57')
      .setFontColor('#ffffff');
  }
  invalidateTableCache(name);
  return sh;
}

function ensureAllSheets() {
  Object.keys(SHEETS).forEach(function (name) {
    ensureSheet(name, SHEETS[name]);
  });
}

function getHeaders(sh) {
  var lastCol = sh.getLastColumn();
  if (lastCol === 0) return [];
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
}

/**
 * Request-scoped read cache. A single API call often reads the same sheet
 * (Students, Subjects, Classes, SubjectAssignments…) several times; caching the
 * parsed rows here avoids repeated getDataRange() round-trips, which is the
 * slowest part of an Apps Script request. The cache never outlives a request
 * (Code.gs resets it) and every write invalidates the affected sheet.
 */
var __tableCache = {};

function resetTableCache() {
  __tableCache = {};
}

function invalidateTableCache(name) {
  if (!name) { __tableCache = {}; return; }
  delete __tableCache[name];
}

/**
 * Read a full sheet as an array of plain objects keyed by header.
 * Empty rows are skipped. Date values are normalised to ISO strings.
 * Results are cached for the current request; callers get a fresh array so
 * they may sort/filter it without affecting the cached copy.
 */
function readTable(name) {
  if (Object.prototype.hasOwnProperty.call(__tableCache, name)) {
    return __tableCache[name].slice();
  }
  var sh = getSheet(name);
  if (!sh) return [];
  var values = sh.getDataRange().getValues();
  if (values.length < 2) { __tableCache[name] = []; return []; }
  var headers = values[0].map(String);
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var empty = true;
    for (var x = 0; x < row.length; x++) {
      if (row[x] !== '' && row[x] !== null) { empty = false; break; }
    }
    if (empty) continue;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      obj[headers[c]] = normaliseCell(row[c]);
    }
    out.push(obj);
  }
  __tableCache[name] = out;
  return out.slice();
}

function normaliseCell(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return v;
}

function appendObject(name, obj) {
  var sh = getSheet(name);
  if (!sh) throwErr('NO_SHEET', 'Sheet not found: ' + name);
  var headers = getHeaders(sh);
  var row = headers.map(function (h) {
    return obj[h] !== undefined && obj[h] !== null ? obj[h] : '';
  });
  sh.appendRow(row);
  invalidateTableCache(name);
  return obj;
}

function appendObjects(name, objs) {
  if (!objs || !objs.length) return;
  var sh = getSheet(name);
  var headers = getHeaders(sh);
  var rows = objs.map(function (obj) {
    return headers.map(function (h) {
      return obj[h] !== undefined && obj[h] !== null ? obj[h] : '';
    });
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
  invalidateTableCache(name);
}

function findById(name, idField, id) {
  var rows = readTable(name);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][idField]) === String(id)) return rows[i];
  }
  return null;
}

function updateObjectById(name, idField, id, patch) {
  var sh = getSheet(name);
  if (!sh) throwErr('NO_SHEET', 'Sheet not found: ' + name);
  var headers = getHeaders(sh);
  var values = sh.getDataRange().getValues();
  var idCol = headers.indexOf(idField);
  if (idCol < 0) throwErr('NO_ID', 'Missing id field ' + idField);
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][idCol]) === String(id)) {
      for (var key in patch) {
        if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
        var c = headers.indexOf(key);
        if (c >= 0) values[r][c] = patch[key] === null || patch[key] === undefined ? '' : patch[key];
      }
      sh.getRange(r + 1, 1, 1, headers.length).setValues([values[r]]);
      invalidateTableCache(name);
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// IDs, dates & general utilities
// ---------------------------------------------------------------------------

function newId(prefix) {
  var hex = Utilities.getUuid().replace(/-/g, '').substring(0, 10).toUpperCase();
  return prefix + '-' + hex;
}

function nowIso() {
  return new Date().toISOString();
}

/** Normalise any date-ish value to a YYYY-MM-DD string. */
function toDateStr(v) {
  if (!v) return '';
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(v).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  var d = new Date(s);
  if (!isNaN(d.getTime())) {
    return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return s;
}

function todayStr() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function toBool(v, defaultValue) {
  if (v === true || v === 'true' || v === 1 || v === '1') return true;
  if (v === false || v === 'false' || v === 0 || v === '0') return false;
  return defaultValue === undefined ? false : defaultValue;
}

function isActive(rec) {
  if (rec.Active === undefined || rec.Active === '') return true;
  return toBool(rec.Active, true);
}

function clean(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function requireFields(obj, fields, label) {
  var missing = [];
  fields.forEach(function (f) {
    if (clean(obj[f]) === '') missing.push(f);
  });
  if (missing.length) {
    throwErr('VALIDATION', (label || 'Record') + ' missing required field(s): ' + missing.join(', '));
  }
}

function withLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throwErr('LOCK_TIMEOUT', 'The system is busy, please try again.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Password hashing (PBKDF2-HMAC-SHA256)
// ---------------------------------------------------------------------------

function strToBytes(s) {
  return Utilities.newBlob(String(s)).getBytes().map(function (b) { return b & 0xFF; });
}

function hmacSha256(keyBytes, msgBytes) {
  return Utilities.computeHmacSha256Signature(msgBytes, keyBytes)
    .map(function (b) { return b & 0xFF; });
}

function toHex(bytes) {
  return bytes.map(function (b) {
    var h = (b & 0xFF).toString(16);
    return h.length === 1 ? '0' + h : h;
  }).join('');
}

/**
 * PBKDF2-HMAC-SHA256, 32-byte derived key (one block).
 */
function pbkdf2Sha256(passwordBytes, saltBytes, iterations) {
  var block = saltBytes.concat([0, 0, 0, 1]); // INT(1) big-endian
  var u = hmacSha256(passwordBytes, block);
  var dk = u.slice();
  for (var i = 1; i < iterations; i++) {
    u = hmacSha256(passwordBytes, u);
    for (var j = 0; j < dk.length; j++) dk[j] = dk[j] ^ u[j];
  }
  return dk;
}

function newSalt() {
  return Utilities.getUuid().replace(/-/g, '');
}

function hashPassword(password, salt, iterations) {
  var iters = iterations || CONFIG.PASSWORD_ITERATIONS;
  var s = salt || newSalt();
  var dk = pbkdf2Sha256(strToBytes(password), strToBytes(s), iters);
  return {
    salt: s,
    hash: 'pbkdf2$sha256$' + iters + '$' + s + '$' + toHex(dk)
  };
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  var parts = String(storedHash).split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2') return false;
  var iters = parseInt(parts[2], 10);
  var salt = parts[3];
  var expected = parts[4];
  var dk = pbkdf2Sha256(strToBytes(password), strToBytes(salt), iters);
  return toHex(dk) === expected;
}

// ---------------------------------------------------------------------------
// Serialisation helpers
// ---------------------------------------------------------------------------

function stripSecrets(user) {
  if (!user) return user;
  var copy = {};
  Object.keys(user).forEach(function (k) {
    if (k === 'PasswordHash' || k === 'PasswordSalt') return;
    copy[k] = user[k];
  });
  return copy;
}

function publicUser(user) {
  return {
    userId: user.UserID,
    username: user.Username,
    role: user.Role,
    linkedId: user.LinkedID || '',
    fullName: user.FullName || user.Username,
    email: user.Email || ''
  };
}

// ==========================================================================
// FILE: Auth.gs
// ==========================================================================
/**
 * Auth.gs
 * Authentication (username + password), session lifecycle and role checks.
 *
 * Sessions are opaque random tokens stored server-side in the Sessions sheet.
 * The browser only ever holds the token; it never holds a password or secret.
 */

function login(username, password) {
  username = clean(username);
  if (!username || !password) {
    throwErr('BAD_CREDENTIALS', 'Username and password are required.');
  }

  checkLoginRateLimit(username);

  var users = readTable('Users');
  var user = null;
  for (var i = 0; i < users.length; i++) {
    if (clean(users[i].Username).toLowerCase() === username.toLowerCase()) {
      user = users[i];
      break;
    }
  }

  if (!user || !isActive(user) || !verifyPassword(password, user.PasswordHash)) {
    registerFailedLogin(username);
    throwErr('BAD_CREDENTIALS', 'Incorrect username or password.');
  }

  clearLoginAttempts(username);

  var token = createSession(user);
  updateObjectById('Users', 'UserID', user.UserID, { LastLogin: nowIso() });
  cleanupExpiredSessions();

  return { token: token, user: publicUser(user) };
}

function createSession(user) {
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  var created = new Date();
  var expires = new Date(created.getTime() + CONFIG.SESSION_TTL_HOURS * 3600 * 1000);
  appendObject('Sessions', {
    SessionID: token,
    UserID: user.UserID,
    Role: user.Role,
    CreatedAt: created.toISOString(),
    ExpiresAt: expires.toISOString(),
    LastSeen: created.toISOString(),
    UserAgent: ''
  });
  return token;
}

/**
 * Resolve a token to a live session + fresh user record.
 * Rejects expired/deactivated sessions.
 */
function requireSession(token) {
  if (!token) throwErr('UNAUTHORIZED', 'Authentication required.');
  var sessions = readTable('Sessions');
  var session = null;
  var now = new Date().getTime();
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].SessionID === token) {
      session = sessions[i];
      break;
    }
  }
  if (!session) throwErr('UNAUTHORIZED', 'Session not found. Please log in again.');

  var exp = new Date(session.ExpiresAt).getTime();
  if (!exp || exp < now) {
    removeSession(token);
    throwErr('SESSION_EXPIRED', 'Session expired. Please log in again.');
  }

  var user = findById('Users', 'UserID', session.UserID);
  if (!user || !isActive(user)) {
    removeSession(token);
    throwErr('UNAUTHORIZED', 'Account is no longer active.');
  }

  // Touch last-seen at most once every 5 minutes. Writing the Sessions sheet on
  // every request was a needless full-sheet write and a real slowdown.
  var lastSeen = new Date(session.LastSeen).getTime();
  if (!lastSeen || (new Date().getTime() - lastSeen) > 5 * 60 * 1000) {
    try {
      updateObjectById('Sessions', 'SessionID', token, { LastSeen: new Date().toISOString() });
    } catch (ignored) {}
  }

  return {
    token: token,
    userId: user.UserID,
    role: user.Role,
    linkedId: user.LinkedID || '',
    fullName: user.FullName || user.Username,
    email: user.Email || '',
    user: user
  };
}

function requireRole(session, roles) {
  if (!session) throwErr('UNAUTHORIZED', 'Authentication required.');
  if (roles.indexOf(session.role) === -1) {
    throwErr('FORBIDDEN', 'You do not have permission to perform this action.');
  }
}

function logout(token) {
  removeSession(token);
}

/**
 * Self-service password change. Requires the current password, enforces the
 * minimum length, re-hashes with a fresh salt and invalidates all sessions.
 */
function changePassword(session, payload) {
  payload = payload || {};
  var user = findById('Users', 'UserID', session.userId);
  if (!user) throwErr('NOT_FOUND', 'User not found.');
  if (!verifyPassword(payload.currentPassword || '', user.PasswordHash)) {
    throwErr('BAD_CREDENTIALS', 'Current password is incorrect.');
  }
  var next = clean(payload.newPassword);
  if (next.length < CONFIG.MIN_PASSWORD_LENGTH) {
    throwErr('VALIDATION', 'New password must be at least ' + CONFIG.MIN_PASSWORD_LENGTH + ' characters.');
  }
  var hp = hashPassword(next);
  updateObjectById('Users', 'UserID', user.UserID, { PasswordHash: hp.hash, PasswordSalt: hp.salt });
  // Invalidate every session for this user, then issue a fresh one.
  readTable('Sessions').forEach(function (s) {
    if (String(s.UserID) === String(user.UserID)) removeSession(s.SessionID);
  });
  var token = createSession(user);
  return { changed: true, token: token };
}

function removeSession(token) {
  var sh = getSheet('Sessions');
  if (!sh) return;
  var values = sh.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (values[r][0] === token) {
      sh.deleteRow(r + 1);
      invalidateTableCache('Sessions');
      return true;
    }
  }
  return false;
}

function cleanupExpiredSessions() {
  try {
    var sh = getSheet('Sessions');
    if (!sh) return;
    var now = new Date().getTime();
    var values = sh.getDataRange().getValues();
    var removed = false;
    for (var r = values.length - 1; r >= 1; r--) {
      var exp = new Date(values[r][4]).getTime();
      if (!exp || exp < now) { sh.deleteRow(r + 1); removed = true; }
    }
    if (removed) invalidateTableCache('Sessions');
  } catch (ignored) {}
}

// ---------------------------------------------------------------------------
// Login rate limiting (per username, stored in cache)
// ---------------------------------------------------------------------------

function checkLoginRateLimit(username) {
  var cache = CacheService.getScriptCache();
  var key = 'login_lock_' + username.toLowerCase();
  if (cache.get(key)) {
    throwErr('RATE_LIMITED', 'Too many failed attempts. Try again in a few minutes.');
  }
}

function registerFailedLogin(username) {
  var cache = CacheService.getScriptCache();
  var cKey = 'login_count_' + username.toLowerCase();
  var count = parseInt(cache.get(cKey) || '0', 10) + 1;
  cache.put(cKey, String(count), CONFIG.LOGIN_LOCK_MINUTES * 60);
  if (count >= CONFIG.MAX_LOGIN_ATTEMPTS) {
    cache.put('login_lock_' + username.toLowerCase(), '1', CONFIG.LOGIN_LOCK_MINUTES * 60);
    cache.remove(cKey);
  }
}

function clearLoginAttempts(username) {
  var cache = CacheService.getScriptCache();
  cache.remove('login_count_' + username.toLowerCase());
  cache.remove('login_lock_' + username.toLowerCase());
}

// ==========================================================================
// FILE: Data.gs
// ==========================================================================
/**
 * Data.gs
 * Read APIs for reference data plus shared scoping/authorisation helpers.
 */

function byId(rows, field, id) {
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][field]) === String(id)) return rows[i];
  }
  return null;
}

/** Build an id -> row lookup so hot loops avoid O(n) searches per record. */
function indexBy(rows, field) {
  var map = {};
  (rows || []).forEach(function (row) {
    map[String(row[field])] = row;
  });
  return map;
}

function activeOnly(rows) {
  return rows.filter(isActive);
}

// ---------------------------------------------------------------------------
// Reference lists
// ---------------------------------------------------------------------------

function listMajors(payload) {
  var rows = readTable('Majors');
  if (!(payload && payload.includeInactive)) rows = activeOnly(rows);
  return rows.map(function (m) {
    return {
      majorId: m.MajorID, majorCode: m.MajorCode, majorName: m.MajorName,
      description: m.Description, active: isActive(m)
    };
  }).sort(function (a, b) { return a.majorName.localeCompare(b.majorName); });
}

function listAcademicYears(payload) {
  payload = payload || {};
  var rows = readTable('AcademicYears');
  if (!payload.includeInactive) rows = activeOnly(rows);
  if (payload.majorId) rows = rows.filter(function (r) { return String(r.MajorID) === String(payload.majorId); });
  return rows.map(function (r) {
    return {
      yearId: r.YearID, majorId: r.MajorID, yearLabel: r.YearLabel,
      startDate: r.StartDate, endDate: r.EndDate, active: isActive(r)
    };
  }).sort(function (a, b) { return String(b.yearLabel).localeCompare(String(a.yearLabel)); });
}

function listSemesters(payload) {
  payload = payload || {};
  var rows = readTable('Semesters');
  if (!payload.includeInactive) rows = activeOnly(rows);
  if (payload.yearId) rows = rows.filter(function (r) { return String(r.YearID) === String(payload.yearId); });
  if (payload.majorId) rows = rows.filter(function (r) { return String(r.MajorID) === String(payload.majorId); });
  return rows.map(function (r) {
    return {
      semesterId: r.SemesterID, yearId: r.YearID, majorId: r.MajorID,
      semesterName: r.SemesterName, startDate: r.StartDate, endDate: r.EndDate, active: isActive(r)
    };
  });
}

function listClasses(payload) {
  payload = payload || {};
  var rows = readTable('Classes');
  if (!payload.includeInactive) rows = activeOnly(rows);
  if (payload.majorId) rows = rows.filter(function (r) { return String(r.MajorID) === String(payload.majorId); });
  if (payload.yearId) rows = rows.filter(function (r) { return String(r.YearID) === String(payload.yearId); });
  return rows.map(function (r) {
    return {
      classId: r.ClassID, majorId: r.MajorID, yearId: r.YearID,
      className: r.ClassName, description: r.Description, active: isActive(r)
    };
  }).sort(function (a, b) { return a.className.localeCompare(b.className); });
}

function listSubjects(payload) {
  payload = payload || {};
  var rows = readTable('Subjects');
  if (!payload.includeInactive) rows = activeOnly(rows);
  if (payload.majorId) rows = rows.filter(function (r) { return String(r.MajorID) === String(payload.majorId); });
  if (payload.subjectIds && payload.subjectIds.length) {
    var set = {};
    payload.subjectIds.forEach(function (id) { set[String(id)] = true; });
    rows = rows.filter(function (r) { return set[String(r.SubjectID)]; });
  }
  return rows.map(function (r) {
    return {
      subjectId: r.SubjectID, subjectCode: r.SubjectCode, subjectName: r.SubjectName,
      credits: r.Credits, majorId: r.MajorID, active: isActive(r)
    };
  }).sort(function (a, b) { return a.subjectName.localeCompare(b.subjectName); });
}

function listLecturers(payload) {
  payload = payload || {};
  var rows = readTable('Lecturers');
  if (!payload.includeInactive) rows = activeOnly(rows);
  return rows.map(function (r) {
    return {
      lecturerId: r.LecturerID, fullName: r.FullName, gender: r.Gender,
      email: r.Email, phone: r.Phone, title: r.Title, active: isActive(r)
    };
  }).sort(function (a, b) { return a.fullName.localeCompare(b.fullName); });
}

function listStudents(payload) {
  payload = payload || {};
  var rows = readTable('Students');
  if (!payload.includeInactive) rows = activeOnly(rows);
  if (payload.classId) rows = rows.filter(function (r) { return String(r.ClassID) === String(payload.classId); });
  if (payload.majorId) rows = rows.filter(function (r) { return String(r.MajorID) === String(payload.majorId); });
  return rows.map(function (r) {
    return {
      studentId: r.StudentID, studentCode: r.StudentCode, fullName: r.FullName,
      gender: r.Gender, email: r.Email, phone: r.Phone,
      classId: r.ClassID, majorId: r.MajorID, active: isActive(r)
    };
  }).sort(function (a, b) { return a.fullName.localeCompare(b.fullName); });
}

/**
 * Assignments enriched with human-readable names.
 * Lecturers only see their own; students see their class.
 */
function listAssignments(session, payload) {
  payload = payload || {};
  var rows = readTable('SubjectAssignments');
  if (!payload.includeInactive) rows = activeOnly(rows);

  var classes = readTable('Classes');
  var subjects = readTable('Subjects');
  var lecturers = readTable('Lecturers');
  var majors = readTable('Majors');
  var years = readTable('AcademicYears');
  var semesters = readTable('Semesters');

  if (session.role === 'Lecturer') {
    rows = rows.filter(function (r) { return String(r.LecturerID) === String(session.linkedId); });
  } else if (session.role === 'Student') {
    var student = findById('Students', 'StudentID', session.linkedId);
    if (student) rows = rows.filter(function (r) { return String(r.ClassID) === String(student.ClassID); });
  }

  if (payload.majorId) rows = rows.filter(function (r) { return String(r.MajorID) === String(payload.majorId); });
  if (payload.yearId) rows = rows.filter(function (r) { return String(r.YearID) === String(payload.yearId); });
  if (payload.semesterId) rows = rows.filter(function (r) { return String(r.SemesterID) === String(payload.semesterId); });
  if (payload.classId) rows = rows.filter(function (r) { return String(r.ClassID) === String(payload.classId); });
  if (payload.subjectId) rows = rows.filter(function (r) { return String(r.SubjectID) === String(payload.subjectId); });
  if (payload.lecturerId) rows = rows.filter(function (r) { return String(r.LecturerID) === String(payload.lecturerId); });

  return rows.map(function (r) {
    var cls = byId(classes, 'ClassID', r.ClassID);
    var sub = byId(subjects, 'SubjectID', r.SubjectID);
    var lec = byId(lecturers, 'LecturerID', r.LecturerID);
    var maj = byId(majors, 'MajorID', r.MajorID);
    var yr = byId(years, 'YearID', r.YearID);
    var sem = byId(semesters, 'SemesterID', r.SemesterID);
    return {
      assignmentId: r.AssignmentID,
      majorId: r.MajorID, majorName: maj ? maj.MajorName : '',
      yearId: r.YearID, yearLabel: yr ? yr.YearLabel : '',
      semesterId: r.SemesterID, semesterName: sem ? sem.SemesterName : '',
      classId: r.ClassID, className: cls ? cls.ClassName : '',
      subjectId: r.SubjectID, subjectCode: sub ? sub.SubjectCode : '', subjectName: sub ? sub.SubjectName : '',
      lecturerId: r.LecturerID, lecturerName: lec ? lec.FullName : '',
      active: isActive(r)
    };
  }).sort(function (a, b) {
    return (a.className + a.subjectName).localeCompare(b.className + b.subjectName);
  });
}

// ---------------------------------------------------------------------------
// Scoping / authorisation helpers
// ---------------------------------------------------------------------------

function getAssignment(assignmentId) {
  var a = findById('SubjectAssignments', 'AssignmentID', assignmentId);
  if (!a || !isActive(a)) throwErr('NOT_FOUND', 'Assignment not found.');
  return a;
}

/**
 * Authorise a user to act on an assignment:
 *  - Admin: always
 *  - Lecturer: only if the assignment belongs to them
 */
function assertAssignmentAccess(session, assignment) {
  if (session.role === 'Admin') return;
  if (session.role === 'Lecturer' && String(assignment.LecturerID) === String(session.linkedId)) return;
  throwErr('FORBIDDEN', 'You are not assigned to this class/subject.');
}

function lecturerAssignmentIds(session) {
  var rows = activeOnly(readTable('SubjectAssignments'));
  if (session.role === 'Admin') return rows.map(function (r) { return r.AssignmentID; });
  return rows.filter(function (r) {
    return String(r.LecturerID) === String(session.linkedId);
  }).map(function (r) { return r.AssignmentID; });
}

// ==========================================================================
// FILE: Attendance.gs
// ==========================================================================
/**
 * Attendance.gs
 * Attendance sheet retrieval, bulk saving with duplicate protection,
 * corrections with audit logging, and history.
 */

function assertStatus(status) {
  if (ATTENDANCE_STATUSES.indexOf(status) === -1) {
    throwErr('VALIDATION', 'Invalid attendance status: ' + status);
  }
}

function attendanceKey(studentId, subjectId, classId, date, sessionName) {
  return [studentId, subjectId, classId, toDateStr(date), clean(sessionName) || 'Regular'].join('|');
}

/**
 * Map AttendanceID -> earliest approved self check-in time. The report uses
 * it for the "time in" column; records marked by hand fall back to CreatedAt.
 */
function approvedCheckinTimes() {
  var map = {};
  readTable('CheckinRequests').forEach(function (q) {
    if (q.Status !== 'Approved' || !q.AttendanceID) return;
    var key = String(q.AttendanceID);
    if (!map[key] || String(q.RequestedAt) < map[key]) map[key] = q.RequestedAt;
  });
  return map;
}

/** Read "16 min late" from an attendance note written by the QR flow. */
function lateMinutesFromNote(notes) {
  var m = String(notes || '').match(/(\d+)\s*min(?:ute)?s?\s*late/i);
  return m ? parseInt(m[1], 10) : 0;
}

/**
 * Load everything the marking screen needs: the assignment, its students
 * and any already-saved attendance for the chosen date/session.
 */
function getAttendanceSheet(session, payload) {
  payload = payload || {};
  var assignment = getAssignment(payload.assignmentId);
  assertAssignmentAccess(session, assignment);

  var date = toDateStr(payload.date) || todayStr();
  var sessionName = clean(payload.session) || 'Regular';

  var students = activeOnly(readTable('Students')).filter(function (s) {
    return String(s.ClassID) === String(assignment.ClassID);
  }).map(function (s) {
    return { studentId: s.StudentID, studentCode: s.StudentCode, fullName: s.FullName, gender: s.Gender };
  });

  var records = readTable('Attendance').filter(function (r) {
    return String(r.ClassID) === String(assignment.ClassID) &&
      String(r.SubjectID) === String(assignment.SubjectID) &&
      toDateStr(r.AttendanceDate) === date &&
      (clean(r.Session) || 'Regular') === sessionName;
  });

  var recordMap = {};
  records.forEach(function (r) { recordMap[String(r.StudentID)] = r; });
  var checkinMap = approvedCheckinTimes();

  var summary = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
  var merged = students.map(function (s) {
    var rec = recordMap[String(s.studentId)];
    var status = rec ? rec.Status : '';
    var attendanceId = rec ? rec.AttendanceID : '';
    var attended = status === 'Present' || status === 'Late';
    var approvedAt = checkinMap[String(attendanceId)] || '';
    var lateMinutes = 0;
    if (status === 'Late') {
      lateMinutes = (approvedAt ? checkinLateMinutes(sessionName, approvedAt) : 0) ||
        lateMinutesFromNote(rec ? rec.Notes : '');
    }
    if (status === 'Present') summary.present++;
    else if (status === 'Absent') summary.absent++;
    else if (status === 'Late') summary.late++;
    else if (status === 'Excused') summary.excused++;
    else summary.unmarked++;
    return {
      studentId: s.studentId, studentCode: s.studentCode, fullName: s.fullName, gender: s.gender,
      status: status, notes: rec ? rec.Notes : '', attendanceId: attendanceId,
      checkInAt: attended ? (approvedAt || (rec && rec.CreatedAt) || '') : '',
      checkOutAt: '',
      lateMinutes: lateMinutes
    };
  });

  return {
    assignment: enrichAssignment(assignment),
    date: date,
    session: sessionName,
    students: merged,
    summary: summary
  };
}

function enrichAssignment(a) {
  var cls = findById('Classes', 'ClassID', a.ClassID) || {};
  var sub = findById('Subjects', 'SubjectID', a.SubjectID) || {};
  var lec = findById('Lecturers', 'LecturerID', a.LecturerID) || {};
  return {
    assignmentId: a.AssignmentID, majorId: a.MajorID, yearId: a.YearID, semesterId: a.SemesterID,
    classId: a.ClassID, className: cls.ClassName || '',
    subjectId: a.SubjectID, subjectCode: sub.SubjectCode || '', subjectName: sub.SubjectName || '',
    lecturerId: a.LecturerID, lecturerName: lec.FullName || ''
  };
}

/**
 * Bulk save. Creates new records and updates changed ones atomically under a
 * script lock. Rules:
 *  - only one record per (student, subject, class, date, session)
 *  - corrections are written to AttendanceAuditLog
 */
function saveAttendance(session, payload) {
  payload = payload || {};
  var assignment = getAssignment(payload.assignmentId);
  assertAssignmentAccess(session, assignment);

  var date = toDateStr(payload.date);
  if (!date) throwErr('VALIDATION', 'Attendance date is required.');
  var sessionName = clean(payload.session) || 'Regular';
  var records = payload.records || [];
  if (!Array.isArray(records) || records.length === 0) {
    throwErr('VALIDATION', 'No attendance records supplied.');
  }

  var classStudents = activeOnly(readTable('Students')).filter(function (s) {
    return String(s.ClassID) === String(assignment.ClassID);
  });
  var validStudent = {};
  classStudents.forEach(function (s) { validStudent[String(s.StudentID)] = true; });

  // Validate and de-duplicate (last entry per student wins) so a repeated
  // student can never produce two records in a single submission.
  var byStudent = {};
  records.forEach(function (rec) {
    if (!rec.studentId || !validStudent[String(rec.studentId)]) {
      throwErr('VALIDATION', 'Student not in this class: ' + (rec.studentId || '(empty)'));
    }
    assertStatus(rec.status);
    byStudent[String(rec.studentId)] = rec;
  });
  var deduped = Object.keys(byStudent).map(function (id) { return byStudent[id]; });

  var result = withLock(function () {
    return applyAttendanceRecords(session, assignment, date, sessionName, deduped);
  });

  return {
    date: date,
    session: sessionName,
    saved: deduped.length,
    created: result.counts.created,
    updated: result.counts.updated,
    unchanged: result.counts.unchanged
  };
}

/**
 * Write attendance rows for one assignment/date/session.
 * The caller MUST already hold the script lock.
 * Returns { counts, ids } where ids maps studentId -> AttendanceID.
 */
function applyAttendanceRecords(session, assignment, date, sessionName, records) {
  var sh = getSheet('Attendance');
  if (!sh) throwErr('NO_SHEET', 'Sheet not found: Attendance');
  var headers = getHeaders(sh);
  var col = {};
  headers.forEach(function (h, i) { col[h] = i; });

  // Read the sheet ONCE and update all changed rows in a single write.
  // The old code called updateObjectById per record, which re-read the whole
  // sheet for every change — very slow when a lecturer corrects many rows.
  var values = sh.getDataRange().getValues();
  var indexByKey = {};
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var k = attendanceKey(row[col.StudentID], row[col.SubjectID], row[col.ClassID], row[col.AttendanceDate], row[col.Session]);
    indexByKey[k] = r;
  }

  var newRows = [];
  var newByKey = {};
  var auditRows = [];
  var now = nowIso();
  var counts = { created: 0, updated: 0, unchanged: 0 };
  var ids = {};
  var touched = [];

  records.forEach(function (rec) {
    var key = attendanceKey(rec.studentId, assignment.SubjectID, assignment.ClassID, date, sessionName);
    var notes = clean(rec.notes);
    var rIdx = indexByKey[key];

    if (rIdx === undefined && !newByKey[key]) {
      var rowObj = {
        AttendanceID: newId('ATT'),
        MajorID: assignment.MajorID,
        YearID: assignment.YearID,
        SemesterID: assignment.SemesterID,
        ClassID: assignment.ClassID,
        SubjectID: assignment.SubjectID,
        LecturerID: assignment.LecturerID,
        AssignmentID: assignment.AssignmentID,
        StudentID: rec.studentId,
        AttendanceDate: date,
        Session: sessionName,
        Status: rec.status,
        Notes: notes,
        RecordedBy: session.userId,
        CreatedAt: now,
        UpdatedAt: now
      };
      var arr = headers.map(function (h) {
        return rowObj[h] !== undefined && rowObj[h] !== null ? rowObj[h] : '';
      });
      newRows.push(arr);
      newByKey[key] = arr;
      ids[String(rec.studentId)] = rowObj.AttendanceID;
      counts.created++;
      auditRows.push(auditRow(rowObj.AttendanceID, 'CREATE', '', rec.status, '', notes, session.userId, '', now));
      return;
    }

    var target = rIdx !== undefined ? values[rIdx] : newByKey[key];
    var prevStatus = target[col.Status];
    var prevNotes = target[col.Notes];
    ids[String(rec.studentId)] = target[col.AttendanceID];

    if (String(prevStatus) === String(rec.status) && clean(prevNotes) === notes) {
      counts.unchanged++;
      return;
    }
    if (rIdx !== undefined) touched.push(rIdx);
    target[col.Status] = rec.status;
    target[col.Notes] = notes;
    target[col.UpdatedAt] = now;
    target[col.RecordedBy] = session.userId;
    auditRows.push(auditRow(target[col.AttendanceID], 'UPDATE', prevStatus, rec.status, prevNotes, notes, session.userId, clean(rec.reason), now));
    counts.updated++;
  });

  if (touched.length) {
    touched.sort(function (a, b) { return a - b; });
    var first = touched[0];
    var last = touched[touched.length - 1];
    var block = values.slice(first, last + 1);
    sh.getRange(first + 1, 1, block.length, headers.length).setValues(block);
    invalidateTableCache('Attendance');
  }
  if (newRows.length) {
    sh.getRange(sh.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
    invalidateTableCache('Attendance');
  }
  if (auditRows.length) appendObjects('AttendanceAuditLog', auditRows);

  return { counts: counts, ids: ids };
}

function auditRow(attendanceId, action, oldStatus, newStatus, oldNotes, newNotes, userId, reason, when) {
  return {
    LogID: newId('LOG'),
    AttendanceID: attendanceId,
    Action: action,
    OldStatus: oldStatus || '',
    NewStatus: newStatus || '',
    OldNotes: oldNotes || '',
    NewNotes: newNotes || '',
    ChangedBy: userId,
    ChangedAt: when || nowIso(),
    Reason: reason || ''
  };
}

/**
 * Correct a single attendance record.
 */
function updateAttendance(session, payload) {
  payload = payload || {};
  var record = findById('Attendance', 'AttendanceID', payload.attendanceId);
  if (!record) throwErr('NOT_FOUND', 'Attendance record not found.');
  var assignment = getAssignment(record.AssignmentID);
  assertAssignmentAccess(session, assignment);
  assertStatus(payload.status);

  var notes = payload.notes !== undefined ? clean(payload.notes) : clean(record.Notes);

  return withLock(function () {
    if (record.Status === payload.status && clean(record.Notes) === notes) {
      return { updated: false, record: record };
    }
    var now = nowIso();
    updateObjectById('Attendance', 'AttendanceID', record.AttendanceID, {
      Status: payload.status, Notes: notes, UpdatedAt: now, RecordedBy: session.userId
    });
    appendObject('AttendanceAuditLog', auditRow(
      record.AttendanceID, 'UPDATE', record.Status, payload.status,
      record.Notes, notes, session.userId, clean(payload.reason), now
    ));
    return { updated: true, record: findById('Attendance', 'AttendanceID', record.AttendanceID) };
  });
}

/**
 * Attendance history with filters and enrichment.
 */
function getAttendanceHistory(session, payload) {
  payload = payload || {};
  var records = readTable('Attendance');

  // Scope by role.
  if (session.role === 'Lecturer') {
    var ids = lecturerAssignmentIds(session);
    var idSet = {};
    ids.forEach(function (id) { idSet[String(id)] = true; });
    records = records.filter(function (r) { return idSet[String(r.AssignmentID)]; });
  } else if (session.role === 'Student') {
    records = records.filter(function (r) { return String(r.StudentID) === String(session.linkedId); });
  }

  if (payload.assignmentId) records = records.filter(function (r) { return String(r.AssignmentID) === String(payload.assignmentId); });
  if (payload.classId) records = records.filter(function (r) { return String(r.ClassID) === String(payload.classId); });
  if (payload.subjectId) records = records.filter(function (r) { return String(r.SubjectID) === String(payload.subjectId); });
  if (payload.studentId) records = records.filter(function (r) { return String(r.StudentID) === String(payload.studentId); });
  if (payload.from) records = records.filter(function (r) { return toDateStr(r.AttendanceDate) >= toDateStr(payload.from); });
  if (payload.to) records = records.filter(function (r) { return toDateStr(r.AttendanceDate) <= toDateStr(payload.to); });

  // Precompute the sort keys once instead of re-parsing dates in every
  // comparison (O(n) instead of O(n log n) date conversions).
  var keyed = records.map(function (r) {
    return { r: r, d: toDateStr(r.AttendanceDate), c: String(r.CreatedAt) };
  });
  keyed.sort(function (a, b) {
    if (a.d !== b.d) return b.d.localeCompare(a.d);
    return b.c.localeCompare(a.c);
  });
  records = keyed.map(function (k) { return k.r; });

  var total = records.length;
  var all = payload.all === true || payload.all === 'true';
  var pageSize = parseInt(payload.pageSize, 10);
  if (!(pageSize > 0)) pageSize = parseInt(payload.limit, 10);
  if (!(pageSize > 0)) pageSize = 22;
  pageSize = Math.min(pageSize, 200);
  var page = parseInt(payload.page, 10);
  if (!(page > 0)) page = 1;
  var totalPages = all ? 1 : Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) page = totalPages;

  var pageRecords = all
    ? records
    : records.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);

  // Enrich only the rows being returned, not the whole table.
  var paged = [];
  if (pageRecords.length) {
    var studentMap = indexBy(readTable('Students'), 'StudentID');
    var subjectMap = indexBy(readTable('Subjects'), 'SubjectID');
    var classMap = indexBy(readTable('Classes'), 'ClassID');
    var lecturerMap = indexBy(readTable('Lecturers'), 'LecturerID');
    var checkinMap = approvedCheckinTimes();

    paged = pageRecords.map(function (r) {
      var stu = studentMap[String(r.StudentID)];
      var sub = subjectMap[String(r.SubjectID)];
      var cls = classMap[String(r.ClassID)];
      var lec = lecturerMap[String(r.LecturerID)];
      var attended = r.Status === 'Present' || r.Status === 'Late';
      var approvedAt = checkinMap[String(r.AttendanceID)] || '';
      var lateMinutes = 0;
      if (r.Status === 'Late') {
        lateMinutes = (approvedAt ? checkinLateMinutes(r.Session || 'Regular', approvedAt) : 0) ||
          lateMinutesFromNote(r.Notes);
      }
      return {
        attendanceId: r.AttendanceID,
        attendanceDate: toDateStr(r.AttendanceDate),
        session: r.Session || 'Regular',
        status: r.Status,
        notes: r.Notes,
        studentId: r.StudentID,
        studentCode: stu ? stu.StudentCode : '',
        studentName: stu ? stu.FullName : '',
        subjectId: r.SubjectID,
        subjectName: sub ? sub.SubjectName : '',
        subjectCode: sub ? sub.SubjectCode : '',
        classId: r.ClassID,
        className: cls ? cls.ClassName : '',
        lecturerName: lec ? lec.FullName : '',
        checkInAt: attended ? (approvedAt || r.CreatedAt || '') : '',
        checkOutAt: '',
        lateMinutes: lateMinutes,
        updatedAt: r.UpdatedAt
      };
    });
  }

  return {
    records: paged,
    total: total,
    page: all ? 1 : page,
    pageSize: all ? total : pageSize,
    totalPages: totalPages,
    hasPrev: !all && page > 1,
    hasNext: !all && page < totalPages
  };
}

/**
 * Audit log for a specific attendance record (admin only route).
 */
function getAttendanceAudit(payload) {
  var logs = readTable('AttendanceAuditLog');
  if (payload && payload.attendanceId) {
    logs = logs.filter(function (l) { return String(l.AttendanceID) === String(payload.attendanceId); });
  }
  logs.sort(function (a, b) { return String(b.ChangedAt).localeCompare(String(a.ChangedAt)); });
  return logs;
}

// ==========================================================================
// FILE: Checkin.gs
// ==========================================================================
/**
 * Checkin.gs
 * QR / short-code self check-in sessions and lecturer approval.
 *
 * Flow:
 *  1. A lecturer starts a short-lived session for an assignment/date/session.
 *  2. Students scan the QR (or enter the code) and submit a Pending request.
 *  3. The lecturer approves (Present/Late) or rejects each request.
 *
 * Every request is scoped to the assignment owner and every approval reuses the
 * same locked attendance writer as manual marking, so duplicates are impossible.
 */

function checkinExpired(expiresAt) {
  var t = new Date(expiresAt).getTime();
  return !t || t <= new Date().getTime();
}

function normaliseCheckinTtl(minutes) {
  var ttl = parseInt(minutes, 10);
  var options = CONFIG.CHECKIN_TTL_OPTIONS || [CONFIG.CHECKIN_TTL_MINUTES];
  if (options.indexOf(ttl) === -1) ttl = CONFIG.CHECKIN_TTL_MINUTES;
  return ttl;
}

function checkinTtlOf(row) {
  var created = new Date(row.CreatedAt).getTime();
  var expires = new Date(row.ExpiresAt).getTime();
  if (!created || !expires || expires <= created) return CONFIG.CHECKIN_TTL_MINUTES;
  return Math.max(1, Math.round((expires - created) / 60000));
}

function clockSeconds(value) {
  var parts = String(value || '').split(':');
  var h = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10);
  var s = parseInt(parts[2] || 0, 10);
  if (!isFinite(h) || !isFinite(m) || !isFinite(s)) return 0;
  return h * 3600 + m * 60 + s;
}

/**
 * Evening sessions start at 17:30. A scan through 17:45 is on time; after that
 * the student is Late by the number of whole minutes since 17:30.
 */
function checkinLateMinutes(sessionName, when) {
  if (!/evening/i.test(clean(sessionName))) return 0;
  var date = when instanceof Date ? when : new Date(when);
  if (!date || isNaN(date.getTime())) return 0;

  var raw = Utilities.formatDate(date, Session.getScriptTimeZone(), 'HH:mm:ss');
  var scanned = clockSeconds(raw);
  var start = clockSeconds(CONFIG.EVENING_START_TIME);
  var grace = (parseInt(CONFIG.EVENING_GRACE_MINUTES, 10) || 0) * 60;
  if (scanned <= start + grace) return 0;
  return Math.floor((scanned - start) / 60);
}

/**
 * Instant when evening check-in closes (CONFIG.EVENING_END_TIME) on the
 * attendance date, in the script timezone. Returns null for other sessions.
 */
function checkinEndAt(attendanceDate, sessionName) {
  if (!/evening/i.test(clean(sessionName))) return null;
  var end = clean(CONFIG.EVENING_END_TIME);
  if (!end) return null;
  if (/^\d{1,2}:\d{2}$/.test(end)) end += ':00';
  try {
    return Utilities.parseDate(
      toDateStr(attendanceDate) + ' ' + end,
      Session.getScriptTimeZone(),
      'yyyy-MM-dd HH:mm:ss'
    );
  } catch (e) {
    return null;
  }
}

/**
 * Expiry instant for a check-in session: its scan window, capped so an
 * evening session never stays open past the class end time.
 */
function checkinExpiresAt(attendanceDate, sessionName, ttlMinutes) {
  var minutes = parseInt(ttlMinutes, 10);
  if (!(minutes > 0)) minutes = CONFIG.CHECKIN_TTL_MINUTES;
  var expires = new Date(Date.now() + minutes * 60000);
  var endAt = checkinEndAt(attendanceDate, sessionName);
  if (endAt && endAt.getTime() < expires.getTime()) expires = endAt;
  return expires;
}

function assertCheckinWindowOpen(attendanceDate, sessionName) {
  var endAt = checkinEndAt(attendanceDate, sessionName);
  if (endAt && Date.now() >= endAt.getTime()) {
    throwErr('CHECKIN_CLOSED', 'Evening check-in closes at ' + clean(CONFIG.EVENING_END_TIME) + '.');
  }
}

function lazyExpireCheckin(row) {
  if (row && row.Status === 'Open' && checkinExpired(row.ExpiresAt)) {
    var now = nowIso();
    updateObjectById('CheckinSessions', 'CheckinSessionID', row.CheckinSessionID, {
      Status: 'Expired', ClosedAt: now
    });
    row.Status = 'Expired';
    row.ClosedAt = now;
  }
  return row;
}

function checkinSessionView(row, includeSecret) {
  var assignment = findById('SubjectAssignments', 'AssignmentID', row.AssignmentID) || { AssignmentID: '' };
  var enriched = enrichAssignment(assignment);
  var out = {
    checkinSessionId: row.CheckinSessionID,
    assignmentId: row.AssignmentID,
    attendanceDate: toDateStr(row.AttendanceDate),
    session: clean(row.Session) || 'Regular',
    status: row.Status,
    expiresAt: row.ExpiresAt,
    ttlMinutes: checkinTtlOf(row),
    createdAt: row.CreatedAt,
    closedAt: row.ClosedAt || '',
    majorId: row.MajorID,
    classId: row.ClassID,
    subjectId: row.SubjectID,
    lecturerId: row.LecturerID,
    className: enriched.className || '',
    subjectCode: enriched.subjectCode || '',
    subjectName: enriched.subjectName || '',
    lecturerName: enriched.lecturerName || ''
  };
  if (includeSecret) {
    out.token = row.Token;
    out.code = row.Code;
  }
  return out;
}

function uniqueCheckinCode(rows) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var used = {};
  rows.forEach(function (r) {
    if (r.Status === 'Open' && r.Code) used[String(r.Code).toUpperCase()] = true;
  });
  for (var attempt = 0; attempt < 50; attempt++) {
    var code = '';
    for (var i = 0; i < CONFIG.CHECKIN_CODE_LENGTH; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    if (!used[code]) return code;
  }
  return String(new Date().getTime()).slice(-CONFIG.CHECKIN_CODE_LENGTH);
}

function findCheckinByToken(token) {
  if (!token) return null;
  var rows = readTable('CheckinSessions');
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].Token) === String(token)) return rows[i];
  }
  return null;
}

function findCheckinByCode(code) {
  if (!code) return null;
  var wanted = String(code).toUpperCase();
  var matches = readTable('CheckinSessions').filter(function (r) {
    return String(r.Code || '').toUpperCase() === wanted;
  });
  if (!matches.length) return null;
  matches.sort(function (a, b) { return String(b.CreatedAt).localeCompare(String(a.CreatedAt)); });
  return matches[0];
}

function resolveCheckinSession(payload) {
  payload = payload || {};
  var token = clean(payload.token);
  var code = clean(payload.code).toUpperCase();
  var row = token ? findCheckinByToken(token) : null;
  if (!row && code) row = findCheckinByCode(code);
  if (!row) throwErr('CHECKIN_NOT_FOUND', 'Check-in session not found.');
  return lazyExpireCheckin(row);
}

function findCheckinStudent(session) {
  var student = findById('Students', 'StudentID', session.linkedId);
  if (!student || !isActive(student)) {
    throwErr('FORBIDDEN', 'Your student record is not available.');
  }
  return student;
}

function assertStudentInAssignment(student, assignment) {
  if (String(student.ClassID) !== String(assignment.ClassID)) {
    throwErr('NOT_IN_CLASS', 'You are not enrolled in this class.');
  }
}

function findAttendanceForCheckin(assignment, studentId, date, sessionName) {
  var wanted = attendanceKey(studentId, assignment.SubjectID, assignment.ClassID, date, sessionName);
  var records = readTable('Attendance');
  for (var i = 0; i < records.length; i++) {
    var r = records[i];
    if (attendanceKey(r.StudentID, r.SubjectID, r.ClassID, r.AttendanceDate, r.Session) === wanted) return r;
  }
  return null;
}

function latestCheckinRequest(checkinSessionId, studentId) {
  var rows = readTable('CheckinRequests').filter(function (r) {
    return String(r.CheckinSessionID) === String(checkinSessionId) &&
      String(r.StudentID) === String(studentId);
  });
  if (!rows.length) return null;
  rows.sort(function (a, b) { return String(b.RequestedAt).localeCompare(String(a.RequestedAt)); });
  return rows[0];
}

function checkinRequestView(r, sessionName) {
  var lateMinutes = checkinLateMinutes(sessionName, r.RequestedAt);
  return {
    requestId: r.RequestID,
    status: r.Status,
    requestedAt: r.RequestedAt,
    decidedAt: r.DecidedAt || '',
    attendanceId: r.AttendanceID || '',
    note: r.Note || '',
    lateMinutes: lateMinutes,
    suggestedStatus: lateMinutes > 0 ? 'Late' : 'Present'
  };
}

/**
 * Lecturer: open (or resume) a check-in session for an assignment/date/session.
 */
function startCheckin(session, payload) {
  payload = payload || {};
  var assignment = getAssignment(payload.assignmentId);
  assertAssignmentAccess(session, assignment);

  var date = toDateStr(payload.date) || todayStr();
  var sessionName = clean(payload.session) || 'Regular';
  var ttl = normaliseCheckinTtl(payload.ttlMinutes);
  assertCheckinWindowOpen(date, sessionName);

  return withLock(function () {
    var rows = readTable('CheckinSessions');
    var existing = null;
    var stale = [];
    rows.forEach(function (r) {
      if (r.Status !== 'Open') return;
      if (String(r.AssignmentID) !== String(assignment.AssignmentID)) return;
      if (toDateStr(r.AttendanceDate) !== date) return;
      if ((clean(r.Session) || 'Regular') !== sessionName) return;
      if (checkinExpired(r.ExpiresAt)) stale.push(r);
      else if (!existing) existing = r;
    });

    var now = nowIso();
    stale.forEach(function (r) {
      updateObjectById('CheckinSessions', 'CheckinSessionID', r.CheckinSessionID, {
        Status: 'Expired', ClosedAt: now
      });
    });

    if (existing && !payload.force) {
      if (ttl !== checkinTtlOf(existing)) {
        var refreshed = checkinExpiresAt(date, sessionName, ttl).toISOString();
        updateObjectById('CheckinSessions', 'CheckinSessionID', existing.CheckinSessionID, {
          ExpiresAt: refreshed
        });
        existing.ExpiresAt = refreshed;
      }
      var resumed = checkinSessionView(existing, true);
      resumed.resumed = true;
      return resumed;
    }
    if (existing && payload.force) {
      updateObjectById('CheckinSessions', 'CheckinSessionID', existing.CheckinSessionID, {
        Status: 'Closed', ClosedAt: now
      });
    }

    var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    var code = uniqueCheckinCode(rows);
    var expiresAt = checkinExpiresAt(date, sessionName, ttl).toISOString();
    var row = {
      CheckinSessionID: newId('CHK'),
      AssignmentID: assignment.AssignmentID,
      MajorID: assignment.MajorID,
      YearID: assignment.YearID,
      SemesterID: assignment.SemesterID,
      ClassID: assignment.ClassID,
      SubjectID: assignment.SubjectID,
      LecturerID: assignment.LecturerID,
      AttendanceDate: date,
      Session: sessionName,
      Token: token,
      Code: code,
      Status: 'Open',
      ExpiresAt: expiresAt,
      CreatedBy: session.userId,
      CreatedAt: nowIso(),
      ClosedAt: ''
    };
    appendObject('CheckinSessions', row);

    var out = checkinSessionView(row, true);
    out.resumed = false;
    return out;
  });
}

/**
 * Student: inspect a session before confirming (also used after submitting).
 */
function getCheckinSession(session, payload) {
  requireRole(session, ['Student']);
  var row = resolveCheckinSession(payload);
  if (row.Status !== 'Open') {
    throwErr('CHECKIN_CLOSED', 'This check-in session is closed or has expired.');
  }
  assertCheckinWindowOpen(row.AttendanceDate, row.Session);

  var assignment = getAssignment(row.AssignmentID);
  var student = findCheckinStudent(session);
  assertStudentInAssignment(student, assignment);

  var request = latestCheckinRequest(row.CheckinSessionID, student.StudentID);
  var recorded = findAttendanceForCheckin(assignment, student.StudentID, row.AttendanceDate, row.Session);

  return {
    checkinSession: checkinSessionView(row, false),
    student: {
      studentId: student.StudentID,
      studentCode: student.StudentCode,
      fullName: student.FullName
    },
    request: request ? checkinRequestView(request, row.Session) : null,
    alreadyRecorded: !!recorded
  };
}

/**
 * Student: submit a Pending check-in request (idempotent).
 */
function submitCheckin(session, payload) {
  requireRole(session, ['Student']);
  var row = resolveCheckinSession(payload);
  if (row.Status !== 'Open') {
    throwErr('CHECKIN_CLOSED', 'This check-in session is closed or has expired.');
  }
  assertCheckinWindowOpen(row.AttendanceDate, row.Session);

  var assignment = getAssignment(row.AssignmentID);
  var student = findCheckinStudent(session);
  assertStudentInAssignment(student, assignment);

  return withLock(function () {
    var latest = latestCheckinRequest(row.CheckinSessionID, student.StudentID);
    if (latest && latest.Status === 'Approved') {
      var approvedLate = checkinLateMinutes(row.Session, latest.RequestedAt);
      return {
        status: 'Approved',
        requestId: latest.RequestID,
        attendanceId: latest.AttendanceID || '',
        lateMinutes: approvedLate,
        suggestedStatus: approvedLate > 0 ? 'Late' : 'Present'
      };
    }
    if (latest && latest.Status === 'Pending') {
      var pendingLate = checkinLateMinutes(row.Session, latest.RequestedAt);
      return {
        status: 'Pending',
        requestId: latest.RequestID,
        requestedAt: latest.RequestedAt,
        lateMinutes: pendingLate,
        suggestedStatus: pendingLate > 0 ? 'Late' : 'Present'
      };
    }
    if (latest && latest.Status === 'Rejected') {
      throwErr('CHECKIN_REJECTED', 'Your check-in was rejected by the lecturer.');
    }

    var now = nowIso();
    var lateMinutes = checkinLateMinutes(row.Session, now);
    var recorded = findAttendanceForCheckin(assignment, student.StudentID, row.AttendanceDate, row.Session);
    if (recorded) {
      var linked = {
        RequestID: newId('REQ'),
        CheckinSessionID: row.CheckinSessionID,
        AssignmentID: assignment.AssignmentID,
        StudentID: student.StudentID,
        Status: 'Approved',
        RequestedAt: now,
        DecidedBy: '',
        DecidedAt: now,
        AttendanceID: recorded.AttendanceID,
        Note: 'Already recorded'
      };
      appendObject('CheckinRequests', linked);
      return {
        status: 'AlreadyRecorded',
        requestId: linked.RequestID,
        attendanceId: recorded.AttendanceID,
        lateMinutes: lateMinutes,
        suggestedStatus: lateMinutes > 0 ? 'Late' : 'Present'
      };
    }

    var req = {
      RequestID: newId('REQ'),
      CheckinSessionID: row.CheckinSessionID,
      AssignmentID: assignment.AssignmentID,
      StudentID: student.StudentID,
      Status: 'Pending',
      RequestedAt: now,
      DecidedBy: '',
      DecidedAt: '',
      AttendanceID: '',
      Note: clean(payload.note)
    };
    appendObject('CheckinRequests', req);
    return {
      status: 'Pending',
      requestId: req.RequestID,
      requestedAt: req.RequestedAt,
      lateMinutes: lateMinutes,
      suggestedStatus: lateMinutes > 0 ? 'Late' : 'Present'
    };
  });
}

/**
 * Lecturer/Admin: poll the session for pending and decided requests.
 */
function getCheckinRequests(session, payload) {
  payload = payload || {};
  var row = findById('CheckinSessions', 'CheckinSessionID', payload.checkinSessionId);
  if (!row) throwErr('NOT_FOUND', 'Check-in session not found.');
  var assignment = getAssignment(row.AssignmentID);
  assertAssignmentAccess(session, assignment);
  row = lazyExpireCheckin(row);

  var students = readTable('Students');
  var studentMap = {};
  students.forEach(function (s) { studentMap[String(s.StudentID)] = s; });

  var summary = { pending: 0, approved: 0, rejected: 0, expired: 0 };
  var requests = readTable('CheckinRequests').filter(function (r) {
    return String(r.CheckinSessionID) === String(row.CheckinSessionID);
  }).map(function (r) {
    var st = studentMap[String(r.StudentID)] || {};
    var key = String(r.Status || '').toLowerCase();
    if (summary[key] !== undefined) summary[key]++;
    var lateMinutes = checkinLateMinutes(row.Session, r.RequestedAt);
    return {
      requestId: r.RequestID,
      status: r.Status,
      requestedAt: r.RequestedAt,
      decidedAt: r.DecidedAt || '',
      attendanceId: r.AttendanceID || '',
      note: r.Note || '',
      lateMinutes: lateMinutes,
      suggestedStatus: lateMinutes > 0 ? 'Late' : 'Present',
      studentId: r.StudentID,
      studentCode: st.StudentCode || '',
      studentName: st.FullName || ''
    };
  });

  requests.sort(function (a, b) {
    var ap = a.status === 'Pending' ? 0 : 1;
    var bp = b.status === 'Pending' ? 0 : 1;
    if (ap !== bp) return ap - bp;
    return String(a.requestedAt).localeCompare(String(b.requestedAt));
  });

  return {
    checkinSession: checkinSessionView(row, true),
    requests: requests,
    summary: summary
  };
}

/**
 * Lecturer/Admin: approve (Present/Late) or reject a pending request.
 */
function decideCheckin(session, payload) {
  payload = payload || {};
  var request = findById('CheckinRequests', 'RequestID', payload.requestId);
  if (!request) throwErr('NOT_FOUND', 'Check-in request not found.');

  var checkin = findById('CheckinSessions', 'CheckinSessionID', request.CheckinSessionID);
  if (!checkin) throwErr('NOT_FOUND', 'Check-in session not found.');
  var assignment = getAssignment(checkin.AssignmentID);
  assertAssignmentAccess(session, assignment);

  var decision = clean(payload.decision).toLowerCase();
  if (decision !== 'approve' && decision !== 'reject') {
    throwErr('VALIDATION', 'Decision must be approve or reject.');
  }

  var requestedStatus = clean(payload.status);
  if (decision === 'approve' && requestedStatus && requestedStatus !== 'Present' && requestedStatus !== 'Late') {
    throwErr('VALIDATION', 'Approved status must be Present or Late.');
  }
  var sessionName = clean(checkin.Session) || 'Regular';

  return withLock(function () {
    var fresh = findById('CheckinRequests', 'RequestID', request.RequestID);
    if (!fresh || fresh.Status !== 'Pending') {
      return {
        updated: false,
        requestId: request.RequestID,
        status: fresh ? fresh.Status : '',
        message: 'This request has already been decided.'
      };
    }

    var now = nowIso();
    var lateMinutes = checkinLateMinutes(sessionName, fresh.RequestedAt);
    var suggestedStatus = lateMinutes > 0 ? 'Late' : 'Present';
    if (decision === 'reject') {
      updateObjectById('CheckinRequests', 'RequestID', fresh.RequestID, {
        Status: 'Rejected',
        DecidedBy: session.userId,
        DecidedAt: now,
        Note: clean(payload.reason) || clean(fresh.Note)
      });
      return {
        updated: true,
        requestId: fresh.RequestID,
        status: 'Rejected',
        lateMinutes: lateMinutes,
        suggestedStatus: suggestedStatus
      };
    }

    var approvedStatus = requestedStatus || suggestedStatus;
    var date = toDateStr(checkin.AttendanceDate);
    var existing = findAttendanceForCheckin(assignment, fresh.StudentID, date, sessionName);
    if (existing) {
      updateObjectById('CheckinRequests', 'RequestID', fresh.RequestID, {
        Status: 'Approved',
        DecidedBy: session.userId,
        DecidedAt: now,
        AttendanceID: existing.AttendanceID,
        Note: clean(fresh.Note) || 'Already recorded'
      });
      return {
        updated: true,
        requestId: fresh.RequestID,
        status: 'Approved',
        attendanceId: existing.AttendanceID,
        created: 0,
        updatedRows: 0,
        unchanged: 1,
        lateMinutes: lateMinutes,
        suggestedStatus: suggestedStatus
      };
    }

    var qrNote = approvedStatus === 'Late' && lateMinutes > 0
      ? 'QR check-in - ' + lateMinutes + ' min late'
      : 'QR check-in';
    if (clean(fresh.Note)) qrNote += ' - ' + clean(fresh.Note);

    var result = applyAttendanceRecords(session, assignment, date, sessionName, [{
      studentId: fresh.StudentID,
      status: approvedStatus,
      notes: qrNote
    }]);
    var attendanceId = result.ids[String(fresh.StudentID)] || '';

    updateObjectById('CheckinRequests', 'RequestID', fresh.RequestID, {
      Status: 'Approved',
      DecidedBy: session.userId,
      DecidedAt: now,
      AttendanceID: attendanceId,
      Note: clean(fresh.Note)
    });

    return {
      updated: true,
      requestId: fresh.RequestID,
      status: 'Approved',
      attendanceId: attendanceId,
      created: result.counts.created,
      updatedRows: result.counts.updated,
      unchanged: result.counts.unchanged,
      lateMinutes: lateMinutes,
      suggestedStatus: suggestedStatus
    };
  });
}

/**
 * Lecturer/Admin: change the scan window of an open session.
 */
function updateCheckinDuration(session, payload) {
  payload = payload || {};
  var row = findById('CheckinSessions', 'CheckinSessionID', payload.checkinSessionId);
  if (!row) throwErr('NOT_FOUND', 'Check-in session not found.');
  var assignment = getAssignment(row.AssignmentID);
  assertAssignmentAccess(session, assignment);
  var ttl = normaliseCheckinTtl(payload.ttlMinutes);

  return withLock(function () {
    var fresh = findById('CheckinSessions', 'CheckinSessionID', row.CheckinSessionID);
    if (!fresh) throwErr('NOT_FOUND', 'Check-in session not found.');
    fresh = lazyExpireCheckin(fresh);
    if (fresh.Status !== 'Open') {
      throwErr('CHECKIN_CLOSED', 'This check-in session is closed or has expired.');
    }
    assertCheckinWindowOpen(fresh.AttendanceDate, fresh.Session);
    var expiresAt = checkinExpiresAt(fresh.AttendanceDate, fresh.Session, ttl).toISOString();
    updateObjectById('CheckinSessions', 'CheckinSessionID', fresh.CheckinSessionID, {
      ExpiresAt: expiresAt
    });
    fresh.ExpiresAt = expiresAt;
    return checkinSessionView(fresh, true);
  });
}

/**
 * Lecturer/Admin: close a session and expire anything still pending.
 */
function closeCheckin(session, payload) {
  payload = payload || {};
  var row = findById('CheckinSessions', 'CheckinSessionID', payload.checkinSessionId);
  if (!row) throwErr('NOT_FOUND', 'Check-in session not found.');
  var assignment = getAssignment(row.AssignmentID);
  assertAssignmentAccess(session, assignment);

  return withLock(function () {
    var fresh = findById('CheckinSessions', 'CheckinSessionID', row.CheckinSessionID);
    var now = nowIso();
    if (fresh.Status !== 'Closed') {
      updateObjectById('CheckinSessions', 'CheckinSessionID', fresh.CheckinSessionID, {
        Status: 'Closed', ClosedAt: now
      });
    }

    var expired = 0;
    readTable('CheckinRequests').forEach(function (r) {
      if (String(r.CheckinSessionID) !== String(fresh.CheckinSessionID)) return;
      if (r.Status !== 'Pending') return;
      updateObjectById('CheckinRequests', 'RequestID', r.RequestID, {
        Status: 'Expired',
        DecidedBy: session.userId,
        DecidedAt: now,
        Note: clean(r.Note) || 'Session closed'
      });
      expired++;
    });

    return { closed: true, checkinSessionId: fresh.CheckinSessionID, expiredRequests: expired };
  });
}

// ==========================================================================
// FILE: Reports.gs
// ==========================================================================
/**
 * Reports.gs
 * Aggregated attendance statistics and the student self-service view.
 *
 * Percentage definition:
 *   attendance % = (Present + Late) / (Present + Absent + Late + Excused) * 100
 * Excused sessions are counted in the denominator but not as attended.
 */

function aggregate(records) {
  var out = { total: 0, present: 0, absent: 0, late: 0, excused: 0, rate: 0 };
  records.forEach(function (r) {
    out.total++;
    if (r.Status === 'Present') out.present++;
    else if (r.Status === 'Absent') out.absent++;
    else if (r.Status === 'Late') out.late++;
    else if (r.Status === 'Excused') out.excused++;
  });
  out.attended = out.present + out.late;
  out.rate = out.total ? Math.round((out.attended / out.total) * 1000) / 10 : 0;
  return out;
}

function scopedAttendance(session) {
  var records = readTable('Attendance');
  if (session.role === 'Lecturer') {
    var ids = {};
    lecturerAssignmentIds(session).forEach(function (id) { ids[String(id)] = true; });
    records = records.filter(function (r) { return ids[String(r.AssignmentID)]; });
  } else if (session.role === 'Student') {
    records = records.filter(function (r) { return String(r.StudentID) === String(session.linkedId); });
  }
  return records;
}

/**
 * Attendance percentage grouped by subject (optionally filtered by class).
 */
function getAttendanceReport(session, payload) {
  payload = payload || {};
  var records = scopedAttendance(session);
  if (payload.classId) records = records.filter(function (r) { return String(r.ClassID) === String(payload.classId); });
  if (payload.subjectId) records = records.filter(function (r) { return String(r.SubjectID) === String(payload.subjectId); });
  if (payload.from) records = records.filter(function (r) { return toDateStr(r.AttendanceDate) >= toDateStr(payload.from); });
  if (payload.to) records = records.filter(function (r) { return toDateStr(r.AttendanceDate) <= toDateStr(payload.to); });

  var subjects = readTable('Subjects');
  var classes = readTable('Classes');
  var majors = readTable('Majors');
  var years = readTable('AcademicYears');

  var groups = {};
  records.forEach(function (r) {
    var key = String(r.SubjectID) + '|' + String(r.ClassID);
    if (!groups[key]) groups[key] = [];
    groups[key].push(r);
  });

  var rows = Object.keys(groups).map(function (key) {
    var recs = groups[key];
    var sub = byId(subjects, 'SubjectID', recs[0].SubjectID) || {};
    var cls = byId(classes, 'ClassID', recs[0].ClassID) || {};
    var maj = byId(majors, 'MajorID', recs[0].MajorID) || {};
    var yr = byId(years, 'YearID', recs[0].YearID) || {};
    var agg = aggregate(recs);
    return {
      subjectId: recs[0].SubjectID, subjectName: sub.SubjectName || '', subjectCode: sub.SubjectCode || '',
      classId: recs[0].ClassID, className: cls.ClassName || '',
      majorId: recs[0].MajorID, majorName: maj.MajorName || '',
      yearId: recs[0].YearID, yearLabel: yr.YearLabel || '',
      total: agg.total, present: agg.present, absent: agg.absent, late: agg.late,
      excused: agg.excused, attended: agg.attended, rate: agg.rate
    };
  });
  rows.sort(function (a, b) { return a.subjectName.localeCompare(b.subjectName); });
  return { rows: rows, overall: aggregate(records) };
}

/**
 * Student view: their own summary and per-subject breakdown.
 * Students may only request their own data; staff may request any student.
 */
function getStudentAttendance(session, payload) {
  payload = payload || {};
  var studentId = session.linkedId;
  if (session.role !== 'Student') {
    studentId = clean(payload.studentId) || session.linkedId;
    if (!studentId) throwErr('VALIDATION', 'studentId is required.');
  }
  var student = findById('Students', 'StudentID', studentId);
  if (!student) throwErr('NOT_FOUND', 'Student not found.');

  var records = readTable('Attendance').filter(function (r) { return String(r.StudentID) === String(studentId); });
  var subjects = readTable('Subjects');
  var classes = readTable('Classes');
  var cls = byId(classes, 'ClassID', student.ClassID) || {};

  var groups = {};
  records.forEach(function (r) {
    if (!groups[String(r.SubjectID)]) groups[String(r.SubjectID)] = [];
    groups[String(r.SubjectID)].push(r);
  });

  var subjectRows = Object.keys(groups).map(function (sid) {
    var sub = byId(subjects, 'SubjectID', sid) || {};
    var agg = aggregate(groups[sid]);
    return {
      subjectId: sid, subjectName: sub.SubjectName || '', subjectCode: sub.SubjectCode || '',
      total: agg.total, present: agg.present, absent: agg.absent, late: agg.late, excused: agg.excused, rate: agg.rate
    };
  }).sort(function (a, b) { return a.subjectName.localeCompare(b.subjectName); });

  var checkinMap = approvedCheckinTimes();
  var history = records.map(function (r) {
    var sub = byId(subjects, 'SubjectID', r.SubjectID) || {};
    var approvedAt = checkinMap[String(r.AttendanceID)] || '';
    var lateMinutes = 0;
    if (r.Status === 'Late') {
      lateMinutes = (approvedAt ? checkinLateMinutes(r.Session || 'Regular', approvedAt) : 0) ||
        lateMinutesFromNote(r.Notes);
    }
    return {
      attendanceId: r.AttendanceID, attendanceDate: toDateStr(r.AttendanceDate),
      session: r.Session || 'Regular', status: r.Status, notes: r.Notes,
      checkInAt: (r.Status === 'Present' || r.Status === 'Late') ? (approvedAt || r.CreatedAt || '') : '',
      lateMinutes: lateMinutes,
      subjectId: r.SubjectID, subjectName: sub.SubjectName || '', subjectCode: sub.SubjectCode || ''
    };
  }).sort(function (a, b) { return b.attendanceDate.localeCompare(a.attendanceDate); });

  return {
    student: {
      studentId: student.StudentID, studentCode: student.StudentCode, fullName: student.FullName,
      className: cls.ClassName || '', email: student.Email || ''
    },
    overall: aggregate(records),
    subjects: subjectRows,
    history: history
  };
}

// ==========================================================================
// FILE: Dashboard.gs
// ==========================================================================
/**
 * Dashboard.gs
 * Aggregated overview for the dashboard, scoped by role.
 */

function getDashboard(session, payload) {
  payload = payload || {};
  var today = todayStr();

  var majors = activeOnly(readTable('Majors'));
  var subjects = activeOnly(readTable('Subjects'));
  var lecturers = activeOnly(readTable('Lecturers'));
  var students = activeOnly(readTable('Students'));
  var classes = activeOnly(readTable('Classes'));
  var assignments = activeOnly(readTable('SubjectAssignments'));

  // Scope for non-admins.
  if (session.role === 'Lecturer') {
    assignments = assignments.filter(function (a) { return String(a.LecturerID) === String(session.linkedId); });
    var assignIds = {};
    var classIds = {};
    assignments.forEach(function (a) { assignIds[String(a.AssignmentID)] = true; classIds[String(a.ClassID)] = true; });
    students = students.filter(function (s) { return classIds[String(s.ClassID)]; });
    classes = classes.filter(function (c) { return classIds[String(c.ClassID)]; });
    subjects = subjects.filter(function (s) {
      return assignments.some(function (a) { return String(a.SubjectID) === String(s.SubjectID); });
    });
    lecturers = lecturers.filter(function (l) { return String(l.LecturerID) === String(session.linkedId); });
  }

  var records = readTable('Attendance');
  if (session.role === 'Lecturer') {
    var ids = {};
    assignments.forEach(function (a) { ids[String(a.AssignmentID)] = true; });
    records = records.filter(function (r) { return ids[String(r.AssignmentID)]; });
  } else if (session.role === 'Student') {
    records = records.filter(function (r) { return String(r.StudentID) === String(session.linkedId); });
  }

  var todayRecords = records.filter(function (r) { return toDateStr(r.AttendanceDate) === today; });

  // Attendance percentage by subject.
  var subjectRows = getAttendanceReport(session, {}).rows;

  // Recent records (most recent 10), enriched.
  var recent = getAttendanceHistory(session, { limit: 10 }).records;

  return {
    role: session.role,
    fullName: session.fullName,
    counts: {
      majors: majors.length,
      subjects: subjects.length,
      lecturers: lecturers.length,
      students: students.length,
      classes: classes.length,
      assignments: assignments.length
    },
    today: {
      date: today,
      summary: aggregate(todayRecords),
      sessionsMarked: (function () {
        var keys = {};
        todayRecords.forEach(function (r) {
          keys[String(r.AssignmentID) + '|' + toDateStr(r.AttendanceDate) + '|' + (r.Session || 'Regular')] = true;
        });
        return Object.keys(keys).length;
      })()
    },
    attendanceBySubject: subjectRows,
    recentRecords: recent
  };
}

// ==========================================================================
// FILE: Admin.gs
// ==========================================================================
/**
 * Admin.gs
 * Generic, metadata-driven CRUD for reference data and user management.
 * All routes here are Admin-only (enforced by the router).
 */

function resolveEntity(payload) {
  var key = clean(payload && payload.entity);
  var ent = ENTITIES[key];
  if (!ent) throwErr('VALIDATION', 'Unknown entity: ' + key);
  return { key: key, ent: ent };
}

function activeValue(v) {
  if (v === undefined || v === null || v === '') return true;
  return toBool(v, true);
}

function toPublicRow(ent, row) {
  var out = {};
  SHEETS[ent.sheet].forEach(function (col) { out[col] = row[col]; });
  out.active = isActive(row);
  if (ent.special === 'user') {
    delete out.PasswordHash;
    delete out.PasswordSalt;
  }
  return out;
}

function adminList(session, payload) {
  var r = resolveEntity(payload);
  var rows = readTable(r.ent.sheet);
  var keyField = r.ent.idField;

  // Optional filters for convenience.
  var filters = (payload && payload.filters) || {};
  Object.keys(filters).forEach(function (k) {
    var v = filters[k];
    if (v === undefined || v === null || v === '') return;
    rows = rows.filter(function (row) { return String(row[k]) === String(v); });
  });

  return rows.map(function (row) { return toPublicRow(r.ent, row); });
}

function adminGet(session, payload) {
  var r = resolveEntity(payload);
  var row = findById(r.ent.sheet, r.ent.idField, payload.id);
  if (!row) throwErr('NOT_FOUND', r.ent.label + ' not found.');
  return toPublicRow(r.ent, row);
}

function adminSave(session, payload) {
  var r = resolveEntity(payload);
  var ent = r.ent;
  var id = clean(payload.id);
  var record = payload.record || {};
  var isCreate = !id;

  var data = {};
  ent.fields.forEach(function (f) {
    if (record[f] !== undefined) data[f] = record[f];
  });
  if (ent.fields.indexOf('Active') !== -1) {
    data.Active = activeValue(record.Active);
  }

  if (isCreate) {
    requireFields(data, ent.required, ent.label);
  }

  if (ent.special === 'user') {
    return saveUser(session, id, isCreate, data, record);
  }

  validateBusinessRules(ent, data, id, isCreate);

  if (isCreate) {
    var newRow = {};
    newRow[ent.idField] = newId(ent.prefix);
    newRow.CreatedAt = nowIso();
    ent.fields.forEach(function (f) {
      newRow[f] = data[f] !== undefined ? data[f] : (f === 'Active' ? true : '');
    });
    appendObject(ent.sheet, newRow);
    return toPublicRow(ent, findById(ent.sheet, ent.idField, newRow[ent.idField]));
  }

  var existing = findById(ent.sheet, ent.idField, id);
  if (!existing) throwErr('NOT_FOUND', ent.label + ' not found.');
  var patch = {};
  Object.keys(data).forEach(function (f) { patch[f] = data[f]; });
  updateObjectById(ent.sheet, ent.idField, id, patch);
  return toPublicRow(ent, findById(ent.sheet, ent.idField, id));
}

function adminDeactivate(session, payload) {
  var r = resolveEntity(payload);
  var ent = r.ent;
  var existing = findById(ent.sheet, ent.idField, payload.id);
  if (!existing) throwErr('NOT_FOUND', ent.label + ' not found.');
  updateObjectById(ent.sheet, ent.idField, payload.id, { Active: false });
  return { deactivated: true };
}

function validateBusinessRules(ent, data, id, isCreate) {
  // Uniqueness checks for common codes.
  function ensureUnique(field, value, label) {
    if (!value) return;
    var rows = readTable(ent.sheet).filter(function (row) {
      return String(row[ent.idField]) !== String(id) &&
        clean(row[field]).toLowerCase() === clean(value).toLowerCase();
    });
    if (rows.length) throwErr('DUPLICATE', label + ' already exists: ' + value);
  }

  if (ent.sheet === 'Majors') ensureUnique('MajorCode', data.MajorCode, 'Major code');
  if (ent.sheet === 'Subjects') ensureUnique('SubjectCode', data.SubjectCode, 'Subject code');
  if (ent.sheet === 'Students') ensureUnique('StudentCode', data.StudentCode, 'Student code');

  // Reference existence checks.
  function mustExist(sheet, idField, value, label) {
    if (!value) return;
    if (!findById(sheet, idField, value)) throwErr('VALIDATION', label + ' does not exist: ' + value);
  }
  if (data.MajorID) mustExist('Majors', 'MajorID', data.MajorID, 'Major');
  if (data.YearID) mustExist('AcademicYears', 'YearID', data.YearID, 'Academic year');
  if (data.SemesterID) mustExist('Semesters', 'SemesterID', data.SemesterID, 'Semester');
  if (data.ClassID) mustExist('Classes', 'ClassID', data.ClassID, 'Class');
  if (data.SubjectID) mustExist('Subjects', 'SubjectID', data.SubjectID, 'Subject');
  if (data.LecturerID) mustExist('Lecturers', 'LecturerID', data.LecturerID, 'Lecturer');
}

function saveUser(session, id, isCreate, data, record) {
  var ent = ENTITIES.users;
  var username = clean(data.Username);
  var role = clean(data.Role);

  if (isCreate) {
    if (!username) throwErr('VALIDATION', 'Username is required.');
    if (!clean(record.password)) throwErr('VALIDATION', 'A password is required for a new user.');
    if (ROLES.indexOf(role) === -1) throwErr('VALIDATION', 'Invalid role.');
    if (clean(record.password).length < CONFIG.MIN_PASSWORD_LENGTH) {
      throwErr('VALIDATION', 'Password must be at least ' + CONFIG.MIN_PASSWORD_LENGTH + ' characters.');
    }
  }

  // Username uniqueness.
  if (username) {
    var clash = readTable('Users').filter(function (u) {
      return String(u.UserID) !== String(id) && clean(u.Username).toLowerCase() === username.toLowerCase();
    });
    if (clash.length) throwErr('DUPLICATE', 'Username already exists: ' + username);
  }

  // Role/link validation.
  if (role) {
    if (ROLES.indexOf(role) === -1) throwErr('VALIDATION', 'Invalid role.');
    var linked = clean(data.LinkedID);
    if (role === 'Lecturer') {
      if (!linked) throwErr('VALIDATION', 'A lecturer account must be linked to a lecturer.');
      if (!findById('Lecturers', 'LecturerID', linked)) throwErr('VALIDATION', 'Linked lecturer not found.');
    } else if (role === 'Student') {
      if (!linked) throwErr('VALIDATION', 'A student account must be linked to a student.');
      if (!findById('Students', 'StudentID', linked)) throwErr('VALIDATION', 'Linked student not found.');
    } else {
      data.LinkedID = '';
    }
  }

  if (isCreate) {
    var hp = hashPassword(record.password);
    var row = {
      UserID: newId('USR'),
      Username: username,
      PasswordHash: hp.hash,
      PasswordSalt: hp.salt,
      Role: role,
      LinkedID: clean(data.LinkedID),
      FullName: clean(data.FullName) || username,
      Email: clean(data.Email),
      Active: activeValue(data.Active),
      CreatedAt: nowIso(),
      LastLogin: ''
    };
    appendObject('Users', row);
    return toPublicRow(ent, findById('Users', 'UserID', row.UserID));
  }

  var existing = findById('Users', 'UserID', id);
  if (!existing) throwErr('NOT_FOUND', 'User not found.');

  var patch = {};
  ['Username', 'Role', 'LinkedID', 'FullName', 'Email', 'Active'].forEach(function (f) {
    if (data[f] !== undefined) patch[f] = data[f];
  });
  if (record.password) {
    if (clean(record.password).length < CONFIG.MIN_PASSWORD_LENGTH) {
      throwErr('VALIDATION', 'Password must be at least ' + CONFIG.MIN_PASSWORD_LENGTH + ' characters.');
    }
    var h = hashPassword(record.password);
    patch.PasswordHash = h.hash;
    patch.PasswordSalt = h.salt;
  }
  updateObjectById('Users', 'UserID', id, patch);

  // Force logout of a user whose credentials changed.
  if (record.password) {
    readTable('Sessions').forEach(function (s) {
      if (String(s.UserID) === String(id)) removeSession(s.SessionID);
    });
  }

  return toPublicRow(ent, findById('Users', 'UserID', id));
}

// ==========================================================================
// FILE: Backup.gs
// ==========================================================================
/**
 * Backup.gs
 * Copy the live database into a separate Google Sheet.
 *
 * The destination is remembered in Script Properties (BACKUP_SPREADSHEET_ID)
 * so admins only have to paste it once. Every backup replaces the same-named
 * tabs in the destination and writes a `_BackupMeta` tab describing the run.
 *
 * Only an Administrator can trigger a backup (enforced by the router).
 */

// Ephemeral auth tokens are deliberately not copied: they would let anyone with
// access to the backup sheet impersonate a logged-in user.
var BACKUP_EXCLUDED_SHEETS = ['Sessions'];
var BACKUP_META_SHEET = '_BackupMeta';

function backupProperty(key) {
  try {
    return PropertiesService.getScriptProperties().getProperty(key) || '';
  } catch (e) {
    return '';
  }
}

function setBackupProperty(key, value) {
  try {
    PropertiesService.getScriptProperties().setProperty(key, String(value));
  } catch (e) {
    // Reading the setting is best-effort; a failed write must not fail the backup.
  }
}

/** Accept a full Google Sheets URL or a bare spreadsheet id. */
function normalizeSpreadsheetId(value) {
  var s = clean(value);
  if (!s) return '';
  var m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  return s;
}

function backupSheets() {
  return Object.keys(SHEETS).filter(function (name) {
    return BACKUP_EXCLUDED_SHEETS.indexOf(name) === -1;
  });
}

function getBackupInfo(session, payload) {
  return {
    configuredId: backupProperty('BACKUP_SPREADSHEET_ID'),
    lastBackupAt: backupProperty('BACKUP_LAST_AT'),
    lastBackupUrl: backupProperty('BACKUP_LAST_URL'),
    lastBackupSheets: Number(backupProperty('BACKUP_LAST_SHEETS')) || 0,
    lastBackupRows: Number(backupProperty('BACKUP_LAST_ROWS')) || 0,
    sheets: backupSheets(),
    counts: countAll()
  };
}

function backupDatabase(session, payload) {
  payload = payload || {};
  var id = normalizeSpreadsheetId(payload.spreadsheetId || backupProperty('BACKUP_SPREADSHEET_ID'));
  if (!id) {
    throwErr('VALIDATION', 'Enter the ID or URL of the destination Google Sheet.');
  }

  var source = getSS();
  if (source && typeof source.getId === 'function' && source.getId() === id) {
    throwErr('VALIDATION', 'Choose a different spreadsheet — the destination is the live database.');
  }

  var target;
  try {
    target = SpreadsheetApp.openById(id);
  } catch (e) {
    throwErr('BACKUP_TARGET', 'Could not open that spreadsheet. Check the ID/URL and make sure the Apps Script owner can edit it.');
  }

  var names = backupSheets();

  return withLock(function () {
    var now = nowIso();
    var sheetCount = 0;
    var rowCount = 0;

    names.forEach(function (name) {
      var live = getSheet(name);
      var values = live ? live.getDataRange().getValues() : [];
      if (!values.length) values = [SHEETS[name]];

      var width = values[0].length || SHEETS[name].length;
      values = values.map(function (row) {
        var copy = row.slice(0, width);
        while (copy.length < width) copy.push('');
        return copy;
      });

      var dest = target.getSheetByName(name);
      if (!dest) dest = target.insertSheet(name);
      dest.clearContents();
      dest.getRange(1, 1, values.length, width).setValues(values);
      dest.setFrozenRows(1);
      try {
        dest.getRange(1, 1, 1, width)
          .setFontWeight('bold')
          .setBackground('#1f3b57')
          .setFontColor('#ffffff');
      } catch (e) {
        // Styling is cosmetic; older mocks may not implement it.
      }

      sheetCount++;
      rowCount += Math.max(0, values.length - 1);
    });

    writeBackupMeta(target, source, session, now, sheetCount, rowCount);

    var url = '';
    try { url = target.getUrl(); } catch (e) { url = ''; }

    setBackupProperty('BACKUP_SPREADSHEET_ID', id);
    setBackupProperty('BACKUP_LAST_AT', now);
    setBackupProperty('BACKUP_LAST_URL', url);
    setBackupProperty('BACKUP_LAST_SHEETS', sheetCount);
    setBackupProperty('BACKUP_LAST_ROWS', rowCount);

    return {
      spreadsheetId: id,
      spreadsheetUrl: url,
      backedUpAt: now,
      sheets: sheetCount,
      rows: rowCount,
      counts: countAll()
    };
  });
}

function writeBackupMeta(target, source, session, now, sheetCount, rowCount) {
  var meta = target.getSheetByName(BACKUP_META_SHEET);
  if (!meta) meta = target.insertSheet(BACKUP_META_SHEET);
  meta.clearContents();

  var sourceId = '';
  try { sourceId = source && typeof source.getId === 'function' ? source.getId() : ''; } catch (e) { sourceId = ''; }

  var username = '';
  try { username = session && session.user ? clean(session.user.Username) : ''; } catch (e) { username = ''; }

  var rows = [
    ['Key', 'Value'],
    ['App', CONFIG.APP_NAME],
    ['Version', CONFIG.VERSION],
    ['SourceSpreadsheetId', sourceId],
    ['BackedUpAt', now],
    ['BackedUpBy', username],
    ['SheetCount', sheetCount],
    ['RowCount', rowCount]
  ];

  meta.getRange(1, 1, rows.length, 2).setValues(rows);
  meta.setFrozenRows(1);
}

// ==========================================================================
// FILE: Setup.gs
// ==========================================================================
/**
 * Setup.gs
 * One-time database bootstrap and demo seed for the Network Engineering major.
 *
 * Run setupDatabase() once from the Apps Script editor. It is idempotent:
 * sheets are created if missing and seed data is only inserted when the
 * Majors sheet is empty.
 */

function setupDatabase() {
  ensureAllSheets();

  var ss = getSS();
  var majors = readTable('Majors');
  if (majors.length > 0) {
    return logSetup({
      status: 'already-initialised',
      message: 'Database already contains data. Nothing was seeded.',
      counts: countAll()
    }, ss);
  }

  var now = nowIso();
  var MAJOR = 'MAJ-NET';

  // ---- Major -------------------------------------------------------------
  appendObject('Majors', {
    MajorID: MAJOR, MajorCode: 'NE', MajorName: 'Network Engineering',
    Description: 'Network Engineering major', Active: true, CreatedAt: now
  });

  // ---- Academic year & semesters ----------------------------------------
  var YEAR = 'AY-2025-2026';
  appendObject('AcademicYears', {
    YearID: YEAR, MajorID: MAJOR, YearLabel: '2025-2026',
    StartDate: '2025-09-01', EndDate: '2026-08-31', Active: true, CreatedAt: now
  });
  var SEM1 = 'SEM-2025-2026-1';
  var SEM2 = 'SEM-2025-2026-2';
  appendObjects('Semesters', [
    { SemesterID: SEM1, YearID: YEAR, MajorID: MAJOR, SemesterName: 'Semester 1', StartDate: '2025-09-01', EndDate: '2026-01-31', Active: true, CreatedAt: now },
    { SemesterID: SEM2, YearID: YEAR, MajorID: MAJOR, SemesterName: 'Semester 2', StartDate: '2026-02-01', EndDate: '2026-08-31', Active: true, CreatedAt: now }
  ]);

  // ---- Class -------------------------------------------------------------
  var CLASS = 'CLS-NET-Y2A';
  appendObject('Classes', {
    ClassID: CLASS, MajorID: MAJOR, YearID: YEAR,
    ClassName: 'NE Year 2 - Group A', Description: 'Network Engineering, Year 2, Group A',
    Active: true, CreatedAt: now
  });

  // ---- Lecturers ---------------------------------------------------------
  var lecturers = [
    { id: 'LEC-KANN', name: 'KANN SAMBATH', gender: 'Male', email: 'kann.sambath@university.edu' },
    { id: 'LEC-THAI', name: 'THAI MENGHAK', gender: 'Male', email: 'thai.menghak@university.edu' },
    { id: 'LEC-LIDA', name: 'CHEA LIDA', gender: 'Female', email: 'chea.lida@university.edu' },
    { id: 'LEC-SOKHEANG', name: 'CHAN SOKHEANG', gender: 'Male', email: 'chan.sokheang@university.edu' },
    { id: 'LEC-MAO', name: 'MAO DA', gender: 'Male', email: 'mao.da@university.edu' }
  ];
  appendObjects('Lecturers', lecturers.map(function (l) {
    return {
      LecturerID: l.id, FullName: l.name, Gender: l.gender, Email: l.email,
      Phone: '', Title: 'Lecturer', Active: true, CreatedAt: now
    };
  }));

  // ---- Subjects ----------------------------------------------------------
  var subjects = [
    { id: 'SUB-NE301', code: 'NE301', name: 'Routing Protocols and Switching 1', credits: 3, lecturer: 'LEC-KANN' },
    { id: 'SUB-NE302', code: 'NE302', name: 'Fiber Optic Technology', credits: 3, lecturer: 'LEC-THAI' },
    { id: 'SUB-NE303', code: 'NE303', name: 'Data Analytics', credits: 3, lecturer: 'LEC-LIDA' },
    { id: 'SUB-NE304', code: 'NE304', name: 'Cloud Computing', credits: 3, lecturer: 'LEC-SOKHEANG' },
    { id: 'SUB-NE305', code: 'NE305', name: 'OS Essentials', credits: 3, lecturer: 'LEC-MAO' }
  ];
  appendObjects('Subjects', subjects.map(function (s) {
    return {
      SubjectID: s.id, SubjectCode: s.code, SubjectName: s.name,
      Credits: s.credits, MajorID: MAJOR, Active: true, CreatedAt: now
    };
  }));

  // ---- Subject assignments (subject + class + lecturer + semester) ------
  appendObjects('SubjectAssignments', subjects.map(function (s, i) {
    return {
      AssignmentID: 'ASG-NE-' + (i + 1),
      MajorID: MAJOR, YearID: YEAR, SemesterID: SEM1, ClassID: CLASS,
      SubjectID: s.id, LecturerID: s.lecturer, Active: true, CreatedAt: now
    };
  }));

  // ---- Students ----------------------------------------------------------
  var studentNames = [
    ['NE24-001', 'Sok Dara', 'Male'],
    ['NE24-002', 'Chan Sreyneang', 'Female'],
    ['NE24-003', 'Ly Vichea', 'Male'],
    ['NE24-004', 'Kim Sopheak', 'Female'],
    ['NE24-005', 'Meas Rithy', 'Male'],
    ['NE24-006', 'Nou Bopha', 'Female'],
    ['NE24-007', 'Pich Vannak', 'Male'],
    ['NE24-008', 'Sun Sreyleak', 'Female']
  ];
  var studentRows = studentNames.map(function (s, i) {
    return {
      StudentID: 'STU-NE-' + (i + 1), StudentCode: s[0], FullName: s[1], Gender: s[2],
      Email: 'student' + (i + 1) + '@university.edu', Phone: '',
      ClassID: CLASS, MajorID: MAJOR, Active: true, CreatedAt: now
    };
  });
  appendObjects('Students', studentRows);

  // ---- Users -------------------------------------------------------------
  seedUser('admin', 'Admin@123', 'Admin', '', 'System Administrator', 'admin@university.edu');
  lecturers.forEach(function (l) {
    var uname = l.email.split('@')[0];
    seedUser(uname, 'Lecturer@123', 'Lecturer', l.id, l.name, l.email);
  });
  seedUser('student1', 'Student@123', 'Student', studentRows[0].StudentID, studentRows[0].FullName, studentRows[0].Email);
  seedUser('student2', 'Student@123', 'Student', studentRows[1].StudentID, studentRows[1].FullName, studentRows[1].Email);

  return logSetup({
    status: 'ok',
    message: 'Database initialised with Network Engineering demo data.',
    counts: countAll(),
    demoLogins: {
      admin: 'admin / Admin@123',
      lecturer: 'kann.sambath / Lecturer@123',
      student: 'student1 / Student@123'
    }
  }, ss);
}

function logSetup(result, ss) {
  try {
    var name = (ss && typeof ss.getName === 'function') ? ss.getName() : '(local mock)';
    var id = (ss && typeof ss.getId === 'function') ? ss.getId() : '';
    console.log('SPREADSHEET: ' + name + '  id=' + id);
    if (ss && typeof ss.getUrl === 'function') console.log('SPREADSHEET URL: ' + ss.getUrl());
    console.log('SETUP RESULT: ' + JSON.stringify(result));
  } catch (e) {
    console.log('SETUP RESULT (log failed): ' + e);
  }
  return result;
}

function seedUser(username, password, role, linkedId, fullName, email) {
  var hp = hashPassword(password);
  appendObject('Users', {
    UserID: newId('USR'),
    Username: username,
    PasswordHash: hp.hash,
    PasswordSalt: hp.salt,
    Role: role,
    LinkedID: linkedId || '',
    FullName: fullName || username,
    Email: email || '',
    Active: true,
    CreatedAt: nowIso(),
    LastLogin: ''
  });
}

function countAll() {
  var out = {};
  Object.keys(SHEETS).forEach(function (name) {
    out[name] = readTable(name).length;
  });
  return out;
}

// ==========================================================================
// FILE: Code.gs
// ==========================================================================
/**
 * Code.gs
 * Entry points (doGet / doPost), request routing and role enforcement.
 *
 * Request  : { "action": "...", "token": "...", "payload": { ... } }
 * Response : { "ok": true,  "data": { ... } }
 *            { "ok": false, "error": { "code": "...", "message": "..." } }
 */

function doGet(e) {
  return handleRequest(e);
}

function doPost(e) {
  return handleRequest(e);
}

function handleRequest(e) {
  resetTableCache();
  try {
    var req = parseRequest(e);
    var data = route(req);
    return jsonResponse(ok(data));
  } catch (err) {
    if (!err.isAppError) {
      // Log unexpected errors for debugging; never leak internals to the client.
      try { console.error(err.stack || err); } catch (ignored) {}
    }
    return jsonResponse(fail(err.code || 'INTERNAL', err.isAppError ? err.message : 'Unexpected server error.'));
  }
}

var ROUTES = {
  // Public
  ping: { roles: 'public', handler: function () { return { app: CONFIG.APP_NAME, version: CONFIG.VERSION, time: nowIso() }; } },
  login: { roles: 'public', handler: function (s, p) { return login(p.username, p.password); } },

  // Session
  logout: { roles: [], handler: function (s, p) { logout(s.token); return { loggedOut: true }; } },
  me: { roles: [], handler: function (s) { return publicUser(s.user); } },
  changePassword: { roles: [], handler: function (s, p) { return changePassword(s, p); } },

  // Reference data
  getMajors: { roles: [], handler: function (s, p) { return listMajors(p); } },
  getAcademicYears: { roles: [], handler: function (s, p) { return listAcademicYears(p); } },
  getSemesters: { roles: [], handler: function (s, p) { return listSemesters(p); } },
  getClasses: { roles: [], handler: function (s, p) { return listClasses(p); } },
  getSubjects: { roles: [], handler: function (s, p) { return listSubjects(p); } },
  getLecturers: { roles: [], handler: function (s, p) { return listLecturers(p); } },
  getStudents: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return listStudents(p); } },
  getAssignments: { roles: [], handler: function (s, p) { return listAssignments(s, p); } },

  // Attendance
  getAttendanceSheet: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return getAttendanceSheet(s, p); } },
  saveAttendance: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return saveAttendance(s, p); } },
  updateAttendance: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return updateAttendance(s, p); } },
  getAttendanceHistory: { roles: [], handler: function (s, p) { return getAttendanceHistory(s, p); } },
  getAttendanceReport: { roles: [], handler: function (s, p) { return getAttendanceReport(s, p); } },
  getStudentAttendance: { roles: [], handler: function (s, p) { return getStudentAttendance(s, p); } },
  getAttendanceAudit: { roles: ['Admin'], handler: function (s, p) { return getAttendanceAudit(p); } },

  // Self check-in (QR / short code) + lecturer approval
  startCheckin: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return startCheckin(s, p); } },
  getCheckinSession: { roles: ['Student'], handler: function (s, p) { return getCheckinSession(s, p); } },
  submitCheckin: { roles: ['Student'], handler: function (s, p) { return submitCheckin(s, p); } },
  getCheckinRequests: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return getCheckinRequests(s, p); } },
  decideCheckin: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return decideCheckin(s, p); } },
  updateCheckinDuration: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return updateCheckinDuration(s, p); } },
  closeCheckin: { roles: ['Admin', 'Lecturer'], handler: function (s, p) { return closeCheckin(s, p); } },

  // Dashboard
  getDashboard: { roles: [], handler: function (s, p) { return getDashboard(s, p); } },

  // Admin CRUD
  adminList: { roles: ['Admin'], handler: function (s, p) { return adminList(s, p); } },
  adminGet: { roles: ['Admin'], handler: function (s, p) { return adminGet(s, p); } },
  adminSave: { roles: ['Admin'], handler: function (s, p) { return adminSave(s, p); } },
  adminDeactivate: { roles: ['Admin'], handler: function (s, p) { return adminDeactivate(s, p); } },

  // Backup to a separate Google Sheet
  getBackupInfo: { roles: ['Admin'], handler: function (s, p) { return getBackupInfo(s, p); } },
  backupDatabase: { roles: ['Admin'], handler: function (s, p) { return backupDatabase(s, p); } }
};

function route(req) {
  if (!req.action) throwErr('BAD_REQUEST', 'Missing action.');
  var def = ROUTES[req.action];
  if (!def) throwErr('UNKNOWN_ACTION', 'Unknown action: ' + req.action);

  if (def.roles === 'public') {
    return def.handler(null, req.payload || {});
  }

  var session = requireSession(req.token);
  if (def.roles && def.roles.length && def.roles.indexOf(session.role) === -1) {
    throwErr('FORBIDDEN', 'You do not have permission to perform this action.');
  }
  return def.handler(session, req.payload || {});
}

/**
 * Optional convenience: run once from the editor to verify the backend works
 * without going through the web app.
 */
function selfTest() {
  var out = {
    app: CONFIG.APP_NAME,
    hasSpreadsheet: !!getSS(),
    sheets: Object.keys(SHEETS),
    counts: countAll()
  };
  Logger.log(JSON.stringify(out, null, 2));
  return out;
}
