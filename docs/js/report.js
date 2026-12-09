/**
 * report.js
 * Builds a printable NPIC "ATTENDANCE REPORT" in a new window and opens the
 * browser print dialog, where "Save as PDF" produces a downloadable PDF.
 * No external libraries or backend round-trips are required.
 */
import { CONFIG } from './config.js';
import { esc, formatDate } from './ui.js';

const NAVY = '#123a63';
const NAVY2 = '#1e3a5f';
const BLUE = '#4a90d9';

const LOGO = `
<svg viewBox="0 0 120 120" role="img" aria-label="NPIC emblem">
  <circle cx="60" cy="60" r="56" fill="#ffffff" stroke="${NAVY2}" stroke-width="5"/>
  <circle cx="60" cy="60" r="49" fill="#f5f9ff" stroke="${BLUE}" stroke-width="2"/>
  <path d="M38 76c7-5 15-5 22 0 7-5 15-5 22 0v13c-7-5-15-5-22 0-7-5-15-5-22 0z" fill="#dbeafe" stroke="${NAVY2}" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M60 76v13" stroke="${NAVY2}" stroke-width="2"/>
  <path d="M45 80c4-2 9-2 12 0M45 84c4-2 9-2 12 0M63 80c4-2 9-2 12 0M63 84c4-2 9-2 12 0" stroke="#93c5fd" stroke-width="1.4" fill="none"/>
  <polygon points="60,30 94,47 60,64 26,47" fill="${NAVY2}"/>
  <polygon points="60,34 88,47.5 60,61 32,47.5" fill="#2f5d8f"/>
  <path d="M38 54v9c0 6 44 6 44 0v-9" fill="none" stroke="${NAVY2}" stroke-width="4"/>
  <line x1="94" y1="47" x2="94" y2="64" stroke="${NAVY2}" stroke-width="3"/>
  <circle cx="94" cy="67" r="4" fill="${BLUE}"/>
  <path d="M34 92h52l-4 12H38z" fill="${NAVY2}"/>
  <text x="60" y="101.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#ffffff" letter-spacing="1">NPIC</text>
</svg>`;

const TITLE_ICON = `
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
  <path d="M14 2v6h6"/><path d="M8 13h6M8 17h4"/>
</svg>`;

const ICON = {
  Present: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  Absent: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  Late: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  Excused: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4"/></svg>',
  Unmarked: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>'
};

const WAVE_TOP = `
<svg class="wave wave-top" viewBox="0 0 320 140" preserveAspectRatio="none" aria-hidden="true">
  <path d="M320 0H40c70 10 115 40 155 75 33 29 75 48 125 52z" fill="${NAVY2}"/>
  <path d="M320 0H150c38 16 68 42 95 72 27 30 47 44 75 48z" fill="${BLUE}" opacity=".55"/>
</svg>`;

const WAVE_BOTTOM = `
<svg class="wave wave-bottom" viewBox="0 0 320 120" preserveAspectRatio="none" aria-hidden="true">
  <path d="M0 120h320V70c-45 24-90 30-135 22-58-10-115 0-185 28z" fill="${BLUE}" opacity=".35"/>
  <path d="M0 120h320V96c-55 18-110 14-165 0-55-14-110-4-155 24z" fill="${NAVY2}" opacity=".2"/>
</svg>`;

