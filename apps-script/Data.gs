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
