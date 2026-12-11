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
