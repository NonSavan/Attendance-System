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
