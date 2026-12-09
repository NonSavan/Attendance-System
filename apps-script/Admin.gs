/**
 * Admin.gs
 * Generic, metadata-driven CRUD for reference data and user management.
 * All routes here are Admin-only (enforced by the router).
 */

function resolveEntity(payload) {
  var key = clean(payload && payload.entity);
  var ent = ENTITIES[key];
  if (!ent) throwErr('VALIDATION', 'Unknown entity: ' + key);
  return { key: key, ent: ent };
}

function activeValue(v) {
  if (v === undefined || v === null || v === '') return true;
  return toBool(v, true);
}

function toPublicRow(ent, row) {
  var out = {};
  SHEETS[ent.sheet].forEach(function (col) { out[col] = row[col]; });
  out.active = isActive(row);
  if (ent.special === 'user') {
    delete out.PasswordHash;
    delete out.PasswordSalt;
  }
  return out;
}

function adminList(session, payload) {
  var r = resolveEntity(payload);
  var rows = readTable(r.ent.sheet);
  var keyField = r.ent.idField;

  // Optional filters for convenience.
  var filters = (payload && payload.filters) || {};
  Object.keys(filters).forEach(function (k) {
    var v = filters[k];
    if (v === undefined || v === null || v === '') return;
    rows = rows.filter(function (row) { return String(row[k]) === String(v); });
  });

  return rows.map(function (row) { return toPublicRow(r.ent, row); });
}

function adminGet(session, payload) {
  var r = resolveEntity(payload);
  var row = findById(r.ent.sheet, r.ent.idField, payload.id);
  if (!row) throwErr('NOT_FOUND', r.ent.label + ' not found.');
  return toPublicRow(r.ent, row);
}

function adminSave(session, payload) {
  var r = resolveEntity(payload);
  var ent = r.ent;
  var id = clean(payload.id);
  var record = payload.record || {};
  var isCreate = !id;

  var data = {};
  ent.fields.forEach(function (f) {
    if (record[f] !== undefined) data[f] = record[f];
  });
  if (ent.fields.indexOf('Active') !== -1) {
    data.Active = activeValue(record.Active);
  }

  if (isCreate) {
    requireFields(data, ent.required, ent.label);
  }

  if (ent.special === 'user') {
    return saveUser(session, id, isCreate, data, record);
  }

  validateBusinessRules(ent, data, id, isCreate);

  if (isCreate) {
    var newRow = {};
    newRow[ent.idField] = newId(ent.prefix);
    newRow.CreatedAt = nowIso();
    ent.fields.forEach(function (f) {
      newRow[f] = data[f] !== undefined ? data[f] : (f === 'Active' ? true : '');
    });
    appendObject(ent.sheet, newRow);
    return toPublicRow(ent, findById(ent.sheet, ent.idField, newRow[ent.idField]));
  }

  var existing = findById(ent.sheet, ent.idField, id);
  if (!existing) throwErr('NOT_FOUND', ent.label + ' not found.');
  var patch = {};
  Object.keys(data).forEach(function (f) { patch[f] = data[f]; });
  updateObjectById(ent.sheet, ent.idField, id, patch);
  return toPublicRow(ent, findById(ent.sheet, ent.idField, id));
}

function adminDeactivate(session, payload) {
  var r = resolveEntity(payload);
  var ent = r.ent;
  var existing = findById(ent.sheet, ent.idField, payload.id);
  if (!existing) throwErr('NOT_FOUND', ent.label + ' not found.');
  updateObjectById(ent.sheet, ent.idField, payload.id, { Active: false });
  return { deactivated: true };
}

