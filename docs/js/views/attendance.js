/**
 * views/attendance.js
 * Marking screen with cascading filters and duplicate-safe saving.
 * Lists and the sheet are cached so navigation feels instant; the sheet is
 * revalidated in the background and never clobbers unsaved edits.
 */
import { api } from '../api.js';
import { swr, swrAll, readCache, invalidateCache, TTL } from '../cache.js';
import { esc, toast, loading, emptyState, todayStr, formatDate, modal } from '../ui.js';
import { printAttendanceReport } from '../report.js';
import { CONFIG } from '../config.js';

const STATUSES = ['Present', 'Absent', 'Late', 'Excused'];
const STATUS_LABEL = { Present: 'Present', Absent: 'Absent', Late: 'Late', Excused: 'Excused' };
const QR_TTL_OPTIONS = [15, 30, 60];
let lastQrTtl = 15;

const STATIC_REQUESTS = [
  { action: 'getAssignments', payload: {} },
  { action: 'getAcademicYears', payload: {} },
  { action: 'getSemesters', payload: {} }
];

export function render(view, ctx) {
  const hasCache = STATIC_REQUESTS.every((r) => readCache(r.action, r.payload));
  if (!hasCache) view.innerHTML = attendanceShell();

  let started = false;
  swrAll(STATIC_REQUESTS, {
    ttl: TTL.STATIC,
    onData: (results) => {
      if (started) return;
      started = true;
      build(view, ctx, results[0], results[1], results[2]);
    },
    onError: (err) => {
      if (!started) {
        ctx.fail(err);
        const area = view.querySelector('#sheetArea');
        if (area) area.innerHTML = emptyState('Unable to load your classes.', 'Check your connection and try again.');
        else view.innerHTML = '<div class="empty-state"><p>Unable to load your classes.</p></div>';
      }
    }
  }).catch(() => null);

  return Promise.resolve();
}

function attendanceShell() {
  return `
    <div class="page-head">
      <div>
        <h2>Mark Attendance</h2>
        <p class="muted">Select a class and subject, then record attendance for the session.</p>
      </div>
      <div class="date-chip">${esc(formatDate(todayStr()))}</div>
    </div>

    <section class="card filter-card">
      <div class="filter-grid">
        <label class="field"><span>Major</span><select disabled><option>Loading…</option></select></label>
        <label class="field"><span>Academic Year</span><select disabled><option>Loading…</option></select></label>
        <label class="field"><span>Semester</span><select disabled><option>Loading…</option></select></label>
        <label class="field"><span>Class</span><select disabled><option>Loading…</option></select></label>
        <label class="field"><span>Subject</span><select disabled><option>Loading…</option></select></label>
        <label class="field"><span>Attendance Date</span><input type="date" value="${esc(todayStr())}" disabled /></label>
        <label class="field"><span>Session</span><input type="text" value="Regular" disabled /></label>
      </div>
    </section>

    <div id="sheetArea">${emptyState('Loading your classes…', 'The marking sheet will appear as soon as your assignments are ready.')}</div>`;
}

