/**
 * views/history.js
 * Attendance history, per-subject report and corrections with audit trail.
 * The page paints immediately with zeroed placeholders, then fills in as the
 * server responds. Records are paginated 22 at a time on the server.
 */
import { api } from '../api.js';
import { swr, readCache, invalidateCache, TTL } from '../cache.js';
import { esc, toast, loading, emptyState, statusBadge, formatDate, pct, downloadCSV, modal } from '../ui.js';
import { printRecordsReport } from '../report.js';
import { CONFIG } from '../config.js';

const STATUSES = ['Present', 'Absent', 'Late', 'Excused'];
const PAGE_SIZE = 22;
const ZERO_OVERALL = { total: 0, present: 0, absent: 0, late: 0, excused: 0, rate: 0 };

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

    <div id="reportArea"></div>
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
  let reportSeq = 0;
  let recordsSeq = 0;
  const state = {
    records: [],
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 1,
    loading: true,
    pendingPage: 1
  };
  const reportState = { page: 1 };
  let reportData = null;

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

  function renderReport(report, isLoading) {
    reportData = report;
    const o = report && report.overall ? report.overall : ZERO_OVERALL;
    const allRows = report && Array.isArray(report.rows) ? report.rows : [];
    const totalRows = allRows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
    reportState.page = Math.min(Math.max(1, reportState.page), totalPages);
    const start = (reportState.page - 1) * PAGE_SIZE;
    const rows = allRows.slice(start, start + PAGE_SIZE);
    const from = totalRows ? start + 1 : 0;
    const to = Math.min(totalRows, start + PAGE_SIZE);

    els.report.innerHTML = `
      <section class="card">
        <div class="card-head">
          <h3>Attendance summary</h3>
          ${isLoading ? '<span class="muted small">Loading…</span>' : ''}
        </div>
        <div class="summary-grid">
          <div class="summary-tile tile-muted"><span class="summary-value">${o.total}</span><span class="summary-label">Records</span></div>
          <div class="summary-tile tile-present"><span class="summary-value">${o.present}</span><span class="summary-label">Present</span></div>
          <div class="summary-tile tile-absent"><span class="summary-value">${o.absent}</span><span class="summary-label">Absent</span></div>
          <div class="summary-tile tile-late"><span class="summary-value">${o.late}</span><span class="summary-label">Late</span></div>
          <div class="summary-tile tile-excused"><span class="summary-value">${o.excused}</span><span class="summary-label">Excused</span></div>
          <div class="summary-tile tile-rate"><span class="summary-value">${pct(o.rate)}</span><span class="summary-label">Rate</span></div>
        </div>
        ${rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Subject</th><th>Class</th><th>Generation</th><th>Records</th><th>Present</th><th>Absent</th><th>Late</th><th>Excused</th><th>Rate</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td>${esc(r.subjectName)}</td><td>${esc(r.className)}</td><td>${esc(r.yearLabel || '—')}</td><td>${r.total}</td>
                  <td>${r.present}</td><td>${r.absent}</td><td>${r.late}</td><td>${r.excused}</td>
                  <td><span class="rate ${rateClass(r.rate)}">${pct(r.rate)}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${totalRows > PAGE_SIZE ? `
        <div class="pager">
          <span class="muted small">Showing ${from}–${to} of ${totalRows} · Page ${reportState.page} of ${totalPages}</span>
          <div class="pager-btns">
            <button class="page-btn" data-report-page="prev" title="Previous page" aria-label="Previous page" ${reportState.page <= 1 ? 'disabled' : ''}>&lt;</button>
            <button class="page-btn" data-report-page="next" title="Next page" aria-label="Next page" ${reportState.page >= totalPages ? 'disabled' : ''}>&gt;</button>
          </div>
        </div>` : ''}` : (isLoading ? loading('Loading summary…') : emptyState('No attendance data for these filters.'))}
      </section>`;

    els.report.querySelectorAll('[data-report-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = btn.getAttribute('data-report-page');
        reportState.page = Math.min(totalPages, Math.max(1, reportState.page + (dir === 'next' ? 1 : -1)));
        renderReport(reportData, false);
      });
    });
  }

  function loadReport(force) {
    const seq = ++reportSeq;
    reportState.page = 1;
    const payload = filterPayload();
    swr('getAttendanceReport', payload, {
      ttl: TTL.REPORT,
      force: !!force,
      onData: (data, meta) => {
        if (seq !== reportSeq) return;
        renderReport(data, !!(meta && meta.fromCache));
      },
      onBackgroundError: () => {},
      onError: (err) => {
        if (seq !== reportSeq) return;
        renderReport(null, false);
        ctx.fail(err);
      }
    }).then(() => {
      if (seq !== reportSeq) return;
      renderReport(getReportNow(payload), false);
    }).catch(() => null);
  }

  function getReportNow(payload) {
    const cached = readCache('getAttendanceReport', payload);
    return cached ? cached.data : null;
  }

  function applyHistory(data, fromCache, requestedPage) {
    let records = data && Array.isArray(data.records) ? data.records : [];
    const total = data && data.total !== undefined && data.total !== null ? Number(data.total) : records.length;
    const pageSize = data && Number(data.pageSize) > 0 ? Number(data.pageSize) : PAGE_SIZE;
    const totalPages = Math.max(1, data && Number(data.totalPages) > 0 ? Number(data.totalPages) : Math.ceil(total / pageSize));
    const hasPageMeta = !!(data && Number(data.page) > 0);
    const page = Math.min(Math.max(1, hasPageMeta ? Number(data.page) : (requestedPage || 1)), totalPages);

    // Compatibility: an older backend returns every record regardless of the
    // page parameters. Slice it here so pagination still works while the new
    // Apps Script version is being deployed.
    if (!hasPageMeta && records.length > pageSize) {
      records = records.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);
    }

    state.records = records;
    state.total = total;
    state.pageSize = pageSize;
    state.totalPages = totalPages;
    state.page = page;
    state.loading = !!fromCache;
    renderRecords();
  }

  function renderRecords() {
    const from = state.total ? (state.page - 1) * state.pageSize + 1 : 0;
    const to = Math.min(state.total, state.page * state.pageSize);
    const pending = state.loading && state.pendingPage && state.pendingPage !== state.page
      ? ' · loading page ' + state.pendingPage + '…' : '';
    const pageInfo = state.total
      ? 'Showing ' + from + '–' + to + ' of ' + state.total + ' · Page ' + state.page + ' of ' + state.totalPages + pending
      : 'Page ' + state.page + ' of ' + state.totalPages + ' · 0 records' + pending;

    els.records.innerHTML = `
      <section class="card">
        <div class="card-head">
          <h3>Attendance records <span class="muted small">(${state.total})</span></h3>
          ${state.loading ? '<span class="muted small">Loading…</span>' : ''}
        </div>
        ${state.records.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Student</th><th>Subject</th><th>Class</th><th>Session</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${state.records.map((r) => `
                <tr>
                  <td>${esc(formatDate(r.attendanceDate))}</td>
                  <td><span class="strong">${esc(r.studentName)}</span><br><span class="muted small">${esc(r.studentCode)}</span></td>
                  <td>${esc(r.subjectName)}</td>
                  <td>${esc(r.className)}</td>
                  <td>${esc(r.session)}</td>
                  <td>${statusBadge(r.status)}${Number(r.lateMinutes) > 0 ? `<br><span class="muted small">${Number(r.lateMinutes)} min late</span>` : ''}</td>
                  <td class="row-actions">
                    <button class="btn btn-sm btn-ghost" data-edit="${esc(r.attendanceId)}">Edit</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : (state.loading ? loading('Loading records…') : emptyState('No records found.', 'Try adjusting the filters.'))}
        <div class="pager">
          <span class="muted small" id="pageInfo">${pageInfo}</span>
          <div class="pager-btns">
            <button class="page-btn" id="prevPage" title="Previous page" aria-label="Previous page" ${state.loading || state.page <= 1 ? 'disabled' : ''}>&lt;</button>
            <button class="page-btn" id="nextPage" title="Next page" aria-label="Next page" ${state.loading || state.page >= state.totalPages ? 'disabled' : ''}>&gt;</button>
          </div>
        </div>
      </section>`;

    els.records.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-edit');
        const rec = state.records.find((r) => r.attendanceId === id);
        openEdit(rec);
      });
    });
    const prev = els.records.querySelector('#prevPage');
    const next = els.records.querySelector('#nextPage');
    if (prev) prev.addEventListener('click', () => loadRecords(state.page - 1));
    if (next) next.addEventListener('click', () => loadRecords(state.page + 1));
  }

  function loadRecords(page, force) {
    if (page < 1) return;
    const seq = ++recordsSeq;
    const payload = Object.assign(filterPayload(), { page: page, pageSize: PAGE_SIZE });
    state.loading = true;
    state.pendingPage = page;
    renderRecords();

    swr('getAttendanceHistory', payload, {
      ttl: TTL.REPORT,
      force: !!force,
      onData: (data, meta) => {
        if (seq !== recordsSeq) return;
        applyHistory(data, !!(meta && meta.fromCache), page);
      },
      onBackgroundError: () => {},
      onError: (err) => {
        if (seq !== recordsSeq) return;
        state.loading = false;
        state.pendingPage = 0;
        renderRecords();
        ctx.fail(err);
      }
    }).then(() => {
      if (seq !== recordsSeq) return;
      state.loading = false;
      state.pendingPage = 0;
      renderRecords();
    }).catch(() => null);
  }

  function openEdit(rec) {
    if (!rec) return;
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
        loadReport(true);
        loadRecords(state.page, true);
      } catch (err) {
        btn.disabled = false;
        ctx.fail(err);
      }
    });
  }

  async function fetchAllRecords() {
    const data = await api.getAttendanceHistory(Object.assign(filterPayload(), { all: true }));
    return data && Array.isArray(data.records) ? data.records : [];
  }

  async function exportCsv() {
    const btn = view.querySelector('#exportBtn');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Exporting…';
    try {
      const records = await fetchAllRecords();
      if (!records.length) { toast('Nothing to export.', 'error'); return; }
      downloadCSV(
        'attendance-report.csv',
        ['Date', 'Student Code', 'Student', 'Subject', 'Class', 'Session', 'Status', 'Late Minutes', 'Notes'],
        records.map((r) => [r.attendanceDate, r.studentCode, r.studentName, r.subjectName, r.className, r.session, r.status, Number(r.lateMinutes) || 0, r.notes || ''])
      );
      toast('Report exported.', 'success');
    } catch (err) {
      ctx.fail(err);
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  async function downloadPdf() {
    const btn = view.querySelector('#pdfBtn');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Preparing…';
    try {
      const records = await fetchAllRecords();
      if (!records.length) { toast('Nothing to export.', 'error'); return; }
      const sample = assignments.find((a) => !els.cls.value || a.classId === els.cls.value);
      printRecordsReport({
        records,
        assignments,
        faculty: CONFIG.FACULTY_NAME,
        major: sample && sample.majorName ? sample.majorName : '—',
        yearLabel: sample && sample.yearLabel ? sample.yearLabel : ''
      });
    } catch (err) {
      ctx.fail(err);
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  view.querySelector('#applyBtn').addEventListener('click', () => {
    loadReport(true);
    loadRecords(1, true);
  });
  view.querySelector('#resetBtn').addEventListener('click', () => {
    els.cls.value = ''; els.sub.value = ''; els.from.value = ''; els.to.value = '';
    loadReport(true);
    loadRecords(1, true);
  });
  view.querySelector('#refreshBtn').addEventListener('click', () => {
    loadReport(true);
    loadRecords(state.page, true);
  });
  view.querySelector('#exportBtn').addEventListener('click', exportCsv);
  view.querySelector('#pdfBtn').addEventListener('click', downloadPdf);

  const cachedAssignments = readCache('getAssignments', {});
  if (cachedAssignments) {
    assignments = cachedAssignments.data || [];
    buildOptions(assignments);
  }

  renderReport(null, true);
  renderRecords();

  loadReport();
  loadRecords(1);

  swr('getAssignments', {}, {
    ttl: TTL.STATIC,
    onData: (list) => {
      assignments = list || [];
      buildOptions(assignments);
    },
    onError: () => {},
    onBackgroundError: () => {}
  }).catch(() => null);

  return Promise.resolve();
}

function rateClass(rate) {
  if (rate >= 85) return 'good';
  if (rate >= 60) return 'warn';
  return 'bad';
}
