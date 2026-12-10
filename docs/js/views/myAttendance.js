/**
 * views/myAttendance.js
 * Student self-service attendance view (read-only). Paints immediately with
 * zeroed values and fills in when the server responds.
 */
import { swr, TTL } from '../cache.js';
import { esc, pct, statusBadge, formatDate, loading, emptyState } from '../ui.js';

const ZERO = { total: 0, present: 0, absent: 0, late: 0, excused: 0, rate: 0 };

export function render(view, ctx) {
  let painted = false;

  function paint(data) {
    painted = true;
    view.innerHTML = attendanceHtml(data, ctx);
  }

  view.innerHTML = attendanceHtml(null, ctx);

  return swr('getStudentAttendance', {}, {
    ttl: TTL.STUDENT,
    onData: paint,
    onError: (err) => {
      if (painted) return;
      ctx.fail(err);
      // Keep the zeroed layout visible; the page is still navigable.
    }
  }).catch(() => null);
}

function attendanceHtml(data, ctx) {
  const loadingData = !data;
  const s = (data && data.student) || {
    fullName: ctx.user.fullName || ctx.user.username || '',
    studentCode: ctx.user.username || '',
    className: ''
  };
  const o = (data && data.overall) || ZERO;
  const subjects = (data && data.subjects) || [];
  const history = (data && data.history) || [];

  return `
    <div class="page-head">
      <div>
        <h2>${esc(s.fullName)}</h2>
        <p class="muted">${esc(s.studentCode || '—')}${s.className ? ' · ' + esc(s.className) : ''}</p>
      </div>
      <div class="date-chip">Attendance overview</div>
    </div>

    <section class="stat-grid">
      <div class="stat-card tone-blue"><span class="stat-label">Overall rate</span><span class="stat-value">${pct(o.rate || 0)}</span></div>
      <div class="stat-card tone-teal"><span class="stat-label">Present</span><span class="stat-value">${o.present || 0}</span></div>
      <div class="stat-card tone-rose"><span class="stat-label">Absent</span><span class="stat-value">${o.absent || 0}</span></div>
      <div class="stat-card tone-amber"><span class="stat-label">Late</span><span class="stat-value">${o.late || 0}</span></div>
      <div class="stat-card tone-indigo"><span class="stat-label">Excused</span><span class="stat-value">${o.excused || 0}</span></div>
      <div class="stat-card tone-slate"><span class="stat-label">Records</span><span class="stat-value">${o.total || 0}</span></div>
    </section>

    <section class="card">
      <div class="card-head"><h3>Attendance by subject</h3></div>
      ${subjects.length ? `
        <div class="bar-list">
          ${subjects.map((r) => `
            <div class="bar-row">
              <div class="bar-meta">
                <span class="bar-name">${esc(r.subjectName)}</span>
                <span class="bar-value">${pct(r.rate)}</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${rateClass(r.rate)}" style="width:${r.rate}%"></div></div>
              <span class="bar-sub">${esc(r.subjectCode)} · ${r.present} present · ${r.absent} absent · ${r.late} late · ${r.excused} excused</span>
            </div>`).join('')}
        </div>` : (loadingData ? loading('Loading subjects…') : emptyState('No attendance recorded yet.'))}
    </section>

    <section class="card">
      <div class="card-head"><h3>Attendance history</h3></div>
      ${history.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Subject</th><th>Session</th><th>Status</th><th>Notes</th></tr></thead>
            <tbody>
              ${history.map((r) => `
                <tr>
                  <td>${esc(formatDate(r.attendanceDate))}</td>
                  <td>${esc(r.subjectName)}</td>
                  <td>${esc(r.session)}</td>
                  <td>${statusBadge(r.status)}${Number(r.lateMinutes) > 0 ? `<br><span class="muted small">${Number(r.lateMinutes)} min late</span>` : ''}</td>
                  <td class="muted">${esc(r.notes || '—')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : (loadingData ? loading('Loading history…') : emptyState('No attendance history yet.'))}
    </section>`;
}

function rateClass(rate) {
  if (rate >= 85) return 'good';
  if (rate >= 60) return 'warn';
  return 'bad';
}
