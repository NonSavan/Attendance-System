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