function build(view, ctx, assignments, years, semesters) {
  if (!assignments.length) {
    view.innerHTML = `
      <div class="page-head"><h2>Mark Attendance</h2></div>
      <section class="card">${emptyState('No subjects are assigned to you yet.', 'Ask an administrator to assign subjects and classes.')}</section>`;
    return;
  }

  const yearsMap = {}; years.forEach((y) => { yearsMap[y.yearId] = y.yearLabel; });
  const semMap = {}; semesters.forEach((s) => { semMap[s.semesterId] = s.semesterName; });

  const state = {
    assignments,
    yearsMap,
    semMap,
    sel: { majorId: '', yearId: '', semesterId: '', classId: '', subjectId: '' },
    assignment: null,
    date: todayStr(),
    session: 'Regular',
    students: [],
    statuses: {},
    notes: {},
    lateMinutes: {},
    saving: false,
    dirty: false
  };

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Mark Attendance</h2>
        <p class="muted">Select a class and subject, then record attendance for the session.</p>
      </div>
      <div class="date-chip">${esc(formatDate(state.date))}</div>
    </div>

    <section class="card filter-card">
      <div class="filter-grid">
        <label class="field"><span>Major</span><select id="fMajor"></select></label>
        <label class="field"><span>Academic Year</span><select id="fYear"></select></label>
        <label class="field"><span>Semester</span><select id="fSemester"></select></label>
        <label class="field"><span>Class</span><select id="fClass"></select></label>
        <label class="field"><span>Subject</span><select id="fSubject"></select></label>
        <label class="field"><span>Attendance Date</span><input type="date" id="fDate" value="${esc(state.date)}" /></label>
        <label class="field"><span>Session</span><input type="text" id="fSession" list="sessionOptions" value="Regular" placeholder="e.g. Regular" /><datalist id="sessionOptions"><option value="Regular"></option><option value="Morning"></option><option value="Afternoon"></option><option value="Evening" label="Evening (starts 5:30 PM)"></option></datalist></label>
      </div>
    </section>

    <div id="sheetArea"></div>`;

  const sel = {
    major: view.querySelector('#fMajor'),
    year: view.querySelector('#fYear'),
    semester: view.querySelector('#fSemester'),
    class: view.querySelector('#fClass'),
    subject: view.querySelector('#fSubject'),
    date: view.querySelector('#fDate'),
    session: view.querySelector('#fSession')
  };
  const sheetArea = view.querySelector('#sheetArea');

  // ---- Cascading options ------------------------------------------------
  function uniqueOptions(items, idKey, labelFn) {
    const seen = {};
    const out = [];
    items.forEach((it) => {
      const id = it[idKey];
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push({ id, label: labelFn(it) });
    });
    return out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  }

  function fillSelect(node, options, current, placeholder) {
    let keep = options.some((o) => o.id === current) ? current : '';
    if (!keep && options.length === 1) keep = options[0].id;
    node.innerHTML = `<option value="">${esc(placeholder)}</option>` +
      options.map((o) => `<option value="${esc(o.id)}" ${o.id === keep ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    return keep;
  }

  function reconstructSelects() {
    const s = state.sel;

    // Major
    const majorOpts = uniqueOptions(assignments, 'majorId', (a) => a.majorName || a.majorId);
    s.majorId = fillSelect(sel.major, majorOpts, s.majorId, 'Select major');

    // Year
    const yearPool = assignments.filter((a) => !s.majorId || a.majorId === s.majorId);
    const yearOpts = uniqueOptions(yearPool, 'yearId', (a) => state.yearsMap[a.yearId] || a.yearId);
    s.yearId = fillSelect(sel.year, yearOpts, s.yearId, 'Select year');

    // Semester
    const semPool = yearPool.filter((a) => !s.yearId || a.yearId === s.yearId);
    const semOpts = uniqueOptions(semPool, 'semesterId', (a) => state.semMap[a.semesterId] || a.semesterId);
    s.semesterId = fillSelect(sel.semester, semOpts, s.semesterId, 'Select semester');

    // Class
    const classPool = semPool.filter((a) => !s.semesterId || a.semesterId === s.semesterId);
    const classOpts = uniqueOptions(classPool, 'classId', (a) => a.className || a.classId);
    s.classId = fillSelect(sel.class, classOpts, s.classId, 'Select class');

    // Subject
    const subjPool = classPool.filter((a) => !s.classId || a.classId === s.classId);
    const subjOpts = uniqueOptions(subjPool, 'subjectId', (a) => a.subjectCode ? a.subjectCode + ' · ' + a.subjectName : a.subjectName);
    s.subjectId = fillSelect(sel.subject, subjOpts, s.subjectId, 'Select subject');

    // Resolve assignment
    state.assignment = assignments.find((a) =>
      a.majorId === s.majorId && a.yearId === s.yearId && a.semesterId === s.semesterId &&
      a.classId === s.classId && a.subjectId === s.subjectId) || null;

    if (state.assignment) maybeLoad();
    else sheetArea.innerHTML = emptyState('Select major, year, semester, class and subject.', 'Students will appear here once a class is chosen.');
  }

  let loadSeq = 0;
  function maybeLoad() {
    if (!state.assignment) return;
    const seq = ++loadSeq;
    const payload = {
      assignmentId: state.assignment.assignmentId,
      date: state.date,
      session: state.session
    };
    const cached = readCache('getAttendanceSheet', payload);
    if (!cached) sheetArea.innerHTML = loading('Loading students…');

    swr('getAttendanceSheet', payload, {
      ttl: TTL.SHEET,
      onData: (sheet, meta) => {
        if (seq !== loadSeq) return;
        if (meta && meta.fromCache) applySheet(sheet);
        else if (!state.dirty) applySheet(sheet);
      },
      onError: (err) => {
        if (seq !== loadSeq) return;
        if (!cached) {
          ctx.fail(err);
          sheetArea.innerHTML = emptyState('Unable to load this class.');
        }
      }
    }).catch(() => null);
  }

  function applySheet(sheet) {
    state.dirty = false;
    state.students = sheet.students;
    state.statuses = {};
    state.notes = {};
    state.lateMinutes = {};
    sheet.students.forEach((st) => {
      if (st.status) state.statuses[st.studentId] = st.status;
      if (st.notes) state.notes[st.studentId] = st.notes;
      if (Number(st.lateMinutes) > 0) state.lateMinutes[st.studentId] = Number(st.lateMinutes);
    });
    state.sheet = sheet;
    renderSheet();
  }

  // ---- Attendance sheet -------------------------------------------------
  function renderSheet() {
    const a = state.assignment;
    sheetArea.innerHTML = `
      <section class="card">
        <div class="card-head sheet-head">
          <div>
            <h3>${esc(a.subjectName)}</h3>
            <p class="muted small">${esc(a.className)} · ${esc(a.lecturerName)} · ${esc(formatDate(state.date))} · Session: ${esc(state.session)}</p>
          </div>
          <div class="sheet-actions">
            <button class="btn btn-ghost" id="markAll">Mark all present</button>
            <button class="btn btn-ghost" id="clearAll">Clear</button>
            <button class="btn btn-ghost" id="qrBtn" title="Let students check themselves in with a QR code">QR check-in</button>
            <button class="btn btn-primary" id="printBtn" title="Open a printable report; choose Save as PDF">Print / PDF</button>
          </div>
        </div>

        <div class="sheet-summary" id="sheetSummary"></div>

        ${state.students.length ? `
        <div class="table-wrap">
          <table class="data-table attendance-table">
            <thead><tr>
              <th style="width:56px">#</th><th>Student</th><th style="width:150px">Code</th>
              <th style="width:320px">Status</th><th>Notes</th>
            </tr></thead>
            <tbody id="attBody">
              ${state.students.map((st, i) => rowHtml(st, i)).join('')}
            </tbody>
          </table>
        </div>
        <div class="sheet-footer">
          <span class="muted small" id="saveHint"></span>
          <button class="btn btn-primary" id="saveBtn">Save attendance</button>
        </div>` : emptyState('No active students in this class.')}
      </section>`;

    bindSheetEvents();
    updateSummary();
  }

  function rowHtml(st, i) {
    const current = state.statuses[st.studentId] || '';
    const late = current === 'Late' ? (Number(state.lateMinutes[st.studentId]) || 0) : 0;
    return `<tr data-student="${esc(st.studentId)}">
      <td class="muted">${i + 1}</td>
      <td><span class="strong">${esc(st.fullName)}</span></td>
      <td class="muted">${esc(st.studentCode)}</td>
      <td>
        <div class="status-group">
          ${STATUSES.map((s) => `
            <button type="button" class="status-btn st-${s.toLowerCase()} ${current === s ? 'active' : ''}" data-status="${s}">${STATUS_LABEL[s]}</button>`).join('')}
        </div>
        ${late > 0 ? `<span class="pill pill-late">${late} min late</span>` : ''}
      </td>
      <td><input class="note-input" data-note="${esc(st.studentId)}" value="${esc(state.notes[st.studentId] || '')}" placeholder="Optional note" /></td>
    </tr>`;
  }

  function bindSheetEvents() {
    const body = sheetArea.querySelector('#attBody');
    if (body) {
      body.addEventListener('click', (e) => {
        const btn = e.target.closest('.status-btn');
        if (!btn) return;
        const row = btn.closest('tr');
        const studentId = row.getAttribute('data-student');
        const status = btn.getAttribute('data-status');
        state.statuses[studentId] = status;
        state.dirty = true;
        row.querySelectorAll('.status-btn').forEach((b) => b.classList.toggle('active', b === btn));
        const cell = btn.closest('td');
        let pill = cell ? cell.querySelector('.pill-late') : null;
        const late = status === 'Late' ? (Number(state.lateMinutes[studentId]) || 0) : 0;
        if (late > 0) {
          if (!pill) {
            pill = document.createElement('span');
            pill.className = 'pill pill-late';
            cell.appendChild(pill);
          }
          pill.textContent = late + ' min late';
        } else if (pill) {
          pill.remove();
        }
        updateSummary();
      });
      body.addEventListener('input', (e) => {
        const input = e.target.closest('[data-note]');
        if (!input) return;
        state.notes[input.getAttribute('data-note')] = input.value;
        state.dirty = true;
      });
    }

    const markAll = sheetArea.querySelector('#markAll');
    if (markAll) markAll.addEventListener('click', () => {
      state.students.forEach((st) => { state.statuses[st.studentId] = 'Present'; });
      state.dirty = true;
      rebuildBodyActive();
      updateSummary();
    });
    const clearAll = sheetArea.querySelector('#clearAll');
    if (clearAll) clearAll.addEventListener('click', () => {
      state.students.forEach((st) => { delete state.statuses[st.studentId]; });
      state.dirty = true;
      rebuildBodyActive();
      updateSummary();
    });
    const printBtn = sheetArea.querySelector('#printBtn');
    if (printBtn) printBtn.addEventListener('click', printPdf);
    const qrBtn = sheetArea.querySelector('#qrBtn');
    if (qrBtn) qrBtn.addEventListener('click', openQr);
    const saveBtn = sheetArea.querySelector('#saveBtn');
    if (saveBtn) saveBtn.addEventListener('click', save);
  }

  function rebuildBodyActive() {
    sheetArea.querySelectorAll('#attBody tr').forEach((row) => {
      const id = row.getAttribute('data-student');
      const status = state.statuses[id];
      row.querySelectorAll('.status-btn').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-status') === status);
      });
    });
  }

  function summaryOf() {
    const out = { Present: 0, Absent: 0, Late: 0, Excused: 0, unmarked: 0 };
    state.students.forEach((st) => {
      const s = state.statuses[st.studentId];
      if (s) out[s]++;
      else out.unmarked++;
    });
    return out;
  }

  function updateSummary() {
    const el = sheetArea.querySelector('#sheetSummary');
    if (!el) return;
    const s = summaryOf();
    const total = state.students.length;
    const rate = total ? Math.round(((s.Present + s.Late) / total) * 100) : 0;
    el.innerHTML = `
      <span class="pill pill-present">Present ${s.Present}</span>
      <span class="pill pill-absent">Absent ${s.Absent}</span>
      <span class="pill pill-late">Late ${s.Late}</span>
      <span class="pill pill-excused">Excused ${s.Excused}</span>
      <span class="pill pill-muted">Unmarked ${s.unmarked}</span>
      <span class="pill pill-rate">Attendance ${rate}%</span>`;
    const hint = sheetArea.querySelector('#saveHint');
    if (hint) hint.textContent = `${total - s.unmarked} of ${total} marked`;
  }

  function printPdf() {
    const a = state.assignment;
    const students = state.students.map((st) => ({
      studentCode: st.studentCode,
      fullName: st.fullName,
      status: state.statuses[st.studentId] || '',
      checkInAt: st.checkInAt || '',
      checkOutAt: st.checkOutAt || '',
      lateMinutes: Number(st.lateMinutes) || Number(state.lateMinutes[st.studentId]) || 0
    }));
    if (!students.length) {
      toast('No students to print.', 'error');
      return;
    }
    printAttendanceReport({
      faculty: CONFIG.FACULTY_NAME,
      major: a.majorName || '',
      yearLabel: state.yearsMap[a.yearId] || a.yearLabel || '',
      className: a.className,
      subjectName: a.subjectName,
      date: state.date,
      session: state.session,
      lecturerName: a.lecturerName,
      students,
      preparedBy: (ctx.user && ctx.user.fullName) || a.lecturerName
    });
  }

  // ---- QR self check-in ------------------------------------------------
  let qrTimer = null;
  let qrPoller = null;

  function stopQrTimers() {
    if (qrTimer) { clearInterval(qrTimer); qrTimer = null; }
    if (qrPoller) { clearInterval(qrPoller); qrPoller = null; }
  }

  function formatRemaining(expiresAt) {
    const ms = new Date(expiresAt).getTime() - Date.now();
    if (!(ms > 0)) return 'Expired';
    const total = Math.floor(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function checkinUrl(token) {
    return CONFIG.PUBLIC_URL + '#/checkin/' + encodeURIComponent(token);
  }

  function requestListHtml(requests) {
    if (!requests || !requests.length) {
      return '<div class="empty-state"><p>No check-in requests yet.</p><small>Students will appear here after they scan.</small></div>';
    }
    return requests.map((r) => {
      const badge = `<span class="badge badge-${esc(String(r.status || '').toLowerCase())}">${esc(r.status)}</span>`;
      const late = Number(r.lateMinutes) || 0;
      const lateNote = late > 0 ? `<span class="pill pill-late">${late} min late</span>` : '';
      const suggested = r.suggestedStatus === 'Late' ? 'Late' : 'Present';
      if (r.status === 'Pending') {
        return `<div class="qr-request" data-request="${esc(r.requestId)}" data-student="${esc(r.studentId)}">
          <div class="qr-request-info"><strong>${esc(r.studentName)}</strong><span class="muted small">${esc(r.studentCode)}</span>${lateNote}</div>
          <div class="qr-request-actions">
            <select data-role="status" class="qr-status"><option value="Present"${suggested === 'Present' ? ' selected' : ''}>Present</option><option value="Late"${suggested === 'Late' ? ' selected' : ''}>Late${late > 0 ? ' · ' + late + ' min' : ''}</option></select>
            <button type="button" class="btn btn-primary btn-sm" data-act="approve">Approve</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="reject">Reject</button>
          </div>
        </div>`;
      }
      return `<div class="qr-request decided" data-request="${esc(r.requestId)}" data-student="${esc(r.studentId)}">
        <div class="qr-request-info"><strong>${esc(r.studentName)}</strong><span class="muted small">${esc(r.studentCode)}</span>${lateNote}</div>
        ${badge}
      </div>`;
    }).join('');
  }

  function finishQr() {
    stopQrTimers();
    invalidateCache(['getAttendanceSheet', 'getAttendanceHistory', 'getAttendanceReport', 'getDashboard', 'getStudentAttendance']);
    if (!state.dirty) maybeLoad();
  }

  async function refreshQrRequests(handle, checkin) {
    const host = handle.body.querySelector('#qrRequests');
    if (!host || !host.isConnected) return;
    try {
      const data = await api.getCheckinRequests({ checkinSessionId: checkin.checkinSessionId });
      if (!host.isConnected) return;
      host.innerHTML = requestListHtml(data.requests);
      const summary = handle.body.querySelector('#qrSummary');
      if (summary) {
        summary.textContent = `${data.summary.pending} pending · ${data.summary.approved} approved · ${data.summary.rejected} rejected`;
      }
      const timer = handle.body.querySelector('#qrTimer');
      if (timer) timer.textContent = formatRemaining(data.checkinSession.expiresAt);
    } catch (err) {
      if (!host.isConnected) return;
      host.innerHTML = `<p class="muted small">${esc(err.message || 'Could not load requests.')}</p>`;
    }
  }

  function renderQrModal(handle, checkin, url, qrDataUrl) {
    handle.body.innerHTML = `
      <div class="qr-panel">
        <div class="qr-head">
          <div>
            <h4>Scan to check in</h4>
            <p class="muted small">${esc(checkin.subjectCode ? checkin.subjectCode + ' · ' + checkin.subjectName : checkin.subjectName)}</p>
            <p class="muted small">${esc(checkin.className)} · ${esc(formatDate(checkin.attendanceDate))} · Session: ${esc(checkin.session)}</p>
          </div>
          <div class="qr-controls">
            <label class="qr-window-field"><span>Scan window</span>
              <select id="qrWindow">${ttlOptionsHtml(checkin.ttlMinutes)}</select>
            </label>
            <span class="pill pill-rate" id="qrTimer">${esc(formatRemaining(checkin.expiresAt))}</span>
          </div>
        </div>

        <div class="qr-body">
          ${qrDataUrl ? `<div class="qr-image"><img src="${qrDataUrl}" alt="Check-in QR code" width="240" height="240" /></div>` : ''}
          <div class="qr-meta">
            <p class="qr-code-label">Check-in code</p>
            <p class="qr-code" id="qrCode">${esc(checkin.code)}</p>
            <button type="button" class="btn btn-ghost btn-sm" id="qrCopy">Copy link</button>
            <p class="muted small">Students can scan with their phone camera, or open the app → Check In and enter the code.</p>
            <p class="qr-link" title="${esc(url)}">${esc(url)}</p>
          </div>
        </div>

        <div class="qr-section">
          <div class="qr-section-head">
            <h4>Requests</h4>
            <span class="muted small" id="qrSummary">Loading…</span>
          </div>
          <div id="qrRequests" class="qr-requests">${loading('Waiting for students…')}</div>
        </div>

        <div class="modal-actions qr-actions">
          <button type="button" class="btn btn-ghost" id="qrEnd">End check-in</button>
          <button type="button" class="btn btn-primary" id="qrDone">Done</button>
        </div>
      </div>`;

    const copy = handle.body.querySelector('#qrCopy');
    if (copy) copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
        toast('Check-in link copied.', 'success');
      } catch (err) {
        toast('Copy failed — select the link manually.', 'error');
      }
    });

    const done = handle.body.querySelector('#qrDone');
    if (done) done.addEventListener('click', () => { finishQr(); handle.close(); });

    const windowSel = handle.body.querySelector('#qrWindow');
    if (windowSel) windowSel.addEventListener('change', async () => {
      const ttl = Number(windowSel.value) || 15;
      const previous = Number(checkin.ttlMinutes) || 15;
      windowSel.disabled = true;
      try {
        const updated = await api.updateCheckinDuration({
          checkinSessionId: checkin.checkinSessionId,
          ttlMinutes: ttl
        });
        checkin.ttlMinutes = Number(updated.ttlMinutes) || ttl;
        checkin.expiresAt = updated.expiresAt;
        lastQrTtl = checkin.ttlMinutes;
        const timer = handle.body.querySelector('#qrTimer');
        if (timer) timer.textContent = formatRemaining(checkin.expiresAt);
        toast(`Scan window set to ${ttlLabel(checkin.ttlMinutes)}.`, 'success');
      } catch (err) {
        ctx.fail(err);
        if (windowSel.isConnected) windowSel.value = String(previous);
      } finally {
        if (windowSel.isConnected) windowSel.disabled = false;
      }
    });

    const end = handle.body.querySelector('#qrEnd');
    if (end) end.addEventListener('click', async () => {
      if (!window.confirm('End this check-in session? Pending requests will expire.')) return;
      end.disabled = true;
      try {
        await api.closeCheckin({ checkinSessionId: checkin.checkinSessionId });
        toast('Check-in session ended.', 'info');
        finishQr();
        handle.close();
      } catch (err) {
        ctx.fail(err);
        end.disabled = false;
      }
    });

    const host = handle.body.querySelector('#qrRequests');
    if (host) host.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const row = btn.closest('[data-request]');
      if (!row) return;
      const requestId = row.getAttribute('data-request');
      const studentId = row.getAttribute('data-student');
      const statusSel = row.querySelector('[data-role="status"]');
      const status = statusSel ? statusSel.value : 'Present';
      const act = btn.getAttribute('data-act');
      btn.disabled = true;
      try {
        const result = await api.decideCheckin({
          requestId,
          decision: act === 'approve' ? 'approve' : 'reject',
          status
        });
        if (result.status === 'Approved') {
          if (studentId) state.statuses[studentId] = status;
          renderSheet();
          toast(`Approved ${status.toLowerCase()} for the student.`, 'success');
        } else if (result.status === 'Rejected') {
          toast('Check-in rejected.', 'info');
        } else {
          toast(result.message || 'Request already decided.', 'info');
        }
        invalidateCache(['getAttendanceSheet', 'getAttendanceHistory', 'getAttendanceReport', 'getDashboard', 'getStudentAttendance']);
        await refreshQrRequests(handle, checkin);
      } catch (err) {
        ctx.fail(err);
        btn.disabled = false;
      }
    });

    refreshQrRequests(handle, checkin);

    qrTimer = setInterval(() => {
      if (!document.body.contains(handle.overlay)) { stopQrTimers(); return; }
      if (!location.hash.startsWith('#/attendance')) {
        stopQrTimers();
        handle.close();
        return;
      }
      const el = handle.body.querySelector('#qrTimer');
      if (el) el.textContent = formatRemaining(checkin.expiresAt);
    }, 1000);
    qrPoller = setInterval(() => {
      if (!document.body.contains(handle.overlay)) { stopQrTimers(); return; }
      if (!location.hash.startsWith('#/attendance')) {
        stopQrTimers();
        handle.close();
        return;
      }
      refreshQrRequests(handle, checkin);
    }, 5000);
  }

  function ttlLabel(minutes) {
    return Number(minutes) >= 60 ? '1 hour' : minutes + ' minutes';
  }

  function ttlOptionsHtml(selected) {
    const current = Number(selected) || 0;
    const custom = current > 0 && QR_TTL_OPTIONS.indexOf(current) === -1
      ? `<option value="${current}" selected>${ttlLabel(current)}</option>`
      : '';
    return custom + QR_TTL_OPTIONS.map((m) =>
      `<option value="${m}"${current === m ? ' selected' : ''}>${ttlLabel(m)}</option>`).join('');
  }

  function openQr() {
    if (!state.assignment) return;
    stopQrTimers();
    const handle = modal({ title: 'QR check-in', wide: true, body: `
      <div class="qr-setup">
        <p class="muted">Choose how long students can scan this QR. You can change it while the session is open.</p>
        <label class="field"><span>Scan window</span>
          <select id="qrTtl">${ttlOptionsHtml(lastQrTtl)}</select>
        </label>
        <p class="qr-hint"><strong>Evening sessions:</strong> use Session “Evening”. Scans through 5:45 PM are on time; later scans are Late by the minutes since 5:30 PM. Check-in closes automatically at 8:30 PM.</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" id="qrStart">Start check-in</button>
        </div>
      </div>` });

    const select = handle.body.querySelector('#qrTtl');
    if (select) select.addEventListener('change', () => { lastQrTtl = Number(select.value) || 15; });

    const start = handle.body.querySelector('#qrStart');
    if (start) start.addEventListener('click', async () => {
      const ttl = Number(select.value) || 15;
      lastQrTtl = ttl;
      start.disabled = true;
      handle.body.innerHTML = loading('Starting check-in…');
      let checkin;
      try {
        checkin = await api.startCheckin({
          assignmentId: state.assignment.assignmentId,
          date: state.date,
          session: state.session,
          ttlMinutes: ttl
        });
      } catch (err) {
        if (!document.body.contains(handle.overlay)) return;
        handle.body.innerHTML = `<div class="empty-state"><p>${esc(err.message || 'Could not start check-in.')}</p></div>`;
        return;
      }
      if (!document.body.contains(handle.overlay)) return;
      const url = checkinUrl(checkin.token);
      let qrDataUrl = '';
      try {
        if (typeof window.qrcode === 'function') {
          const qr = window.qrcode(0, 'M');
          qr.addData(url);
          qr.make();
          qrDataUrl = qr.createDataURL(6, 8);
        }
      } catch (err) {
        qrDataUrl = '';
      }
      renderQrModal(handle, checkin, url, qrDataUrl);
    });
  }

  async function save() {
    if (state.saving) return;
    const records = state.students
      .filter((st) => state.statuses[st.studentId])
      .map((st) => ({
        studentId: st.studentId,
        status: state.statuses[st.studentId],
        notes: state.notes[st.studentId] || ''
      }));

    if (!records.length) {
      toast('Mark at least one student before saving.', 'error');
      return;
    }
    const unmarked = state.students.length - records.length;
    if (unmarked > 0) {
      const proceed = window.confirm(`${unmarked} student(s) are unmarked and will be skipped. Continue?`);
      if (!proceed) return;
    }

    const btn = sheetArea.querySelector('#saveBtn');
    state.saving = true;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      const result = await api.saveAttendance({
        assignmentId: state.assignment.assignmentId,
        date: state.date,
        session: state.session,
        records
      });
      invalidateCache(['getAttendanceSheet', 'getAttendanceHistory', 'getAttendanceReport', 'getDashboard', 'getStudentAttendance']);
      toast(`Attendance saved — ${result.created} new, ${result.updated} updated.`, 'success');
      state.saving = false;
      state.dirty = false;
      await maybeLoad();
    } catch (err) {
      ctx.fail(err);
      state.saving = false;
      const b = sheetArea.querySelector('#saveBtn');
      if (b) { b.disabled = false; b.textContent = 'Save attendance'; }
    }
  }

  // ---- Wire filters -----------------------------------------------------
  ['major', 'year', 'semester', 'class', 'subject'].forEach((key) => {
    sel[key].addEventListener('change', () => {
      const map = { major: 'majorId', year: 'yearId', semester: 'semesterId', class: 'classId', subject: 'subjectId' };
      state.sel[map[key]] = sel[key].value;
      state.dirty = false;
      reconstructSelects();
    });
  });

  sel.date.addEventListener('change', () => {
    state.date = sel.date.value || todayStr();
    state.dirty = false;
    if (state.assignment) maybeLoad();
  });
  sel.session.addEventListener('change', () => {
    state.session = sel.session.value.trim() || 'Regular';
    state.dirty = false;
    if (state.assignment) maybeLoad();
  });

  // Auto-select single options at each level for a faster workflow.
  reconstructSelects();
}
