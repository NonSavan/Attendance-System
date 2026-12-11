/**
 * views/admin.js
 * Metadata-driven administration console. Adding a new major, subject, class,
 * lecturer, student, assignment or user never requires a code change — it is
 * all data driven through the generic admin CRUD API.
 */
import { api } from '../api.js';
import { swr, swrAll, readCache, invalidateCache, TTL } from '../cache.js';
import { esc, toast, loading, emptyState, modal } from '../ui.js';

const ENTITY_UI = [
  {
    key: 'majors', label: 'Majors',
    cols: [
      { f: 'MajorCode', l: 'Code' },
      { f: 'MajorName', l: 'Name' },
      { f: 'Generation', l: 'Generation', gen: true },
      { f: 'Description', l: 'Description' }
    ],
    fields: [
      { name: 'MajorCode', label: 'Major code', type: 'text' },
      { name: 'MajorName', label: 'Major name', type: 'text' },
      { name: 'Generation', label: 'Generation (academic year)', type: 'text', placeholder: 'e.g. 2025-2026', generation: true },
      { name: 'Description', label: 'Description', type: 'text' }
    ]
  },
  {
    key: 'academicYears', label: 'Generations',
    cols: [
      { f: 'MajorID', l: 'Major', map: 'major' },
      { f: 'YearLabel', l: 'Generation' },
      { f: 'StartDate', l: 'Start' },
      { f: 'EndDate', l: 'End' }
    ],
    fields: [
      { name: 'MajorID', label: 'Major', type: 'select', ref: 'majors' },
      { name: 'YearLabel', label: 'Generation label', type: 'text', placeholder: 'e.g. 2025-2026' },
      { name: 'StartDate', label: 'Start date', type: 'date' },
      { name: 'EndDate', label: 'End date', type: 'date' }
    ]
  },
  {
    key: 'semesters', label: 'Semesters',
    cols: [
      { f: 'MajorID', l: 'Major', map: 'major' },
      { f: 'YearID', l: 'Year', map: 'year' },
      { f: 'SemesterName', l: 'Semester' },
      { f: 'StartDate', l: 'Start' },
      { f: 'EndDate', l: 'End' }
    ],
    fields: [
      { name: 'MajorID', label: 'Major', type: 'select', ref: 'majors' },
      { name: 'YearID', label: 'Academic year', type: 'select', ref: 'years' },
      { name: 'SemesterName', label: 'Semester name', type: 'text', placeholder: 'e.g. Semester 1' },
      { name: 'StartDate', label: 'Start date', type: 'date' },
      { name: 'EndDate', label: 'End date', type: 'date' }
    ]
  },
  {
    key: 'classes', label: 'Classes',
    cols: [
      { f: 'MajorID', l: 'Major', map: 'major' },
      { f: 'YearID', l: 'Year', map: 'year' },
      { f: 'ClassName', l: 'Class' },
      { f: 'Description', l: 'Description' }
    ],
    fields: [
      { name: 'MajorID', label: 'Major', type: 'select', ref: 'majors' },
      { name: 'YearID', label: 'Academic year', type: 'select', ref: 'years' },
      { name: 'ClassName', label: 'Class name', type: 'text', placeholder: 'e.g. NE Year 2 - Group A' },
      { name: 'Description', label: 'Description', type: 'text' }
    ]
  },
  {
    key: 'students', label: 'Students',
    cols: [
      { f: 'StudentCode', l: 'Code' },
      { f: 'FullName', l: 'Name' },
      { f: 'ClassID', l: 'Class', map: 'class' },
      { f: 'MajorID', l: 'Major', map: 'major' },
      { f: 'Email', l: 'Email' }
    ],
    fields: [
      { name: 'StudentCode', label: 'Student code', type: 'text' },
      { name: 'FullName', label: 'Full name', type: 'text' },
      { name: 'Gender', label: 'Gender', type: 'select', staticOptions: ['Male', 'Female', 'Other'] },
      { name: 'Email', label: 'Email', type: 'email' },
      { name: 'Phone', label: 'Phone', type: 'text' },
      { name: 'MajorID', label: 'Major', type: 'select', ref: 'majors' },
      { name: 'ClassID', label: 'Class', type: 'select', ref: 'classes' }
    ]
  },
  {
    key: 'lecturers', label: 'Lecturers',
    cols: [
      { f: 'FullName', l: 'Name' },
      { f: 'Title', l: 'Title' },
      { f: 'Email', l: 'Email' },
      { f: 'Phone', l: 'Phone' }
    ],
    fields: [
      { name: 'FullName', label: 'Full name', type: 'text' },
      { name: 'Gender', label: 'Gender', type: 'select', staticOptions: ['Male', 'Female', 'Other'] },
      { name: 'Title', label: 'Title', type: 'text', placeholder: 'e.g. Lecturer' },
      { name: 'Email', label: 'Email', type: 'email' },
      { name: 'Phone', label: 'Phone', type: 'text' }
    ]
  },
  {
    key: 'subjects', label: 'Subjects',
    cols: [
      { f: 'SubjectCode', l: 'Code' },
      { f: 'SubjectName', l: 'Name' },
      { f: 'Credits', l: 'Credits' },
      { f: 'MajorID', l: 'Major', map: 'major' }
    ],
    fields: [
      { name: 'SubjectCode', label: 'Subject code', type: 'text' },
      { name: 'SubjectName', label: 'Subject name', type: 'text' },
      { name: 'Credits', label: 'Credits', type: 'number' },
      { name: 'MajorID', label: 'Major', type: 'select', ref: 'majors' }
    ]
  },
  {
    key: 'subjectAssignments', label: 'Assignments',
    cols: [
      { f: 'ClassID', l: 'Class', map: 'class' },
      { f: 'SubjectID', l: 'Subject', map: 'subject' },
      { f: 'LecturerID', l: 'Lecturer', map: 'lecturer' },
      { f: 'SemesterID', l: 'Semester', map: 'semester' }
    ],
    fields: [
      { name: 'MajorID', label: 'Major', type: 'select', ref: 'majors' },
      { name: 'YearID', label: 'Academic year', type: 'select', ref: 'years' },
      { name: 'SemesterID', label: 'Semester', type: 'select', ref: 'semesters' },
      { name: 'ClassID', label: 'Class', type: 'select', ref: 'classes' },
      { name: 'SubjectID', label: 'Subject', type: 'select', ref: 'subjects' },
      { name: 'LecturerID', label: 'Lecturer', type: 'select', ref: 'lecturers' }
    ]
  },
  {
    key: 'users', label: 'Users',
    cols: [
      { f: 'Username', l: 'Username' },
      { f: 'Role', l: 'Role' },
      { f: 'FullName', l: 'Name' },
      { f: 'LinkedID', l: 'Linked', map: 'linked' }
    ],
    fields: [
      { name: 'Username', label: 'Username', type: 'text' },
      { name: 'Role', label: 'Role', type: 'select', staticOptions: ['Admin', 'Lecturer', 'Student'] },
      { name: 'LinkedID', label: 'Linked lecturer/student (for non-admins)', type: 'select', ref: 'people' },
      { name: 'FullName', label: 'Full name', type: 'text' },
      { name: 'Email', label: 'Email', type: 'email' }
    ],
    password: true
  }
];