const STYLES = `
  @page { size: A4 portrait; margin: 10mm 10mm 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: 'Segoe UI', Arial, Tahoma, sans-serif;
    color: #0b1b2b; background: #fff;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .toolbar {
    position: sticky; top: 0; z-index: 9;
    display: flex; align-items: center; justify-content: center; gap: 14px;
    padding: 12px; background: #eef2f8; border-bottom: 1px solid #d7deeb;
  }
  .toolbar button {
    font-size: 14px; font-weight: 700; padding: 10px 18px; border-radius: 8px;
    border: 1px solid ${NAVY2}; background: ${NAVY2}; color: #fff; cursor: pointer;
  }
  .toolbar .ghost { background: #fff; color: ${NAVY2}; }
  .toolbar .hint { font-size: 12.5px; color: #475569; }

  .sheet { position: relative; width: 190mm; max-width: 100%; margin: 0 auto; padding: 8mm 0 22mm; }
  .sheet + .sheet { margin-top: 16mm; border-top: 1px dashed #cbd5e1; padding-top: 16mm; }

  .rpt-top { display: flex; align-items: center; gap: 12px; position: relative; z-index: 2; }
  .rpt-logo { width: 22mm; height: 22mm; flex: 0 0 auto; }
  .rpt-logo svg { width: 100%; height: 100%; }
  .rpt-divider { width: 3px; align-self: stretch; background: ${NAVY2}; border-radius: 2px; }
  .rpt-titles { flex: 1; min-width: 0; }
  .rpt-univ { font-size: 18px; font-weight: 800; color: #0b1b2b; line-height: 1.15; }
  .rpt-line { font-size: 13px; font-weight: 600; color: ${NAVY2}; margin-top: 2px; }
  .rpt-rule { border-top: 3px solid ${NAVY2}; margin: 8px 0 0; position: relative; z-index: 2; }

  .rpt-titlewrap { text-align: center; margin: 14px 0 16px; position: relative; z-index: 2; }
  .rpt-title {
    display: inline-flex; align-items: center; gap: 10px;
    background: ${NAVY}; color: #fff; font-size: 25px; font-weight: 800;
    letter-spacing: .05em; padding: 7px 52px; border-radius: 10px;
    box-shadow: 0 6px 0 -1px #8fb9e8;
  }
  .rpt-title svg { width: 22px; height: 22px; }

  .rpt-info { display: flex; gap: 14px; margin: 0 0 12px; position: relative; z-index: 2; }
  .rpt-info .box {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px;
    background: #eaf2fb; border: 1.5px solid #b9cfe8; border-radius: 8px;
    padding: 7px 12px; font-size: 14px;
  }
  .rpt-info .lab { font-weight: 800; color: #0b1b2b; white-space: nowrap; }
  .rpt-info .val { font-weight: 600; color: #0b1b2b; display: flex; flex-direction: column; min-width: 0; }
  .rpt-info .sub { font-size: 10.5px; font-weight: 600; color: #475569; margin-top: 1px; }

  table.rpt-table { width: 100%; border-collapse: collapse; table-layout: fixed; position: relative; z-index: 2; }
  table.rpt-table thead { display: table-header-group; }
  table.rpt-table th {
    background: ${NAVY2}; color: #fff; border: 1px solid ${NAVY2};
    padding: 8px; font-size: 13px; font-weight: 800; text-align: center;
  }
  table.rpt-table td {
    border: 1px solid ${NAVY2}; padding: 6px 10px; font-size: 12.5px;
    height: 29px; vertical-align: middle; background: #fff; word-break: break-word;
  }
  table.rpt-table tbody tr:nth-child(even) td { background: #eaf2fb; }
  table.rpt-table td.c { text-align: center; font-weight: 700; }

  .badge {
    display: inline-flex; align-items: center; gap: 5px; border-radius: 999px;
    padding: 3px 12px; font-size: 11px; font-weight: 800; border: 1.5px solid;
    white-space: nowrap;
  }
  .badge svg { width: 13px; height: 13px; flex: 0 0 auto; }
  .badge-present { background: #dcfce7; border-color: #22c55e; color: #15803d; }
  .badge-absent { background: #fee2e2; border-color: #ef4444; color: #b91c1c; }
  .badge-late { background: #ffedd5; border-color: #f59e0b; color: #b45309; }
  .badge-excused { background: #dbeafe; border-color: #3b82f6; color: #1d4ed8; }
  .badge-unmarked { background: #f1f5f9; border-color: #94a3b8; color: #475569; }

  .rpt-signs { display: flex; justify-content: space-between; gap: 40px; margin-top: 26px; position: relative; z-index: 2; }
  .rpt-sign { width: 42%; text-align: center; }
  .rpt-sign-label { font-size: 13.5px; font-weight: 800; color: ${NAVY}; }
  .rpt-sign-role { font-size: 12px; font-weight: 700; color: ${NAVY}; font-style: italic; margin-top: 2px; }
  .rpt-sign-line { border-top: 1.8px solid #0b1b2b; margin: 28px 6px 0; }

  .wave { pointer-events: none; }
  .wave-top { position: absolute; top: -2mm; right: -2mm; width: 78mm; height: 30mm; z-index: 0; }
  .wave-bottom { position: fixed; left: 0; right: 0; bottom: 0; width: 100%; height: 18mm; z-index: 0; }

  @media print {
    .toolbar { display: none !important; }
    .sheet { width: auto; padding: 0 0 18mm; }
    .sheet + .sheet { page-break-before: always; margin-top: 0; border-top: 0; padding-top: 0; }
  }
`;

function statusBadge(status) {
  const label = status || 'Unmarked';
  const key = ICON[label] ? label : 'Unmarked';
  return `<span class="badge badge-${key.toLowerCase()}">${ICON[key]}${esc(label)}</span>`;
}

