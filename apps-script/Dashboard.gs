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
