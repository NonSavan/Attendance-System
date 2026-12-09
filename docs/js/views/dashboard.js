/**
 * views/dashboard.js
 * The dashboard shell is painted immediately with zeroed values. Real data
 * replaces it as soon as the cached or server response is available.
 */
import { swr, TTL } from '../cache.js';
import { esc, pct, statusBadge, formatDate, todayStr, loading, emptyState } from '../ui.js';

const ZERO_TODAY = { total: 0, present: 0, absent: 0, late: 0, excused: 0, rate: 0 };

export function render(view, ctx) {
  let painted = false;

  function paint(d) {
    painted = true;
    view.innerHTML = dashboardHtml(d, ctx);
  }

  view.innerHTML = dashboardHtml(null, ctx);

  return swr('getDashboard', {}, {
    ttl: TTL.DASHBOARD,
    onData: paint,
    onError: (err) => {
      if (painted) return;
      ctx.fail(err);
      // Keep the zeroed dashboard visible instead of replacing it with a
      // full-page error; the user can still see the layout and navigate.
    }
  }).catch(() => null);
}

function dashboardHtml(d, ctx) {
  const loadingData = !d;
  const c = (d && d.counts) || {};
  const t = (d && d.today && d.today.summary) || ZERO_TODAY;
  const sessionsMarked = (d && d.today && d.today.sessionsMarked) || 0;
  const date = (d && d.today && d.today.date) || todayStr();
  const fullName = (d && d.fullName) || ctx.user.fullName || ctx.user.username || '';
  const role = (d && d.role) || ctx.role;
  const subjects = (d && d.attendanceBySubject) || [];
  const recent = (d && d.recentRecords) || [];

  const statCards = [
    { label: 'Students', value: c.students || 0, tone: 'blue' },
    { label: 'Majors', value: c.majors || 0, tone: 'indigo' },
    { label: 'Subjects', value: c.subjects || 0, tone: 'teal' },
    { label: 'Lecturers', value: c.lecturers || 0, tone: 'amber' },
    { label: 'Classes', value: c.classes || 0, tone: 'rose' },
    { label: 'Assignments', value: c.assignments || 0, tone: 'slate' }
  ];

  return `
    <div class="page-head">
      <div>
        <h2>Welcome, ${esc(fullName)}</h2>
        <p class="muted">Here is the attendance overview${role === 'Lecturer' ? ' for your classes' : ''}.</p>
      </div>
      <div class="date-chip">${esc(formatDate(date))}</div>
    </div>

    <section class="stat-grid">
      ${statCards.map((s) => `
        <div class="stat-card tone-${s.tone}">
          <span class="stat-label">${esc(s.label)}</span>
          <span class="stat-value">${s.value}</span>
        </div>`).join('')}
    </section>

    <div class="two-col">
      <section class="card">
        <div class="card-head">
          <h3>Today's attendance</h3>
          <span class="muted small">${t.total || 0} record(s) · ${sessionsMarked} session(s)</span>
        </div>
        <div class="summary-grid">
          ${summaryTile('Present', t.present || 0, 'present')}
          ${summaryTile('Absent', t.absent || 0, 'absent')}
          ${summaryTile('Late', t.late || 0, 'late')}
          ${summaryTile('Excused', t.excused || 0, 'excused')}
        </div>
        <div class="progress-track" title="Attendance rate today">
          <div class="progress-fill" style="width:${t.rate || 0}%"></div>
        </div>
        <p class="muted small">Attendance rate today: <strong>${pct(t.rate || 0)}</strong> (Present + Late / Total)</p>
      </section>

      <section class="card">
        <div class="card-head"><h3>Attendance by subject</h3></div>
        ${subjects.length ? `
          <div class="bar-list">
            ${subjects.map((s) => `
              <div class="bar-row">
                <div class="bar-meta">
                  <span class="bar-name" title="${esc(s.subjectName)}">${esc(s.subjectName)}</span>
                  <span class="bar-value">${pct(s.rate)}</span>
                </div>
                <div class="bar-track">
                  <div class="bar-fill ${rateClass(s.rate)}" style="width:${s.rate}%"></div>
                </div>
                <span class="bar-sub">${esc(s.className)} · ${s.attended}/${s.total}</span>
              </div>`).join('')}
          </div>` : (loadingData ? loading('Loading subjects…') : emptyState('No attendance data yet.'))}
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h3>Recent attendance records</h3></div>
      ${recent.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>
              <th>Date</th><th>Student</th><th>Subject</th><th>Class</th><th>Status</th><th>Session</th>
            </tr></thead>
            <tbody>
              ${recent.map((r) => `
                <tr>
                  <td>${esc(formatDate(r.attendanceDate))}</td>
                  <td><span class="strong">${esc(r.studentName)}</span><br><span class="muted small">${esc(r.studentCode)}</span></td>
                  <td>${esc(r.subjectName)}</td>
                  <td>${esc(r.className)}</td>
                  <td>${statusBadge(r.status)}</td>
                  <td>${esc(r.session)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : (loadingData ? loading('Loading recent records…') : emptyState('No attendance recorded yet.', 'Head to "Mark Attendance" to get started.'))}
    </section>`;
}

function summaryTile(label, value, cls) {
  return `<div class="summary-tile tile-${cls}">
      <span class="summary-value">${value}</span>
      <span class="summary-label">${esc(label)}</span>
    </div>`;
}

function rateClass(rate) {
  if (rate >= 85) return 'good';
  if (rate >= 60) return 'warn';
  return 'bad';
}
