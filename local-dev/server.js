/*
 * local-dev/server.js
 * ---------------------------------------------------------------------------
 * DEV-ONLY runner. It serves the static frontend from ../docs and executes the
 * REAL backend code in ../apps-script by providing a Google Apps Script runtime
 * shim (SpreadsheetApp, Utilities, LockService, CacheService, ...).
 *
 * This is only for local development. Production still runs on Google Apps
 * Script + Google Sheets (see DEPLOYMENT.md). The database is persisted to
 * local-dev/data.json between restarts.
 *
 * Run:   node local-dev/server.js          (defaults to http://localhost:8080)
 *        PORT=8080 node local-dev/server.js
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const APP_DIR = path.join(__dirname, '..');
const DOCS_DIR = path.join(APP_DIR, 'docs');
const CODE_DIR = path.join(APP_DIR, 'apps-script');
const DATA_FILE = path.join(__dirname, 'data.json');
const PORT = Number(process.env.PORT || 8080);

/* ------------------------------------------------------------------ *
 * 1. Google Apps Script runtime shim
 * ------------------------------------------------------------------ */
function makeSheet(name, initialRows) {
  const rows = initialRows ? initialRows.map((r) => r.slice()) : [];
  const sheet = {
    name,
    rows,
    getLastRow() { return rows.length; },
    getLastColumn() { return rows.reduce((m, r) => Math.max(m, r.length), 0); },
    getDataRange() {
      const cols = sheet.getLastColumn();
      const values = rows.map((r) => {
        const a = r.slice();
        while (a.length < cols) a.push('');
        return a;
      });
      return { getValues() { return values.map((r) => r.slice()); } };
    },
    appendRow(row) { rows.push(row.slice()); },
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValues() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const line = [];
            for (let c = 0; c < numCols; c++) {
              const rr = rows[row - 1 + r] || [];
              line.push(rr[col - 1 + c] !== undefined ? rr[col - 1 + c] : '');
            }
            out.push(line);
          }
          return out;
        },
        setValues(values) {
          for (let r = 0; r < values.length; r++) {
            const ri = row - 1 + r;
            while (rows.length <= ri) rows.push([]);
            for (let c = 0; c < values[r].length; c++) rows[ri][col - 1 + c] = values[r][c];
          }
          return this;
        },
        setFontWeight() { return this; },
        setBackground() { return this; },
        setFontColor() { return this; }
      };
    },
    setFrozenRows() { return this; },
    deleteRow(r) { rows.splice(r - 1, 1); },
    clearContents() { rows.length = 0; return this; },
    clear() { rows.length = 0; return this; },
    getName() { return name; }
  };
  return sheet;
}

function makeSpreadsheet(name, id) {
  const ss = {
    name: name || 'Untitled',
    id: id || '',
    sheets: [],
    getName() { return ss.name; },
    getId() { return ss.id; },
    getUrl() { return ss.id ? 'https://docs.google.com/spreadsheets/d/' + ss.id + '/edit' : ''; },
    getSheetByName(sheetName) { return ss.sheets.find((s) => s.name === sheetName) || null; },
    getSheets() { return ss.sheets.slice(); },
    insertSheet(sheetName) { const s = makeSheet(sheetName); ss.sheets.push(s); return s; }
  };
  return ss;
}

// The live database. It has no id locally (the real app reads SPREADSHEET_ID).
const spreadsheet = makeSpreadsheet('(local mock)', '');

// Backup destinations keyed by spreadsheet id, persisted alongside the data.
const backupSpreadsheets = new Map();

function getSpreadsheetById(id) {
  if (!backupSpreadsheets.has(id)) backupSpreadsheets.set(id, makeSpreadsheet('Backup ' + id, id));
  return backupSpreadsheets.get(id);
}

const cacheStore = new Map();
const cache = {
  get(k) { return cacheStore.has(k) ? cacheStore.get(k) : null; },
  put(k, v) { cacheStore.set(k, v); },
  remove(k) { cacheStore.delete(k); }
};

// Script Properties, used by the backup feature to remember the destination.
const scriptProperties = new Map();

function asBuffer(x) {
  if (Array.isArray(x)) return Buffer.from(x.map((b) => b & 0xFF));
  return Buffer.from(String(x), 'utf8');
}

const sandbox = {
  console,
  Logger: { log: (...a) => console.log('[Logger]', ...a) },
  SpreadsheetApp: {
    getActiveSpreadsheet: () => spreadsheet,
    openById: (id) => getSpreadsheetById(String(id)),
    create: (name) => {
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 24);
      const ss = makeSpreadsheet(name || 'Untitled', id);
      backupSpreadsheets.set(id, ss);
      return ss;
    }
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => (scriptProperties.has(k) ? scriptProperties.get(k) : ''),
      setProperty: (k, v) => { scriptProperties.set(k, String(v)); },
      deleteProperty: (k) => { scriptProperties.delete(k); }
    })
  },
  Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: {
    getUuid: () => crypto.randomUUID(),
    newBlob: (s) => ({ getBytes: () => Array.from(Buffer.from(String(s), 'utf8')) }),
    computeHmacSha256Signature: (value, key) => {
      const h = crypto.createHmac('sha256', asBuffer(key));
      h.update(asBuffer(value));
      return Array.from(h.digest());
    },
    formatDate: (d, tz, fmt) => {
      const p = (n) => String(n).padStart(2, '0');
      const date = d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
      if (!fmt || fmt === 'yyyy-MM-dd') return date;
      return String(fmt)
        .replace('yyyy', d.getUTCFullYear())
        .replace('MM', p(d.getUTCMonth() + 1))
        .replace('dd', p(d.getUTCDate()))
        .replace('HH', p(d.getUTCHours()))
        .replace('mm', p(d.getUTCMinutes()))
        .replace('ss', p(d.getUTCSeconds()));
    },
    parseDate: (value, tz, fmt) => {
      const s = String(value);
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
      if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
      const d = new Date(s);
      if (isNaN(d.getTime())) throw new Error('Invalid date: ' + s);
      return d;
    }
  },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
  CacheService: { getScriptCache: () => cache },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text) => ({
      text,
      setMimeType() { return this; },
      getContent() { return this.text; }
    })
  }
};