function validateBusinessRules(ent, data, id, isCreate) {
  // Uniqueness checks for common codes.
  function ensureUnique(field, value, label) {
    if (!value) return;
    var rows = readTable(ent.sheet).filter(function (row) {
      return String(row[ent.idField]) !== String(id) &&
        clean(row[field]).toLowerCase() === clean(value).toLowerCase();
    });
    if (rows.length) throwErr('DUPLICATE', label + ' already exists: ' + value);
  }

  if (ent.sheet === 'Majors') ensureUnique('MajorCode', data.MajorCode, 'Major code');
  if (ent.sheet === 'Subjects') ensureUnique('SubjectCode', data.SubjectCode, 'Subject code');
  if (ent.sheet === 'Students') ensureUnique('StudentCode', data.StudentCode, 'Student code');

  // Reference existence checks.
  function mustExist(sheet, idField, value, label) {
    if (!value) return;
    if (!findById(sheet, idField, value)) throwErr('VALIDATION', label + ' does not exist: ' + value);
  }
  if (data.MajorID) mustExist('Majors', 'MajorID', data.MajorID, 'Major');
  if (data.YearID) mustExist('AcademicYears', 'YearID', data.YearID, 'Academic year');
  if (data.SemesterID) mustExist('Semesters', 'SemesterID', data.SemesterID, 'Semester');
  if (data.ClassID) mustExist('Classes', 'ClassID', data.ClassID, 'Class');
  if (data.SubjectID) mustExist('Subjects', 'SubjectID', data.SubjectID, 'Subject');
  if (data.LecturerID) mustExist('Lecturers', 'LecturerID', data.LecturerID, 'Lecturer');
}

function saveUser(session, id, isCreate, data, record) {
  var ent = ENTITIES.users;
  var username = clean(data.Username);
  var role = clean(data.Role);

  if (isCreate) {
    if (!username) throwErr('VALIDATION', 'Username is required.');
    if (!clean(record.password)) throwErr('VALIDATION', 'A password is required for a new user.');
    if (ROLES.indexOf(role) === -1) throwErr('VALIDATION', 'Invalid role.');
    if (clean(record.password).length < CONFIG.MIN_PASSWORD_LENGTH) {
      throwErr('VALIDATION', 'Password must be at least ' + CONFIG.MIN_PASSWORD_LENGTH + ' characters.');
    }
  }

  // Username uniqueness.
  if (username) {
    var clash = readTable('Users').filter(function (u) {
      return String(u.UserID) !== String(id) && clean(u.Username).toLowerCase() === username.toLowerCase();
    });
    if (clash.length) throwErr('DUPLICATE', 'Username already exists: ' + username);
  }

  // Role/link validation.
  if (role) {
    if (ROLES.indexOf(role) === -1) throwErr('VALIDATION', 'Invalid role.');
    var linked = clean(data.LinkedID);
    if (role === 'Lecturer') {
      if (!linked) throwErr('VALIDATION', 'A lecturer account must be linked to a lecturer.');
      if (!findById('Lecturers', 'LecturerID', linked)) throwErr('VALIDATION', 'Linked lecturer not found.');
    } else if (role === 'Student') {
      if (!linked) throwErr('VALIDATION', 'A student account must be linked to a student.');
      if (!findById('Students', 'StudentID', linked)) throwErr('VALIDATION', 'Linked student not found.');
    } else {
      data.LinkedID = '';
    }
  }

  if (isCreate) {
    var hp = hashPassword(record.password);
    var row = {
      UserID: newId('USR'),
      Username: username,
      PasswordHash: hp.hash,
      PasswordSalt: hp.salt,
      Role: role,
      LinkedID: clean(data.LinkedID),
      FullName: clean(data.FullName) || username,
      Email: clean(data.Email),
      Active: activeValue(data.Active),
      CreatedAt: nowIso(),
      LastLogin: ''
    };
    appendObject('Users', row);
    return toPublicRow(ent, findById('Users', 'UserID', row.UserID));
  }

  var existing = findById('Users', 'UserID', id);
  if (!existing) throwErr('NOT_FOUND', 'User not found.');

  var patch = {};
  ['Username', 'Role', 'LinkedID', 'FullName', 'Email', 'Active'].forEach(function (f) {
    if (data[f] !== undefined) patch[f] = data[f];
  });
  if (record.password) {
    if (clean(record.password).length < CONFIG.MIN_PASSWORD_LENGTH) {
      throwErr('VALIDATION', 'Password must be at least ' + CONFIG.MIN_PASSWORD_LENGTH + ' characters.');
    }
    var h = hashPassword(record.password);
    patch.PasswordHash = h.hash;
    patch.PasswordSalt = h.salt;
  }
  updateObjectById('Users', 'UserID', id, patch);

  // Force logout of a user whose credentials changed.
  if (record.password) {
    readTable('Sessions').forEach(function (s) {
      if (String(s.UserID) === String(id)) removeSession(s.SessionID);
    });
  }

  return toPublicRow(ent, findById('Users', 'UserID', id));
}
