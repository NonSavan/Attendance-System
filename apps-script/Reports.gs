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