/* Load and evaluate the real backend .gs files in one shared scope. */
const FILES = ['Config', 'Utils', 'Auth', 'Data', 'Attendance', 'Checkin', 'Reports', 'Dashboard', 'Admin', 'Backup', 'Setup', 'Code'];
const source = FILES
  .map((name) => fs.readFileSync(path.join(CODE_DIR, name + '.gs'), 'utf8'))
  .join('\n;\n');
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: 'uams-backend.gs' });

/* ------------------------------------------------------------------ *
 * 2. Persistence
 * ------------------------------------------------------------------ */
function loadState() {
  if (!fs.existsSync(DATA_FILE)) return false;
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    spreadsheet.name = data.name || '(local mock)';
    spreadsheet.id = data.id || '';
    spreadsheet.sheets = (data.sheets || []).map((s) => makeSheet(s.name, s.rows));

    backupSpreadsheets.clear();
    (data.backups || []).forEach((b) => {
      const ss = makeSpreadsheet(b.name, b.id);
      ss.sheets = (b.sheets || []).map((s) => makeSheet(s.name, s.rows));
      if (b.id) backupSpreadsheets.set(String(b.id), ss);
    });

    scriptProperties.clear();
    Object.keys(data.properties || {}).forEach((k) => { scriptProperties.set(k, String(data.properties[k])); });
    return true;
  } catch (e) {
    console.error('Could not load data.json, starting fresh:', e.message);
    return false;
  }
}

function saveState() {
  const data = {
    savedAt: new Date().toISOString(),
    name: spreadsheet.name,
    id: spreadsheet.id,
    sheets: spreadsheet.sheets.map((s) => ({ name: s.name, rows: s.rows })),
    backups: Array.from(backupSpreadsheets.values()).map((ss) => ({
      name: ss.name,
      id: ss.id,
      sheets: ss.sheets.map((s) => ({ name: s.name, rows: s.rows }))
    })),
    properties: Object.fromEntries(scriptProperties)
  };
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

const hadState = loadState();
const seed = sandbox.setupDatabase();
if (seed.status === 'ok') {
  saveState();
  console.log('Seeded demo database.');
} else if (!hadState) {
  saveState();
}

/* ------------------------------------------------------------------ *
 * 3. HTTP: static files + /exec API
 * ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json'
};

function send(res, status, type, body) {
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-cache'
  });
  res.end(body);
}

function handleApi(req, res, body, query) {
  let result;
  try {
    const event = { parameter: query, postData: body ? { contents: body, type: 'text/plain' } : undefined };
    result = sandbox.handleRequest(event);
    saveState();
  } catch (e) {
    send(res, 500, 'application/json', JSON.stringify({ ok: false, error: { code: 'DEV_ERROR', message: String(e && e.message || e) } }));
    return;
  }
  const text = result && typeof result.getContent === 'function' ? result.getContent() : '{"ok":false,"error":{"code":"NO_OUTPUT","message":"no response"}}';
  send(res, 200, 'application/json; charset=utf-8', text);
}

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = decodeURIComponent(parsedUrl.pathname);

  if (req.method === 'OPTIONS') { send(res, 204, 'text/plain', ''); return; }

  if (pathname === '/exec' || pathname === '/api') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
      req.on('end', () => {
        const query = {};
        parsedUrl.searchParams.forEach((v, k) => { query[k] = v; });
        handleApi(req, res, body, query);
      });
      return;
    }
    const query = {};
    parsedUrl.searchParams.forEach((v, k) => { query[k] = v; });
    handleApi(req, res, '', query);
    return;
  }

  // Static frontend
  let rel = pathname === '/' ? '/index.html' : pathname;
  let filePath = path.join(DOCS_DIR, rel);
  if (!path.extname(filePath)) filePath = path.join(DOCS_DIR, 'index.html');
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(DOCS_DIR))) { send(res, 403, 'text/plain', 'Forbidden'); return; }
  if (!fs.existsSync(resolved)) { send(res, 404, 'text/plain', 'Not found'); return; }
  const type = MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  fs.createReadStream(resolved).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('  UAMS local dev server');
  console.log('  Frontend : http://localhost:' + PORT);
  console.log('  API      : http://localhost:' + PORT + '/exec');
  console.log('  Data     : ' + DATA_FILE);
  console.log('  Login    : admin / Admin@123');
  console.log('');
});
