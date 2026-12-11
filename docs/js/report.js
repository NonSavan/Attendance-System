/**
 * report.js
 * Builds a printable Khmer attendance report in a new window and opens the
 * browser print dialog, where "Save as PDF" produces a downloadable PDF.
 * No external libraries or backend round-trips are required.
 */
import { CONFIG } from './config.js';
import { esc } from './ui.js';

const TITLE = 'របាយការណ៍វត្តមានសិស្ស';
const DEFAULT_EVENING_SCHEDULE = 'Mon–Fri 5:30 PM – 8:30 PM';

const STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=Battambang:wght@400;700&family=Noto+Sans+Khmer:wght@400;500;700&display=swap');

  @page { size: A4 portrait; margin: 12mm 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: 'Noto Sans Khmer', 'Battambang', 'Khmer OS Battambang', 'Khmer UI', 'Leelawadee UI', 'Segoe UI', Tahoma, sans-serif;
    color: #111827; background: #f3f5f9;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }

  .toolbar {
    position: sticky; top: 0; z-index: 9;
    display: flex; align-items: center; justify-content: center; gap: 14px;
    padding: 12px; background: #eef2f8; border-bottom: 1px solid #d7deeb;
  }
  .toolbar button {
    font-family: inherit; font-size: 14px; font-weight: 700; padding: 10px 18px;
    border-radius: 8px; border: 1px solid #1e3a5f; background: #1e3a5f; color: #fff; cursor: pointer;
  }
  .toolbar .ghost { background: #fff; color: #1e3a5f; }
  .toolbar .hint { font-size: 12.5px; color: #475569; }

  .sheet {
    width: 186mm; max-width: 100%; margin: 18px auto 26px;
    padding: 12mm 12mm 14mm; background: #fff;
    box-shadow: 0 2px 14px rgba(15, 23, 42, .1);
  }
  .sheet + .sheet { margin-top: 12px; }

  .rpt-title {
    margin: 0 0 4px; font-size: 20px; line-height: 1.45; font-weight: 700; color: #111827;
  }
  .rpt-title .rpt-sched { font-weight: 700; }
  .rpt-sub {
    margin: 0 0 8px; font-size: 14px; line-height: 1.6; color: #374151;
  }
  .rpt-sub b { color: #111827; font-weight: 700; }
  .rpt-sub .sep { color: #9ca3af; padding: 0 7px; }

  .rpt-meta {
    display: flex; align-items: baseline; justify-content: space-between; gap: 20px;
    font-size: 13.5px; line-height: 1.6; color: #4b5563;
  }
  .rpt-meta b { color: #111827; font-weight: 700; }
  .rpt-summary { text-align: right; white-space: nowrap; }
  .rpt-summary .sep { color: #9ca3af; padding: 0 7px; }

  .rpt-rule { border: 0; border-top: 1.6px solid #374151; margin: 10px 0 12px; }

  table.rpt-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.rpt-table thead { display: table-header-group; }
  table.rpt-table th,
  table.rpt-table td { border: 1px solid #cfd5e2; vertical-align: middle; }
  table.rpt-table th {
    background: #eef0f7; color: #111827; font-size: 13px; font-weight: 700;
    padding: 11px 10px; text-align: left; line-height: 1.5;
  }
  table.rpt-table td {
    padding: 8px 10px; font-size: 12.8px; line-height: 1.6;
    height: 36px; background: #fff; word-break: break-word;
  }
  table.rpt-table .c { text-align: center; }
  table.rpt-table td.name { font-weight: 600; }
  table.rpt-table td.status { font-weight: 700; }
  table.rpt-table tr { page-break-inside: avoid; }

  @media print {
    body { background: #fff; }
    .toolbar { display: none !important; }
    .sheet { width: auto; margin: 0; padding: 0; box-shadow: none; }
    .sheet + .sheet { page-break-before: always; margin-top: 0; }
  }
`;

function isEvening(session) {
  return /evening/i.test(String(session || ''));
}

/**
 * Human schedule shown in the title. Evening sessions use the fixed class
 * schedule; other sessions fall back to their own name.
 */
function scheduleFor(session) {
  const s = String(session || '').trim();
  if (isEvening(s)) return CONFIG.EVENING_SCHEDULE || DEFAULT_EVENING_SCHEDULE;
  if (!s || /^regular$/i.test(s)) return '';
  return s;
}

function statusLabel(status, lateMinutes) {
  switch (String(status || '').toLowerCase()) {
    case 'present': return 'Check-In';
    case 'late': {
      const mins = Number(lateMinutes) || 0;
      return mins > 0 ? 'Late (' + mins + ' min)' : 'Late';
    }
    case 'absent': return 'Absent';
    case 'excused': return 'Excused';
    default: return '-';
  }
}

function timeOf(value) {
  if (!value) return NaN;
  const s = String(value);
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0);
  const d = new Date(s);
  if (isNaN(d.getTime())) return NaN;
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
}

function formatTime(value) {
  if (!value) return '-';
  const p = (n) => String(n).padStart(2, '0');
  const m = String(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) return p(m[1]) + ':' + p(m[2]) + ':' + p(m[3] || '00');
  const d = new Date(value);
  if (!isNaN(d.getTime())) {
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  return '-';
}

function isoDate(value) {
  if (!value) return '';
  const m = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : String(value);
}

function isAttended(status) {
  return /^(present|late)$/i.test(String(status || ''));
}

function sortStudents(students) {
  return students.slice().sort((a, b) => {
    const ta = isAttended(a.status) ? timeOf(a.checkInAt) : NaN;
    const tb = isAttended(b.status) ? timeOf(b.checkInAt) : NaN;
    const hasA = !isNaN(ta);
    const hasB = !isNaN(tb);
    if (hasA && hasB && ta !== tb) return ta - tb;
    if (hasA !== hasB) return hasA ? -1 : 1;
    return String(a.fullName || '').localeCompare(String(b.fullName || ''));
  });
}

function tableRows(students) {
  return sortStudents(students).map((s, i) => `
    <tr>
      <td class="c">${i + 1}</td>
      <td class="name">${esc(s.fullName || '')}</td>
      <td>${esc(s.studentCode || '-')}</td>
      <td class="c">${esc(isAttended(s.status) ? formatTime(s.checkInAt) : '-')}</td>
      <td class="c">${esc(formatTime(s.checkOutAt))}</td>
      <td class="status">${esc(statusLabel(s.status, s.lateMinutes))}</td>
    </tr>`).join('');
}

function summaryOf(students) {
  const attended = students.filter((s) => isAttended(s.status)).length;
  const checkedOut = students.filter((s) => !!s.checkOutAt).length;
  return { total: students.length, in: attended, out: checkedOut };
}

function renderSheet(opts) {
  const students = opts.students || [];
  const schedule = opts.schedule === undefined ? scheduleFor(opts.session) : opts.schedule;
  const summary = summaryOf(students);

  const subParts = [];
  if (opts.major) subParts.push(`<span>ជំនាញ:</span> <b>${esc(opts.major)}</b>`);
  if (opts.yearLabel) subParts.push(`<span>ជំនាន់:</span> <b>${esc(opts.yearLabel)}</b>`);
  if (opts.className) subParts.push(`<span>ថ្នាក់:</span> <b>${esc(opts.className)}</b>`);
  if (opts.subjectName) subParts.push(`<span>មុខវិជ្ជា:</span> <b>${esc(opts.subjectName)}</b>`);

  return `
  <section class="sheet">
    <h1 class="rpt-title">${esc(TITLE)}${schedule ? ` <span class="rpt-sched">(${esc(schedule)})</span>` : ''}</h1>
    ${subParts.length ? `<div class="rpt-sub">${subParts.join('<span class="sep">|</span>')}</div>` : ''}
    <div class="rpt-meta">
      <div class="rpt-date"><span>កាលបរិច្ឆេទ:</span> <b>${esc(isoDate(opts.date))}</b></div>
      <div class="rpt-summary">សរុប <b>${summary.total}</b> នាក់ <span class="sep">|</span> ចូល <b>${summary.in}</b> <span class="sep">|</span> ចេញ <b>${summary.out}</b></div>
    </div>
    <hr class="rpt-rule">

    <table class="rpt-table">
      <colgroup>
        <col style="width:6%"><col style="width:27%"><col style="width:19%">
        <col style="width:16%"><col style="width:16%"><col style="width:16%">
      </colgroup>
      <thead>
        <tr>
          <th class="c">#</th>
          <th>ឈ្មោះសិស្ស</th>
          <th>លេខសម្គាល់</th>
          <th class="c">ម៉ោងចូល</th>
          <th class="c">ម៉ោងចេញ</th>
          <th>ស្ថានភាព</th>
        </tr>
      </thead>
      <tbody>${tableRows(students)}</tbody>
    </table>
  </section>`;
}

function documentHtml(sheets, title) {
  return `<!DOCTYPE html>
<html lang="km">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title + ' — ' + (CONFIG.UNIVERSITY_NAME || 'NPIC'))}</title>
<style>${STYLES}</style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">Save as PDF / Print</button>
    <button class="ghost" onclick="window.close()">Close</button>
    <span class="hint">In the print dialog choose the destination <strong>“Save as PDF”</strong>.</span>
  </div>
  ${sheets.map(renderSheet).join('')}
</body>
</html>`;
}

function printWhenReady(win) {
  const run = () => setTimeout(() => {
    try { win.focus(); win.print(); } catch (e) { /* ignore */ }
  }, 150);

  const fonts = win && win.document && win.document.fonts;
  if (fonts && fonts.ready && typeof fonts.ready.then === 'function') {
    Promise.race([
      fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]).then(run, run);
  } else {
    setTimeout(run, 500);
  }
}

function printViaIframe(html) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow ? iframe.contentWindow.document : iframe.contentDocument;
  doc.open();
  doc.write(html);
  doc.close();
  printWhenReady(iframe.contentWindow);
  setTimeout(() => iframe.remove(), 120000);
}

function openDocument(html) {
  const win = window.open('', '_blank');
  if (!win) { printViaIframe(html); return; }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  printWhenReady(win);
}

/**
 * Print the attendance sheet for one class/subject session.
 * opts: { faculty, major, className, subjectName, date, session, schedule, students[] }
 */
export function printAttendanceReport(opts) {
  const students = (opts.students || []).map((s) => ({
    fullName: s.fullName,
    studentCode: s.studentCode || '',
    status: s.status,
    checkInAt: s.checkInAt || '',
    checkOutAt: s.checkOutAt || '',
    lateMinutes: Number(s.lateMinutes) || 0
  }));
  openDocument(documentHtml([{
    title: TITLE,
    faculty: opts.faculty,
    major: opts.major,
    yearLabel: opts.yearLabel,
    className: opts.className,
    subjectName: opts.subjectName,
    date: opts.date,
    session: opts.session,
    schedule: opts.schedule,
    students
  }], TITLE));
}

/**
 * Print attendance sheets from history records. Records are grouped by
 * class + subject + date + session so each sheet is one real attendance list.
 * opts: { records[], assignments[], faculty, major }
 */
export function printRecordsReport(opts) {
  const records = opts.records || [];
  if (!records.length) return;

  const order = [];
  const groups = new Map();

  records.forEach((r) => {
    const key = [r.classId, r.subjectId, r.attendanceDate, r.session].join('|');
    if (!groups.has(key)) {
      const g = {
        classId: r.classId,
        subjectId: r.subjectId,
        className: r.className,
        subjectName: r.subjectName,
        date: r.attendanceDate,
        session: r.session,
        students: new Map()
      };
      groups.set(key, g);
      order.push(g);
    }
    groups.get(key).students.set(r.studentId, {
      fullName: r.studentName,
      studentCode: r.studentCode || '',
      status: r.status,
      checkInAt: r.checkInAt || '',
      checkOutAt: r.checkOutAt || '',
      lateMinutes: Number(r.lateMinutes) || 0
    });
  });

  const assignments = opts.assignments || [];
  const sheets = order.map((g) => {
    const a = assignments.find((x) => x.classId === g.classId && x.subjectId === g.subjectId);
    const students = Array.from(g.students.values());
    return {
      title: TITLE,
      faculty: opts.faculty,
      major: (a && a.majorName) || opts.major || '—',
      yearLabel: (a && a.yearLabel) || opts.yearLabel || '',
      className: g.className,
      subjectName: g.subjectName,
      date: g.date,
      session: g.session,
      students
    };
  });

  openDocument(documentHtml(sheets, TITLE));
}
