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
