/**
 * Config.gs
 * Global configuration, sheet definitions and entity metadata.
 *
 * IMPORTANT: Nothing in this file is secret except the optional spreadsheet id,
 * which is read from Script Properties (Project Settings > Script Properties >
 * SPREADSHEET_ID) so it is never hard-coded or exposed to the browser.
 */

var CONFIG = {
  APP_NAME: 'University Attendance Management System',
  VERSION: '1.0.0',

  // Leave empty to use the spreadsheet this script is bound to.
  // Otherwise set the Script Property SPREADSHEET_ID.
  SPREADSHEET_ID: (function () {
    try {
      return PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '';
    } catch (e) {
      return '';
    }
  })(),

  SESSION_TTL_HOURS: 12,
  PASSWORD_ITERATIONS: 1000,
  MAX_LOGIN_ATTEMPTS: 5,
  LOGIN_LOCK_MINUTES: 10,
  MIN_PASSWORD_LENGTH: 6,

  // Self check-in: lecturer opens a short-lived session, students scan a QR
  // (or enter the short code) and the lecturer approves each request.
  CHECKIN_TTL_MINUTES: 15,
  CHECKIN_TTL_OPTIONS: [15, 30, 60],
  CHECKIN_CODE_LENGTH: 6,

  // Evening sessions use a fixed 5:30 PM start. Scans up to 15 minutes after
  // the start are on time; later scans are Late and record minutes from 5:30 PM.
  EVENING_START_TIME: '17:30',
  EVENING_GRACE_MINUTES: 15,
  EVENING_END_TIME: '20:30'
};

// Canonical attendance statuses.
var ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Excused'];
var ROLES = ['Admin', 'Lecturer', 'Student'];

/**
 * Sheet column definitions. Order matters: it is the physical column order.
 * A sheet is created with these headers if missing.
 */
var SHEETS = {
  Majors: ['MajorID', 'MajorCode', 'MajorName', 'Description', 'Active', 'CreatedAt'],
  AcademicYears: ['YearID', 'MajorID', 'YearLabel', 'StartDate', 'EndDate', 'Active', 'CreatedAt'],
  Semesters: ['SemesterID', 'YearID', 'MajorID', 'SemesterName', 'StartDate', 'EndDate', 'Active', 'CreatedAt'],
  Classes: ['ClassID', 'MajorID', 'YearID', 'ClassName', 'Description', 'Active', 'CreatedAt'],
  Students: ['StudentID', 'StudentCode', 'FullName', 'Gender', 'Email', 'Phone', 'ClassID', 'MajorID', 'Active', 'CreatedAt'],
  Lecturers: ['LecturerID', 'FullName', 'Gender', 'Email', 'Phone', 'Title', 'Active', 'CreatedAt'],
  Subjects: ['SubjectID', 'SubjectCode', 'SubjectName', 'Credits', 'MajorID', 'Active', 'CreatedAt'],
  SubjectAssignments: ['AssignmentID', 'MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'Active', 'CreatedAt'],
  Users: ['UserID', 'Username', 'PasswordHash', 'PasswordSalt', 'Role', 'LinkedID', 'FullName', 'Email', 'Active', 'CreatedAt', 'LastLogin'],
  Attendance: ['AttendanceID', 'MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'AssignmentID', 'StudentID', 'AttendanceDate', 'Session', 'Status', 'Notes', 'RecordedBy', 'CreatedAt', 'UpdatedAt'],
  AttendanceAuditLog: ['LogID', 'AttendanceID', 'Action', 'OldStatus', 'NewStatus', 'OldNotes', 'NewNotes', 'ChangedBy', 'ChangedAt', 'Reason'],
  // Self check-in sessions started by a lecturer, and the student requests
  // they approve or reject.
  CheckinSessions: ['CheckinSessionID', 'AssignmentID', 'MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'AttendanceDate', 'Session', 'Token', 'Code', 'Status', 'ExpiresAt', 'CreatedBy', 'CreatedAt', 'ClosedAt'],
  CheckinRequests: ['RequestID', 'CheckinSessionID', 'AssignmentID', 'StudentID', 'Status', 'RequestedAt', 'DecidedBy', 'DecidedAt', 'AttendanceID', 'Note'],
  // Internal, not part of the public data model. Used for auth sessions.
  Sessions: ['SessionID', 'UserID', 'Role', 'CreatedAt', 'ExpiresAt', 'LastSeen', 'UserAgent']
};

/**
 * Generic entity metadata used by the admin CRUD endpoints.
 * fields = writable columns (the ID and CreatedAt are managed by the server).
 */
var ENTITIES = {
  majors: {
    label: 'Major', sheet: 'Majors', idField: 'MajorID', prefix: 'MAJ',
    fields: ['MajorCode', 'MajorName', 'Description', 'Active'],
    required: ['MajorCode', 'MajorName']
  },
  academicYears: {
    label: 'Academic Year', sheet: 'AcademicYears', idField: 'YearID', prefix: 'AY',
    fields: ['MajorID', 'YearLabel', 'StartDate', 'EndDate', 'Active'],
    required: ['MajorID', 'YearLabel']
  },
  semesters: {
    label: 'Semester', sheet: 'Semesters', idField: 'SemesterID', prefix: 'SEM',
    fields: ['YearID', 'MajorID', 'SemesterName', 'StartDate', 'EndDate', 'Active'],
    required: ['YearID', 'SemesterName']
  },
  classes: {
    label: 'Class', sheet: 'Classes', idField: 'ClassID', prefix: 'CLS',
    fields: ['MajorID', 'YearID', 'ClassName', 'Description', 'Active'],
    required: ['MajorID', 'YearID', 'ClassName']
  },
  students: {
    label: 'Student', sheet: 'Students', idField: 'StudentID', prefix: 'STU',
    fields: ['StudentCode', 'FullName', 'Gender', 'Email', 'Phone', 'ClassID', 'MajorID', 'Active'],
    required: ['StudentCode', 'FullName', 'ClassID', 'MajorID']
  },
  lecturers: {
    label: 'Lecturer', sheet: 'Lecturers', idField: 'LecturerID', prefix: 'LEC',
    fields: ['FullName', 'Gender', 'Email', 'Phone', 'Title', 'Active'],
    required: ['FullName']
  },
  subjects: {
    label: 'Subject', sheet: 'Subjects', idField: 'SubjectID', prefix: 'SUB',
    fields: ['SubjectCode', 'SubjectName', 'Credits', 'MajorID', 'Active'],
    required: ['SubjectCode', 'SubjectName', 'MajorID']
  },
  subjectAssignments: {
    label: 'Subject Assignment', sheet: 'SubjectAssignments', idField: 'AssignmentID', prefix: 'ASG',
    fields: ['MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID', 'Active'],
    required: ['MajorID', 'YearID', 'SemesterID', 'ClassID', 'SubjectID', 'LecturerID']
  },
  users: {
    label: 'User', sheet: 'Users', idField: 'UserID', prefix: 'USR',
    fields: ['Username', 'Role', 'LinkedID', 'FullName', 'Email', 'Active'],
    required: ['Username', 'Role'],
    special: 'user'
  }
};