export async function render(view, ctx) {
  const LIST_ACTIONS = ['getMajors', 'getAcademicYears', 'getSemesters', 'getClasses', 'getSubjects', 'getLecturers', 'getStudents'];
  const LIST_KEYS = ['majors', 'years', 'semesters', 'classes', 'subjects', 'lecturers', 'students'];
  const lists = {};
  LIST_KEYS.forEach((k) => { lists[k] = []; });

  function applyLists(arr) {
    LIST_KEYS.forEach((k, i) => { lists[k] = arr[i] || []; });
  }

  const cachedLists = LIST_ACTIONS.map((action) => {
    const entry = readCache(action, {});
    return entry ? entry.data : null;
  });
  const haveCache = cachedLists.every(Boolean);
  if (haveCache) applyLists(cachedLists);

  // Paint the page and tabs immediately, even before the reference lists load.
  view.innerHTML = `
    <div class="page-head">
      <div><h2>Administration</h2><p class="muted">Manage the whole academic structure. Changes apply immediately.</p></div>
    </div>
    <div class="tabs" id="adminTabs">
      ${ENTITY_UI.map((e) => `<button class="tab" data-key="${e.key}">${esc(e.label)}</button>`).join('')}
      <button class="tab" data-key="backup">Backup</button>
    </div>
    <div id="entityArea"></div>`;

  const tabs = view.querySelector('#adminTabs');
  const area = view.querySelector('#entityArea');
  const maps = buildMaps(lists);
  let activeKey = 'majors';
  let ready = haveCache;

  tabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab || !ready) return;
    activeKey = tab.getAttribute('data-key');
    renderEntity();
  });

  if (!haveCache) {
    area.innerHTML = loading('Loading administration data…');
    try {
      const arr = await Promise.all(LIST_ACTIONS.map((action) => swr(action, {}, { ttl: TTL.STATIC })));
      applyLists(arr);
      const fresh = buildMaps(lists);
      Object.keys(maps).forEach((k) => { maps[k] = fresh[k]; });
      ready = true;
    } catch (err) {
      ctx.fail(err);
      area.innerHTML = emptyState('Unable to load administration data.', 'Check your connection and try again.');
      return;
    }
  } else {
    swrAll(LIST_ACTIONS.map((action) => ({ action, payload: {} })), {
      ttl: TTL.STATIC,
      onData: (arr) => {
        applyLists(arr);
        const fresh = buildMaps(lists);
        Object.keys(maps).forEach((k) => { maps[k] = fresh[k]; });
      },
      onBackgroundError: () => {}
    }).catch(() => {});
  }

  function renderTabs() {
    tabs.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.getAttribute('data-key') === activeKey));
  }

  async function renderBackup() {
    area.innerHTML = loading('Loading backup settings…');
    let info;
    try {
      info = await api.getBackupInfo();
    } catch (err) {
      ctx.fail(err);
      area.innerHTML = emptyState('Unable to load backup settings.', 'Check your connection and try again.');
      return;
    }
    if (activeKey !== 'backup') return; // user switched tabs while loading

    const counts = info.counts || {};
    const sheetNames = info.sheets || [];
    const totalRows = sheetNames.reduce((n, k) => n + (Number(counts[k]) || 0), 0);
    const lastText = info.lastBackupAt
      ? 'Last backup ' + formatWhen(info.lastBackupAt) + ' · ' + info.lastBackupSheets + ' sheets · ' + info.lastBackupRows + ' rows'
      : 'No backup has been run yet.';

    area.innerHTML = `
      <section class="card">
        <div class="card-head">
          <h3>Database backup</h3>
          <span class="muted small">${sheetNames.length} sheets · ${totalRows} rows</span>
        </div>
        <div class="backup-body">
          <p class="muted">Copies every table (except active login sessions) into a separate Google Sheet. On each run the same-named tabs there are replaced, and a <code>_BackupMeta</code> tab records when and by whom the backup ran.</p>
          <label class="field"><span>Destination Google Sheet (ID or URL)</span>
            <input id="backupTarget" type="text" placeholder="https://docs.google.com/spreadsheets/d/…/edit" value="${esc(info.configuredId || '')}" />
          </label>
          <p class="muted small">The Apps Script owner must be able to edit that spreadsheet. The live database itself is rejected.</p>
          <div class="backup-actions">
            <button class="btn btn-primary" id="runBackup">Back up now</button>
            <span class="muted small" id="backupStatus">${esc(lastText)}</span>
          </div>
          <div id="backupResult"></div>
        </div>
      </section>`;

    const input = area.querySelector('#backupTarget');
    const btn = area.querySelector('#runBackup');
    const status = area.querySelector('#backupStatus');
    const result = area.querySelector('#backupResult');

    btn.addEventListener('click', async () => {
      const target = input.value.trim();
      if (!target) { toast('Enter the destination Google Sheet ID or URL.', 'error'); input.focus(); return; }
      btn.disabled = true;
      btn.textContent = 'Backing up…';
      status.textContent = 'Copying tables — this can take a few seconds…';
      result.innerHTML = '';
      try {
        const res = await api.backupDatabase({ spreadsheetId: target });
        btn.disabled = false;
        btn.textContent = 'Back up now';
        toast('Database backed up successfully.', 'success');
        status.textContent = 'Last backup ' + formatWhen(res.backedUpAt) + ' · ' + res.sheets + ' sheets · ' + res.rows + ' rows';
        const link = res.spreadsheetUrl
          ? `<a class="btn btn-sm btn-ghost" href="${esc(res.spreadsheetUrl)}" target="_blank" rel="noopener">Open backup sheet</a>`
          : '';
        result.innerHTML = `
          <div class="backup-ok">
            <strong>Backup complete.</strong>
            <span>${esc(res.sheets)} tables · ${esc(res.rows)} rows copied.</span>
            ${link}
          </div>`;
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Back up now';
        status.textContent = '';
        ctx.fail(err);
      }
    });
  }

  function renderEntity() {
    renderTabs();
    if (activeKey === 'backup') { renderBackup(); return; }
    const ui = ENTITY_UI.find((e) => e.key === activeKey);
    const payload = { entity: ui.key };
    const cached = readCache('adminList', payload);
    if (!cached) area.innerHTML = loading('Loading ' + ui.label.toLowerCase() + '…');

    function paint(rows) {
      if (document.querySelector('.modal-overlay')) return;
      area.innerHTML = `
        <section class="card">
          <div class="card-head">
            <h3>${esc(ui.label)} <span class="muted small">(${rows.length})</span></h3>
            <button class="btn btn-primary btn-sm" id="addBtn">Add ${esc(singular(ui.label))}</button>
          </div>
          ${rows.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr>
                ${ui.cols.map((c) => `<th>${esc(c.l)}</th>`).join('')}
                <th>Status</th><th></th>
              </tr></thead>
              <tbody>
                ${rows.map((row, i) => `
                  <tr>
                    ${ui.cols.map((c) => `<td>${cell(c, row, maps)}</td>`).join('')}
                    <td>${row.Active ? '<span class="badge badge-present">Active</span>' : '<span class="badge badge-muted">Inactive</span>'}</td>
                    <td class="row-actions">
                      <button class="btn btn-sm btn-ghost" data-edit="${i}">Edit</button>
                      ${row.Active ? `<button class="btn btn-sm btn-danger-ghost" data-deact="${i}">Deactivate</button>` : ''}
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : emptyState('No ' + ui.label.toLowerCase() + ' yet.', 'Click "Add" to create the first one.')}
        </section>`;

      area.querySelector('#addBtn').addEventListener('click', () => openForm(ui, null));
      area.querySelectorAll('[data-edit]').forEach((btn) => {
        btn.addEventListener('click', () => openForm(ui, rows[Number(btn.getAttribute('data-edit'))]));
      });
      area.querySelectorAll('[data-deact]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const row = rows[Number(btn.getAttribute('data-deact'))];
          const id = row[idFieldOf(ui.key)];
          if (!window.confirm('Deactivate this ' + singular(ui.label) + '? It will be hidden from active lists.')) return;
          try {
            await api.adminDeactivate(ui.key, id);
            invalidateCache();
            toast(singular(ui.label) + ' deactivated.', 'success');
            await refreshLists();
            renderEntity();
          } catch (err) { ctx.fail(err); }
        });
      });
    }

    swr('adminList', payload, {
      ttl: TTL.LIST,
      onData: paint,
      onError: (err) => {
        if (!cached) { ctx.fail(err); area.innerHTML = ''; }
      }
    }).catch(() => null);
  }

  /** Create or update the academic year (generation) that belongs to a major. */
  async function saveMajorGeneration(majorId, label) {
    const value = String(label || '').trim();
    if (!majorId || !value) return;
    const existing = (lists.years || []).filter((y) => String(y.majorId) === String(majorId));
    if (existing.length) {
      const y = existing[0];
      await api.adminSave('academicYears', y.yearId, {
        MajorID: majorId,
        YearLabel: value,
        StartDate: y.startDate || '',
        EndDate: y.endDate || '',
        Active: y.active !== false
      });
    } else {
      await api.adminSave('academicYears', null, {
        MajorID: majorId,
        YearLabel: value,
        Active: true
      });
    }
  }

  function openForm(ui, row) {
    const isEdit = !!row;
    const genField = ui.fields.find((f) => f.generation) || null;
    const formRow = row ? Object.assign({}, row) : null;
    const existingYears = row
      ? (lists.years || []).filter((y) => String(y.majorId) === String(row.MajorID))
      : [];
    const multipleGenerations = existingYears.length > 1;
    if (genField && row && existingYears.length) formRow[genField.name] = existingYears[0].yearLabel;
    const body = ui.fields.map((f) => fieldHtml(f, formRow, lists)).join('') +
      (ui.password
        ? `<label class="field"><span>${isEdit ? 'New password (leave blank to keep)' : 'Password'}</span>
             <input type="password" id="fld_password" autocomplete="new-password" ${isEdit ? '' : 'required'} />
           </label>`
        : '') +
      (genField
        ? `<p class="muted small">${multipleGenerations
          ? 'This major has multiple generations — edit them in the Generations tab.'
          : "This sets the major's generation (its academic year, e.g. 2025-2026). Reports show it under the major."}</p>`
        : '') +
      `<label class="field field-check"><input type="checkbox" id="fld_Active" ${!row || row.Active ? 'checked' : ''} /> <span>Active</span></label>
       <div class="modal-actions">
         <button class="btn btn-ghost" id="cancelForm">Cancel</button>
         <button class="btn btn-primary" id="saveForm">${isEdit ? 'Save changes' : 'Create'}</button>
       </div>`;

    const m = modal({ title: (isEdit ? 'Edit ' : 'Add ') + singular(ui.label), body, wide: true });
    m.body.querySelector('#cancelForm').addEventListener('click', m.close);

    m.body.querySelector('#saveForm').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const record = {};
      ui.fields.forEach((f) => {
        const node = m.body.querySelector('#fld_' + f.name);
        if (!node) return;
        if (f.type === 'number') record[f.name] = node.value === '' ? '' : Number(node.value);
        else record[f.name] = node.value;
      });
      record.Active = m.body.querySelector('#fld_Active').checked;
      if (ui.password) record.password = m.body.querySelector('#fld_password').value;

      btn.disabled = true;
      btn.textContent = 'Saving…';
      let genError = null;
      try {
        const id = isEdit ? row[idFieldOf(ui.key)] : null;
        const saved = await api.adminSave(ui.key, id, record);
        if (genField) {
          try {
            if (multipleGenerations) {
              // Managed from the Generations tab; don't overwrite one of many.
            } else {
              const majorId = isEdit ? row.MajorID : (saved && saved.MajorID);
              await saveMajorGeneration(majorId, record[genField.name]);
            }
          } catch (err) {
            genError = err;
          }
        }
        m.close();
        invalidateCache();
        toast(singular(ui.label) + (isEdit ? ' updated.' : ' created.'), 'success');
        // Reload reference lists so new values appear in other forms.
        await refreshLists();
        renderEntity();
        if (genError) ctx.fail(genError);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = isEdit ? 'Save changes' : 'Create';
        ctx.fail(err);
      }
    });
  }

  async function refreshLists() {
    try {
      const arr = await Promise.all(LIST_ACTIONS.map((action) => swr(action, {}, { ttl: TTL.STATIC })));
      applyLists(arr);
      const fresh = buildMaps(lists);
      Object.keys(maps).forEach((k) => { maps[k] = fresh[k]; });
    } catch (e) { /* non-fatal */ }
  }

  renderEntity();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function formatWhen(value) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleString();
}

function singular(label) {
  if (label.endsWith('ies')) return label.slice(0, -3) + 'y';
  if (label.endsWith('s')) return label.slice(0, -1);
  return label;
}

function idFieldOf(key) {
  return {
    majors: 'MajorID', academicYears: 'YearID', semesters: 'SemesterID', classes: 'ClassID',
    students: 'StudentID', lecturers: 'LecturerID', subjects: 'SubjectID',
    subjectAssignments: 'AssignmentID', users: 'UserID'
  }[key];
}

function buildMaps(lists) {
  const m = { major: {}, year: {}, semester: {}, class: {}, subject: {}, lecturer: {}, student: {}, linked: {}, people: [], generationByMajor: {} };
  lists.majors.forEach((x) => { m.major[x.majorId] = x.majorName; });
  lists.years.forEach((x) => {
    m.year[x.yearId] = x.yearLabel;
    if (x.majorId) {
      (m.generationByMajor[x.majorId] = m.generationByMajor[x.majorId] || []).push(x.yearLabel);
    }
  });
  lists.semesters.forEach((x) => { m.semester[x.semesterId] = x.semesterName; });
  lists.classes.forEach((x) => { m.class[x.classId] = x.className; });
  lists.subjects.forEach((x) => { m.subject[x.subjectId] = x.subjectName; });
  lists.lecturers.forEach((x) => { m.lecturer[x.lecturerId] = x.fullName; m.linked[x.lecturerId] = 'Lecturer · ' + x.fullName; });
  lists.students.forEach((x) => { m.student[x.studentId] = x.fullName; m.linked[x.studentId] = 'Student · ' + x.fullName + ' (' + x.studentCode + ')'; });
  return m;
}

function cell(col, row, maps) {
  if (col.gen) {
    const list = maps.generationByMajor[row.MajorID] || [];
    return esc(list.length ? list.join(', ') : '—');
  }
  const raw = row[col.f];
  if (col.map && raw) return esc(maps[col.map][raw] || raw);
  if (raw === true) return 'Yes';
  if (raw === false) return 'No';
  return esc(raw);
}

function optionsForRef(ref, lists, maps) {
  if (ref === 'majors') return lists.majors.map((x) => ({ v: x.majorId, l: x.majorName }));
  if (ref === 'years') return lists.years.map((x) => ({ v: x.yearId, l: x.yearLabel + ' · ' + (maps.major[x.majorId] || '') }));
  if (ref === 'semesters') return lists.semesters.map((x) => ({ v: x.semesterId, l: x.semesterName + ' · ' + (maps.year[x.yearId] || '') }));
  if (ref === 'classes') return lists.classes.map((x) => ({ v: x.classId, l: x.className }));
  if (ref === 'subjects') return lists.subjects.map((x) => ({ v: x.subjectId, l: x.subjectCode + ' · ' + x.subjectName }));
  if (ref === 'lecturers') return lists.lecturers.map((x) => ({ v: x.lecturerId, l: x.fullName }));
  if (ref === 'people') {
    return lists.lecturers.map((x) => ({ v: x.lecturerId, l: 'Lecturer · ' + x.fullName }))
      .concat(lists.students.map((x) => ({ v: x.studentId, l: 'Student · ' + x.fullName + ' (' + x.studentCode + ')' })));
  }
  return [];
}

function fieldHtml(field, row, lists) {
  const value = row ? (row[field.name] !== undefined ? row[field.name] : '') : '';
  const idAttr = 'id="fld_' + field.name + '"';
  if (field.type === 'select') {
    let opts = [];
    if (field.staticOptions) opts = field.staticOptions.map((v) => ({ v, l: v }));
    else if (field.ref) opts = optionsForRef(field.ref, lists, buildMapsFromLists(lists));
    const current = String(value || '');
    return `<label class="field"><span>${esc(field.label)}</span>
      <select ${idAttr}>
        <option value="">— select —</option>
        ${opts.map((o) => `<option value="${esc(o.v)}" ${String(o.v) === current ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}
      </select></label>`;
  }
  const type = field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : field.type === 'email' ? 'email' : 'text';
  return `<label class="field"><span>${esc(field.label)}</span>
    <input ${idAttr} type="${type}" value="${esc(value)}" placeholder="${esc(field.placeholder || '')}" /></label>`;
}

function buildMapsFromLists(lists) {
  return buildMaps(lists);
}
