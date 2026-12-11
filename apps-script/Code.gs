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
