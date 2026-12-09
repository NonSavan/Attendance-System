/**
 * Setup.gs
 * One-time database bootstrap and demo seed for the Network Engineering major.
 *
 * Run setupDatabase() once from the Apps Script editor. It is idempotent:
 * sheets are created if missing and seed data is only inserted when the
 * Majors sheet is empty.
 */

function setupDatabase() {
  ensureAllSheets();

  var ss = getSS();
  var majors = readTable('Majors');
  if (majors.length > 0) {
    return logSetup({
      status: 'already-initialised',
      message: 'Database already contains data. Nothing was seeded.',
      counts: countAll()
    }, ss);
  }

  var now = nowIso();
  var MAJOR = 'MAJ-NET';

  // ---- Major -------------------------------------------------------------
  appendObject('Majors', {
    MajorID: MAJOR, MajorCode: 'NE', MajorName: 'Network Engineering',
    Description: 'Network Engineering major', Active: true, CreatedAt: now
  });

  // ---- Academic year & semesters ----------------------------------------
  var YEAR = 'AY-2025-2026';
  appendObject('AcademicYears', {
    YearID: YEAR, MajorID: MAJOR, YearLabel: '2025-2026',
    StartDate: '2025-09-01', EndDate: '2026-08-31', Active: true, CreatedAt: now
  });
  var SEM1 = 'SEM-2025-2026-1';
  var SEM2 = 'SEM-2025-2026-2';
  appendObjects('Semesters', [
    { SemesterID: SEM1, YearID: YEAR, MajorID: MAJOR, SemesterName: 'Semester 1', StartDate: '2025-09-01', EndDate: '2026-01-31', Active: true, CreatedAt: now },
    { SemesterID: SEM2, YearID: YEAR, MajorID: MAJOR, SemesterName: 'Semester 2', StartDate: '2026-02-01', EndDate: '2026-08-31', Active: true, CreatedAt: now }
  ]);

  // ---- Class -------------------------------------------------------------
  var CLASS = 'CLS-NET-Y2A';
  appendObject('Classes', {
    ClassID: CLASS, MajorID: MAJOR, YearID: YEAR,
    ClassName: 'NE Year 2 - Group A', Description: 'Network Engineering, Year 2, Group A',
    Active: true, CreatedAt: now
  });

  // ---- Lecturers ---------------------------------------------------------
  var lecturers = [
    { id: 'LEC-KANN', name: 'KANN SAMBATH', gender: 'Male', email: 'kann.sambath@university.edu' },
    { id: 'LEC-THAI', name: 'THAI MENGHAK', gender: 'Male', email: 'thai.menghak@university.edu' },
    { id: 'LEC-LIDA', name: 'CHEA LIDA', gender: 'Female', email: 'chea.lida@university.edu' },
    { id: 'LEC-SOKHEANG', name: 'CHAN SOKHEANG', gender: 'Male', email: 'chan.sokheang@university.edu' },
    { id: 'LEC-MAO', name: 'MAO DA', gender: 'Male', email: 'mao.da@university.edu' }
  ];
  appendObjects('Lecturers', lecturers.map(function (l) {
    return {
      LecturerID: l.id, FullName: l.name, Gender: l.gender, Email: l.email,
      Phone: '', Title: 'Lecturer', Active: true, CreatedAt: now
    };
  }));

  // ---- Subjects ----------------------------------------------------------
  var subjects = [
    { id: 'SUB-NE301', code: 'NE301', name: 'Routing Protocols and Switching 1', credits: 3, lecturer: 'LEC-KANN' },
    { id: 'SUB-NE302', code: 'NE302', name: 'Fiber Optic Technology', credits: 3, lecturer: 'LEC-THAI' },
    { id: 'SUB-NE303', code: 'NE303', name: 'Data Analytics', credits: 3, lecturer: 'LEC-LIDA' },
    { id: 'SUB-NE304', code: 'NE304', name: 'Cloud Computing', credits: 3, lecturer: 'LEC-SOKHEANG' },
    { id: 'SUB-NE305', code: 'NE305', name: 'OS Essentials', credits: 3, lecturer: 'LEC-MAO' }
  ];
  appendObjects('Subjects', subjects.map(function (s) {
    return {
      SubjectID: s.id, SubjectCode: s.code, SubjectName: s.name,
      Credits: s.credits, MajorID: MAJOR, Active: true, CreatedAt: now
    };
  }));

  // ---- Subject assignments (subject + class + lecturer + semester) ------
  appendObjects('SubjectAssignments', subjects.map(function (s, i) {
    return {
      AssignmentID: 'ASG-NE-' + (i + 1),
      MajorID: MAJOR, YearID: YEAR, SemesterID: SEM1, ClassID: CLASS,
      SubjectID: s.id, LecturerID: s.lecturer, Active: true, CreatedAt: now
    };
  }));

  // ---- Students ----------------------------------------------------------
  var studentNames = [
    ['NE24-001', 'Sok Dara', 'Male'],
    ['NE24-002', 'Chan Sreyneang', 'Female'],
    ['NE24-003', 'Ly Vichea', 'Male'],
    ['NE24-004', 'Kim Sopheak', 'Female'],
    ['NE24-005', 'Meas Rithy', 'Male'],
    ['NE24-006', 'Nou Bopha', 'Female'],
    ['NE24-007', 'Pich Vannak', 'Male'],
    ['NE24-008', 'Sun Sreyleak', 'Female']
  ];
  var studentRows = studentNames.map(function (s, i) {
    return {
      StudentID: 'STU-NE-' + (i + 1), StudentCode: s[0], FullName: s[1], Gender: s[2],
      Email: 'student' + (i + 1) + '@university.edu', Phone: '',
      ClassID: CLASS, MajorID: MAJOR, Active: true, CreatedAt: now
    };
  });
  appendObjects('Students', studentRows);

  // ---- Users -------------------------------------------------------------
  seedUser('admin', 'Admin@123', 'Admin', '', 'System Administrator', 'admin@university.edu');
  lecturers.forEach(function (l) {
    var uname = l.email.split('@')[0];
    seedUser(uname, 'Lecturer@123', 'Lecturer', l.id, l.name, l.email);
  });
  seedUser('student1', 'Student@123', 'Student', studentRows[0].StudentID, studentRows[0].FullName, studentRows[0].Email);
  seedUser('student2', 'Student@123', 'Student', studentRows[1].StudentID, studentRows[1].FullName, studentRows[1].Email);

  return logSetup({
    status: 'ok',
    message: 'Database initialised with Network Engineering demo data.',
    counts: countAll(),
    demoLogins: {
      admin: 'admin / Admin@123',
      lecturer: 'kann.sambath / Lecturer@123',
      student: 'student1 / Student@123'
    }
  }, ss);
}

function logSetup(result, ss) {
  try {
    var name = (ss && typeof ss.getName === 'function') ? ss.getName() : '(local mock)';
    var id = (ss && typeof ss.getId === 'function') ? ss.getId() : '';
    console.log('SPREADSHEET: ' + name + '  id=' + id);
    if (ss && typeof ss.getUrl === 'function') console.log('SPREADSHEET URL: ' + ss.getUrl());
    console.log('SETUP RESULT: ' + JSON.stringify(result));
  } catch (e) {
    console.log('SETUP RESULT (log failed): ' + e);
  }
  return result;
}

function seedUser(username, password, role, linkedId, fullName, email) {
  var hp = hashPassword(password);
  appendObject('Users', {
    UserID: newId('USR'),
    Username: username,
    PasswordHash: hp.hash,
    PasswordSalt: hp.salt,
    Role: role,
    LinkedID: linkedId || '',
    FullName: fullName || username,
    Email: email || '',
    Active: true,
    CreatedAt: nowIso(),
    LastLogin: ''
  });
}

function countAll() {
  var out = {};
  Object.keys(SHEETS).forEach(function (name) {
    out[name] = readTable(name).length;
  });
  return out;
}
