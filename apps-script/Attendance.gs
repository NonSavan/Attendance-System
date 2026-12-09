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

  var summary = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
  var merged = students.map(function (s) {
    var rec = recordMap[String(s.studentId)];
    var status = rec ? rec.Status : '';
    if (status === 'Present') summary.present++;
    else if (status === 'Absent') summary.absent++;
    else if (status === 'Late') summary.late++;
    else if (status === 'Excused') summary.excused++;
    else summary.unmarked++;
    return {
      studentId: s.studentId, studentCode: s.studentCode, fullName: s.fullName, gender: s.gender,
      status: status, notes: rec ? rec.Notes : '', attendanceId: rec ? rec.AttendanceID : ''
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
  var existing = readTable('Attendance');
  var existingMap = {};
  existing.forEach(function (r) {
    existingMap[attendanceKey(r.StudentID, r.SubjectID, r.ClassID, r.AttendanceDate, r.Session)] = r;
  });

  var newRows = [];
  var auditRows = [];
  var now = nowIso();
  var counts = { created: 0, updated: 0, unchanged: 0 };
  var ids = {};

  records.forEach(function (rec) {
    var key = attendanceKey(rec.studentId, assignment.SubjectID, assignment.ClassID, date, sessionName);
    var prev = existingMap[key];
    var notes = clean(rec.notes);
    if (!prev) {
      var row = {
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
      newRows.push(row);
      existingMap[key] = row;
      ids[String(rec.studentId)] = row.AttendanceID;
      counts.created++;
      auditRows.push(auditRow(row.AttendanceID, 'CREATE', '', rec.status, '', notes, session.userId, '', now));
    } else {
      ids[String(rec.studentId)] = prev.AttendanceID;
      if (prev.Status !== rec.status || clean(prev.Notes) !== notes) {
        auditRows.push(auditRow(prev.AttendanceID, 'UPDATE', prev.Status, rec.status, prev.Notes, notes, session.userId, clean(rec.reason), now));
        updateObjectById('Attendance', 'AttendanceID', prev.AttendanceID, {
          Status: rec.status, Notes: notes, UpdatedAt: now, RecordedBy: session.userId
        });
        counts.updated++;
      } else {
        counts.unchanged++;
      }
    }
  });

  if (newRows.length) appendObjects('Attendance', newRows);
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

  records.sort(function (a, b) {
    var da = toDateStr(a.AttendanceDate), db = toDateStr(b.AttendanceDate);
    if (da !== db) return db.localeCompare(da);
    return String(b.CreatedAt).localeCompare(String(a.CreatedAt));
  });

  var students = readTable('Students');
  var subjects = readTable('Subjects');
  var classes = readTable('Classes');
  var lecturers = readTable('Lecturers');

  var enriched = records.map(function (r) {
    var stu = byId(students, 'StudentID', r.StudentID);
    var sub = byId(subjects, 'SubjectID', r.SubjectID);
    var cls = byId(classes, 'ClassID', r.ClassID);
    var lec = byId(lecturers, 'LecturerID', r.LecturerID);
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
      updatedAt: r.UpdatedAt
    };
  });

  var limit = parseInt(payload.limit, 10);
  if (limit > 0) enriched = enriched.slice(0, limit);
  return { records: enriched, total: enriched.length };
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
