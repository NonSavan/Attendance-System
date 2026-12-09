/**
 * views/myAttendance.js
 * Student self-service attendance view (read-only).
 */
import { swr, TTL } from '../cache.js';
import { esc, pct, statusBadge, formatDate, loading, emptyState } from '../ui.js';

export function render(view, ctx) {
  view.innerHTML = loading('Loading your attendance…');
  let painted = false;

  function paint(data) {
    painted = true;
    const s = data.student;
    const o = data.overall;

    view.innerHTML = `
      <div class="page-head">
        <div>
          <h2>${esc(s.fullName)}</h2>
          <p class="muted">${esc(s.studentCode)} · ${esc(s.className)}</p>
        </div>
        <div class="date-chip">Attendance overview</div>
      </div>

      <section class="stat-grid">
        <div class="stat-card tone-blue"><span class="stat-label">Overall rate</span><span class="stat-value">${pct(o.rate)}</span></div>
        <div class="stat-card tone-teal"><span class="stat-label">Present</span><span class="stat-value">${o.present}</span></div>
        <div class="stat-card tone-rose"><span class="stat-label">Absent</span><span class="stat-value">${o.absent}</span></div>
        <div class="stat-card tone-amber"><span class="stat-label">Late</span><span class="stat-value">${o.late}</span></div>
        <div class="stat-card tone-indigo"><span class="stat-label">Excused</span><span class="stat-value">${o.excused}</span></div>
        <div class="stat-card tone-slate"><span class="stat-label">Records</span><span class="stat-value">${o.total}</span></div>
      </section>

      <section class="card">
        <div class="card-head"><h3>Attendance by subject</h3></div>
        ${data.subjects.length ? `
          <div class="bar-list">
            ${data.subjects.map((r) => `
              <div class="bar-row">
                <div class="bar-meta">
                  <span class="bar-name">${esc(r.subjectName)}</span>
                  <span class="bar-value">${pct(r.rate)}</span>
                </div>
                <div class="bar-track"><div class="bar-fill ${rateClass(r.rate)}" style="width:${r.rate}%"></div></div>
                <span class="bar-sub">${esc(r.subjectCode)} · ${r.present} present · ${r.absent} absent · ${r.late} late · ${r.excused} excused</span>
              </div>`).join('')}
          </div>` : emptyState('No attendance recorded yet.')}
      </section>

      <section class="card">
        <div class="card-head"><h3>Attendance history</h3></div>
        ${data.history.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Date</th><th>Subject</th><th>Session</th><th>Status</th><th>Notes</th></tr></thead>
              <tbody>
                ${data.history.map((r) => `
                  <tr>
                    <td>${esc(formatDate(r.attendanceDate))}</td>
                    <td>${esc(r.subjectName)}</td>
                    <td>${esc(r.session)}</td>
                    <td>${statusBadge(r.status)}</td>
                    <td class="muted">${esc(r.notes || '—')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : emptyState('No attendance history yet.')}
      </section>`;
  }

  return swr('getStudentAttendance', {}, {
    ttl: TTL.STUDENT,
    onData: paint,
    onError: (err) => {
      if (painted) return;
      ctx.fail(err);
      view.innerHTML = `<div class="empty-state"><p>Unable to load your attendance.</p></div>`;
    }
  }).catch(() => null);
}

function rateClass(rate) {
  if (rate >= 85) return 'good';
  if (rate >= 60) return 'warn';
  return 'bad';
}