function tableRows(students) {
  const rows = [];
  students.forEach((s, i) => {
    rows.push(`<tr><td class="c">${i + 1}</td><td>${esc(s.fullName || '')}</td><td class="c">${statusBadge(s.status)}</td><td></td></tr>`);
  });
  for (let i = students.length; i < 10; i++) {
    rows.push(`<tr><td class="c">${i + 1}</td><td></td><td class="c"></td><td></td></tr>`);
  }
  return rows.join('');
}

function subLine(opts) {
  const parts = [];
  if (opts.date) parts.push('Date: ' + formatDate(opts.date));
  if (opts.session) parts.push('Session: ' + opts.session);
  return parts.join(' · ');
}

function renderSheet(opts) {
  const students = opts.students || [];
  const sub = subLine(opts);
  return `
  <section class="sheet">
    ${WAVE_TOP}
    <div class="rpt-top">
      <div class="rpt-logo">${LOGO}</div>
      <div class="rpt-divider"></div>
      <div class="rpt-titles">
        <div class="rpt-univ">${esc(CONFIG.UNIVERSITY_FULL_NAME || 'National Polytechnic Institute of Cambodia')}</div>
        <div class="rpt-line">Faculty: ${esc(opts.faculty || CONFIG.FACULTY_NAME || '')}</div>
        <div class="rpt-line">Major: ${esc(opts.major || '—')}</div>
      </div>
    </div>
    <div class="rpt-rule"></div>

    <div class="rpt-titlewrap"><span class="rpt-title">${TITLE_ICON}${esc(opts.title || 'ATTENDANCE REPORT')}</span></div>

    <div class="rpt-info">
      <div class="box"><span class="lab">Class:</span><span class="val">${esc(opts.className || '—')}</span></div>
      <div class="box"><span class="lab">Subject:</span><span class="val">${esc(opts.subjectName || '—')}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</span></div>
    </div>

    <table class="rpt-table">
      <colgroup><col style="width:9%"><col style="width:41%"><col style="width:28%"><col style="width:22%"></colgroup>
      <thead><tr><th>No.</th><th>Student Name</th><th>Attendance</th><th>Sign</th></tr></thead>
      <tbody>${tableRows(students)}</tbody>
    </table>

    <div class="rpt-signs">
      <div class="rpt-sign">
        <div class="rpt-sign-label">Prepared by:</div>
        <div class="rpt-sign-role">(Teacher / Lecturer)</div>
        <div class="rpt-sign-line"></div>
      </div>
      <div class="rpt-sign">
        <div class="rpt-sign-label">Approved by:</div>
        <div class="rpt-sign-role">(Head of Department)</div>
        <div class="rpt-sign-line"></div>
      </div>
    </div>
  </section>`;
}

function documentHtml(sheets, title) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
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
  ${WAVE_BOTTOM}
</body>
</html>`;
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
  setTimeout(() => {
    try { iframe.contentWindow.focus(); iframe.contentWindow.print(); } catch (e) { /* ignore */ }
  }, 500);
  setTimeout(() => iframe.remove(), 120000);
}

function openDocument(html) {
  const win = window.open('', '_blank');
  if (!win) { printViaIframe(html); return; }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => { try { win.print(); } catch (e) { /* ignore */ } }, 500);
}

/**
 * Print the attendance sheet for one class/subject session.
 * opts: { faculty, major, className, subjectName, date, session, students[] }
 */
export function printAttendanceReport(opts) {
  const students = (opts.students || []).map((s) => ({
    fullName: s.fullName,
    status: s.status
  }));
  openDocument(documentHtml([{
    title: 'ATTENDANCE REPORT',
    faculty: opts.faculty,
    major: opts.major,
    className: opts.className,
    subjectName: opts.subjectName,
    date: opts.date,
    session: opts.session,
    students
  }], 'Attendance Report'));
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
    groups.get(key).students.set(r.studentId, { fullName: r.studentName, status: r.status });
  });

  const assignments = opts.assignments || [];
  const sheets = order.map((g) => {
    const a = assignments.find((x) => x.classId === g.classId && x.subjectId === g.subjectId);
    const students = Array.from(g.students.values())
      .sort((x, y) => String(x.fullName || '').localeCompare(String(y.fullName || '')));
    return {
      title: 'ATTENDANCE REPORT',
      faculty: opts.faculty,
      major: (a && a.majorName) || opts.major || '—',
      className: g.className,
      subjectName: g.subjectName,
      date: g.date,
      session: g.session,
      students
    };
  });

  openDocument(documentHtml(sheets, 'Attendance Report'));
}
