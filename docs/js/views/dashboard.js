/**
 * views/dashboard.js
 */
import { swr, TTL } from '../cache.js';
import { esc, pct, statusBadge, formatDate, loading, emptyState } from '../ui.js';

export function render(view, ctx) {
  view.innerHTML = loading('Loading dashboard…');
  let painted = false;

  function paint(d) {
    painted = true;
    const c = d.counts;
    const t = d.today.summary;

    const statCards = [
      { label: 'Students', value: c.students, tone: 'blue' },
      { label: 'Majors', value: c.majors, tone: 'indigo' },
      { label: 'Subjects', value: c.subjects, tone: 'teal' },
      { label: 'Lecturers', value: c.lecturers, tone: 'amber' },
      { label: 'Classes', value: c.classes, tone: 'rose' },
      { label: 'Assignments', value: c.assignments, tone: 'slate' }
    ];

    view.innerHTML = `
      <div class="page-head">
        <div>
          <h2>Welcome, ${esc(d.fullName)}</h2>
          <p class="muted">Here is the attendance overview${d.role === 'Lecturer' ? ' for your classes' : ''}.</p>
        </div>
        <div class="date-chip">${esc(formatDate(d.today.date))}</div>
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
            <span class="muted small">${t.total} record(s) · ${d.today.sessionsMarked} session(s)</span>
          </div>
          <div class="summary-grid">
            ${summaryTile('Present', t.present, 'present')}
            ${summaryTile('Absent', t.absent, 'absent')}
            ${summaryTile('Late', t.late, 'late')}
            ${summaryTile('Excused', t.excused, 'excused')}
          </div>
          <div class="progress-track" title="Attendance rate today">
            <div class="progress-fill" style="width:${t.rate}%"></div>
          </div>
          <p class="muted small">Attendance rate today: <strong>${pct(t.rate)}</strong> (Present + Late / Total)</p>
        </section>

        <section class="card">
          <div class="card-head"><h3>Attendance by subject</h3></div>
          ${d.attendanceBySubject.length ? `
            <div class="bar-list">
              ${d.attendanceBySubject.map((s) => `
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
            </div>` : emptyState('No attendance data yet.')}
        </section>
      </div>

      <section class="card">
        <div class="card-head"><h3>Recent attendance records</h3></div>
        ${d.recentRecords.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr>
                <th>Date</th><th>Student</th><th>Subject</th><th>Class</th><th>Status</th><th>Session</th>
              </tr></thead>
              <tbody>
                ${d.recentRecords.map((r) => `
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
          </div>` : emptyState('No attendance recorded yet.', 'Head to "Mark Attendance" to get started.')}
      </section>`;
  }

  return swr('getDashboard', {}, {
    ttl: TTL.DASHBOARD,
    onData: paint,
    onError: (err) => {
      if (painted) return;
      ctx.fail(err);
      view.innerHTML = `<div class="empty-state"><p>Unable to load the dashboard.</p><small>Check your connection and try again.</small></div>`;
    }
  }).catch(() => null);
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
