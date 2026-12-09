/**
 * views/history.js
 * Attendance history, per-subject report and corrections with audit trail.
 * Uses the client cache so the page paints instantly on repeat visits.
 */
import { api } from '../api.js';
import { swr, swrAll, readCache, invalidateCache, TTL } from '../cache.js';
import { esc, toast, loading, emptyState, statusBadge, formatDate, pct, downloadCSV, modal } from '../ui.js';
import { printRecordsReport } from '../report.js';
import { CONFIG } from '../config.js';

const STATUSES = ['Present', 'Absent', 'Late', 'Excused'];

export function render(view, ctx) {
  view.innerHTML = `
    <div class="page-head">
      <div><h2>History &amp; Reports</h2><p class="muted">Review attendance, export reports and correct records.</p></div>
    </div>

    <section class="card filter-card">
      <div class="filter-grid">
        <label class="field"><span>Class</span><select id="hClass">
          <option value="">All classes</option>
        </select></label>
        <label class="field"><span>Subject</span><select id="hSubject">
          <option value="">All subjects</option>
        </select></label>
        <label class="field"><span>From</span><input type="date" id="hFrom" /></label>
        <label class="field"><span>To</span><input type="date" id="hTo" /></label>
        <div class="field field-actions">
          <button class="btn btn-primary" id="applyBtn">Apply</button>
          <button class="btn btn-ghost" id="resetBtn">Reset</button>
          <button class="btn btn-ghost" id="refreshBtn" title="Fetch the latest data from the server">Refresh</button>
          <button class="btn btn-ghost" id="exportBtn">Export CSV</button>
          <button class="btn btn-primary" id="pdfBtn" title="Open a printable report; choose Save as PDF">Download PDF</button>
        </div>
      </div>
    </section>

    <div id="reportArea">${loading('Loading report…')}</div>
    <div id="recordsArea"></div>`;

  const els = {
    cls: view.querySelector('#hClass'),
    sub: view.querySelector('#hSubject'),
    from: view.querySelector('#hFrom'),
    to: view.querySelector('#hTo'),
    report: view.querySelector('#reportArea'),
    records: view.querySelector('#recordsArea')
  };

  let assignments = [];
  let maps = { class: {}, subject: {} };
  let lastRecords = [];
  let initialized = false;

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

  function buildOptions(list) {
    const prevClass = els.cls.value;
    const prevSub = els.sub.value;
    maps = { class: {}, subject: {} };
    list.forEach((a) => {
      maps.class[a.classId] = a.className;
      maps.subject[a.subjectId] = a.subjectCode ? a.subjectCode + ' · ' + a.subjectName : a.subjectName;
    });
    const classes = uniqueOptions(list, 'classId', (a) => a.className || a.classId);
    const subjects = uniqueOptions(list, 'subjectId', (a) => a.subjectCode ? a.subjectCode + ' · ' + a.subjectName : a.subjectName);

    els.cls.innerHTML = '<option value="">All classes</option>' +
      classes.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('');
    els.sub.innerHTML = '<option value="">All subjects</option>' +
      subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
    if (classes.some((c) => c.id === prevClass)) els.cls.value = prevClass;
    if (subjects.some((s) => s.id === prevSub)) els.sub.value = prevSub;
  }

  function filterPayload() {
    return {
      classId: els.cls.value || undefined,
      subjectId: els.sub.value || undefined,
      from: els.from.value || undefined,
      to: els.to.value || undefined
    };
  }

  function load(force) {
    const filters = filterPayload();
    if (!force) {
      els.report.innerHTML = loading('Loading report…');
      els.records.innerHTML = loading('Loading records…');
    }
    return swrAll([
      { action: 'getAttendanceReport', payload: filters },
      { action: 'getAttendanceHistory', payload: filters }
    ], {
      ttl: TTL.REPORT,
      force: !!force,
      onData: ([report, history]) => {
        lastRecords = history.records || [];
        renderReport(report);
        renderRecords(lastRecords);
      },
      onError: (err) => {
        ctx.fail(err);
        els.report.innerHTML = '';
        els.records.innerHTML = '';
      }
    }).catch(() => null);
  }

  function renderReport(report) {
    const o = report.overall;
    els.report.innerHTML = `
      <section class="card">
        <div class="card-head"><h3>Attendance summary</h3></div>
        <div class="summary-grid">
          <div class="summary-tile tile-muted"><span class="summary-value">${o.total}</span><span class="summary-label">Records</span></div>
          <div class="summary-tile tile-present"><span class="summary-value">${o.present}</span><span class="summary-label">Present</span></div>
          <div class="summary-tile tile-absent"><span class="summary-value">${o.absent}</span><span class="summary-label">Absent</span></div>
          <div class="summary-tile tile-late"><span class="summary-value">${o.late}</span><span class="summary-label">Late</span></div>
          <div class="summary-tile tile-excused"><span class="summary-value">${o.excused}</span><span class="summary-label">Excused</span></div>
          <div class="summary-tile tile-rate"><span class="summary-value">${pct(o.rate)}</span><span class="summary-label">Rate</span></div>
        </div>
        ${report.rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Subject</th><th>Class</th><th>Records</th><th>Present</th><th>Absent</th><th>Late</th><th>Excused</th><th>Rate</th></tr></thead>
            <tbody>
              ${report.rows.map((r) => `
                <tr>
                  <td>${esc(r.subjectName)}</td><td>${esc(r.className)}</td><td>${r.total}</td>
                  <td>${r.present}</td><td>${r.absent}</td><td>${r.late}</td><td>${r.excused}</td>
                  <td><span class="rate ${rateClass(r.rate)}">${pct(r.rate)}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : emptyState('No attendance data for these filters.')}
      </section>`;
  }

  function renderRecords(records) {
    if (!records.length) {
      els.records.innerHTML = `<section class="card">${emptyState('No records found.', 'Try adjusting the filters.')}</section>`;
      return;
    }
    els.records.innerHTML = `
      <section class="card">
        <div class="card-head"><h3>Attendance records <span class="muted small">(${records.length})</span></h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Student</th><th>Subject</th><th>Class</th><th>Session</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${records.map((r) => `
                <tr>
                  <td>${esc(formatDate(r.attendanceDate))}</td>
                  <td><span class="strong">${esc(r.studentName)}</span><br><span class="muted small">${esc(r.studentCode)}</span></td>
                  <td>${esc(r.subjectName)}</td>
                  <td>${esc(r.className)}</td>
                  <td>${esc(r.session)}</td>
                  <td>${statusBadge(r.status)}</td>
                  <td class="row-actions">
                    <button class="btn btn-sm btn-ghost" data-edit="${esc(r.attendanceId)}">Edit</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>`;

    els.records.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-edit');
        const rec = records.find((r) => r.attendanceId === id);
        openEdit(rec);
      });
    });
  }

  function openEdit(rec) {
    const m = modal({
      title: 'Correct attendance',
      body: `
        <p class="muted small">${esc(rec.studentName)} · ${esc(rec.subjectName)} · ${esc(formatDate(rec.attendanceDate))}</p>
        <label class="field"><span>Status</span>
          <select id="editStatus">${STATUSES.map((s) => `<option ${s === rec.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        </label>
        <label class="field"><span>Notes</span><input id="editNotes" type="text" value="${esc(rec.notes || '')}" /></label>
        <label class="field"><span>Reason for change</span><input id="editReason" type="text" placeholder="Required for the audit log" /></label>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="cancelEdit">Cancel</button>
          <button class="btn btn-primary" id="saveEdit">Save correction</button>
        </div>`
    });
    m.body.querySelector('#cancelEdit').addEventListener('click', m.close);
    m.body.querySelector('#saveEdit').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await api.updateAttendance({
          attendanceId: rec.attendanceId,
          status: m.body.querySelector('#editStatus').value,
          notes: m.body.querySelector('#editNotes').value,
          reason: m.body.querySelector('#editReason').value
        });
        m.close();
        toast('Attendance corrected.', 'success');
        invalidateCache(['getAttendanceReport', 'getAttendanceHistory', 'getAttendanceSheet', 'getDashboard', 'getStudentAttendance']);
        load();
      } catch (err) {
        btn.disabled = false;
        ctx.fail(err);
      }
    });
  }

  function exportCsv() {
    if (!lastRecords.length) { toast('Nothing to export.', 'error'); return; }
    downloadCSV(
      'attendance-report.csv',
      ['Date', 'Student Code', 'Student', 'Subject', 'Class', 'Session', 'Status', 'Notes'],
      lastRecords.map((r) => [r.attendanceDate, r.studentCode, r.studentName, r.subjectName, r.className, r.session, r.status, r.notes || ''])
    );
    toast('Report exported.', 'success');
  }

  function downloadPdf() {
    if (!lastRecords.length) { toast('Nothing to export.', 'error'); return; }
    const sample = assignments.find((a) => !els.cls.value || a.classId === els.cls.value);
    printRecordsReport({
      records: lastRecords,
      assignments,
      faculty: CONFIG.FACULTY_NAME,
      major: sample && sample.majorName ? sample.majorName : '—'
    });
  }

  view.querySelector('#applyBtn').addEventListener('click', () => load());
  view.querySelector('#resetBtn').addEventListener('click', () => {
    els.cls.value = ''; els.sub.value = ''; els.from.value = ''; els.to.value = '';
    load();
  });
  view.querySelector('#refreshBtn').addEventListener('click', () => load(true));
  view.querySelector('#exportBtn').addEventListener('click', exportCsv);
  view.querySelector('#pdfBtn').addEventListener('click', downloadPdf);

  const cached = readCache('getAssignments', {});
  if (cached) {
    assignments = cached.data;
    buildOptions(assignments);
    initialized = true;
    load();
  }

  swr('getAssignments', {}, {
    ttl: TTL.STATIC,
    onData: (list) => {
      if (initialized) return;
      initialized = true;
      assignments = list;
      buildOptions(list);
      load();
    },
    onError: (err) => {
      if (!initialized) {
        ctx.fail(err);
        els.report.innerHTML = '';
      }
    }
  }).catch(() => null);

  return Promise.resolve();
}

function rateClass(rate) {
  if (rate >= 85) return 'good';
  if (rate >= 60) return 'warn';
  return 'bad';
}
