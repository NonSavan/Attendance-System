/**
 * views/checkin.js
 * Student self check-in: scan a lecture QR (or enter the short code), confirm,
 * then wait for the lecturer's approval.
 */
import { api } from '../api.js';
import { esc, toast, loading, formatDate } from '../ui.js';

let pollTimer = null;

function stopPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

export async function render(view, ctx) {
  stopPolling();
  const token = String(ctx.param || '').trim();
  if (!token) {
    renderCodeEntry(view, ctx, '');
    return;
  }
  await load(view, ctx, { token });
}

async function load(view, ctx, query) {
  view.innerHTML = loading('Checking this session…');
  let data;
  try {
    data = await api.getCheckinSession(query);
  } catch (err) {
    if (['CHECKIN_NOT_FOUND', 'CHECKIN_CLOSED', 'NOT_IN_CLASS', 'FORBIDDEN', 'CHECKIN_REJECTED'].includes(err.code)) {
      renderError(view, ctx, err.message, query);
    } else {
      ctx.fail(err);
      renderError(view, ctx, 'Unable to reach the check-in service. Please try again.', query);
    }
    return;
  }
  renderSession(view, ctx, data, query);
}

function renderError(view, ctx, message, query) {
  stopPolling();
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Check In</h2>
        <p class="muted">Self check-in for a lecturer's attendance session.</p>
      </div>
    </div>
    <section class="card checkin-card">
      <div class="checkin-state state-error">
        <div class="state-icon">!</div>
        <h4>Check-in unavailable</h4>
        <p>${esc(message)}</p>
        ${query && query.code ? '<button class="btn btn-primary" id="retryCode">Enter a different code</button>' : ''}
        <a class="btn btn-ghost" href="#/checkin">Enter code manually</a>
      </div>
    </section>`;
  const retry = view.querySelector('#retryCode');
  if (retry) retry.addEventListener('click', () => renderCodeEntry(view, ctx, ''));
}

function renderCodeEntry(view, ctx, value) {
  stopPolling();
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Check In</h2>
        <p class="muted">Scan a lecturer's QR, or type the short code shown on their screen.</p>
      </div>
    </div>
    <section class="card checkin-card checkin-compact">
      <h3>Enter check-in code</h3>
      <form id="codeForm" class="checkin-form">
        <label class="field">
          <span>Code</span>
          <input id="codeInput" name="code" value="${esc(value || '')}" maxlength="12"
            autocomplete="one-time-code" autocapitalize="characters" spellcheck="false"
            placeholder="e.g. K7M2QX" required />
        </label>
        <button class="btn btn-primary btn-block" type="submit" id="codeBtn">Continue</button>
      </form>
      <p class="muted small">If you scanned a QR and it did not open, ask your lecturer for the code.</p>
    </section>`;
  const form = view.querySelector('#codeForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = String(form.code.value || '').trim().toUpperCase();
    if (!code) return;
    const btn = view.querySelector('#codeBtn');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    await load(view, ctx, { code });
  });
}

function statusMarkup(data) {
  const request = data.request;
  if (data.alreadyRecorded) {
    return `
      <div class="checkin-state state-ok">
        <div class="state-icon">&#10003;</div>
        <h4>Already recorded</h4>
        <p>Attendance already exists for you in this session.</p>
      </div>`;
  }
  if (request && request.status === 'Approved') {
    return `
      <div class="checkin-state state-ok">
        <div class="state-icon">&#10003;</div>
        <h4>Attendance recorded</h4>
        <p>Your lecturer approved this check-in.</p>
        ${request.lateMinutes > 0 ? `<p class="muted small">Recorded as <strong>Late (${request.lateMinutes} min)</strong>.</p>` : ''}
      </div>`;
  }
  if (request && request.status === 'Rejected') {
    return `
      <div class="checkin-state state-error">
        <div class="state-icon">!</div>
        <h4>Check-in rejected</h4>
        <p>Your lecturer did not approve this request.</p>
      </div>`;
  }
  if (request && request.status === 'Pending') {
    return `
      <div class="checkin-state state-pending">
        <div class="state-icon"><span class="spinner"></span></div>
        <h4>Waiting for approval</h4>
        <p>Your request was sent. Keep this page open — it updates automatically.</p>
        ${request.lateMinutes > 0 ? `<p class="muted small">You are <strong>${request.lateMinutes} min late</strong> (evening class started 5:30 PM).</p>` : ''}
        <button class="btn btn-ghost" id="refreshStatus">Refresh status</button>
      </div>`;
  }
  return `
    <div class="checkin-confirm">
      <label class="field">
        <span>Note for the lecturer (optional)</span>
        <input id="checkinNote" maxlength="120" placeholder="e.g. Arrived late" />
      </label>
      <button class="btn btn-primary btn-block" id="confirmCheckin">Confirm attendance</button>
      <p class="muted small">Your lecturer still needs to approve this check-in.</p>
    </div>`;
}

function renderSession(view, ctx, data, query) {
  stopPolling();
  const cs = data.checkinSession;
  const student = data.student || {};
  const pending = !!(data.request && data.request.status === 'Pending');

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Check In</h2>
        <p class="muted">Self check-in for a lecturer's attendance session.</p>
      </div>
      <div class="date-chip">${esc(formatDate(cs.attendanceDate))}</div>
    </div>

    <section class="card checkin-card">
      <div class="checkin-top">
        <div class="checkin-icon">&#10003;</div>
        <div>
          <h3>${esc(cs.subjectCode ? cs.subjectCode + ' · ' + cs.subjectName : cs.subjectName)}</h3>
          <p class="muted small">${esc(cs.className)} · Session: ${esc(cs.session)}</p>
          <p class="muted small">Lecturer: ${esc(cs.lecturerName || '—')}</p>
        </div>
      </div>

      <div class="checkin-student">
        <div class="avatar">${esc(String(student.fullName || '?').charAt(0).toUpperCase())}</div>
        <div>
          <strong>${esc(student.fullName || '')}</strong>
          <span class="muted small">${esc(student.studentCode || '')}</span>
        </div>
      </div>

      ${statusMarkup(data)}
    </section>`;

  const confirm = view.querySelector('#confirmCheckin');
  if (confirm) {
    confirm.addEventListener('click', async () => {
      const noteEl = view.querySelector('#checkinNote');
      const note = noteEl ? noteEl.value.trim() : '';
      confirm.disabled = true;
      confirm.textContent = 'Submitting…';
      try {
        const result = await api.submitCheckin({ ...query, note });
        if (result.status === 'Rejected') {
          toast('Your check-in was rejected.', 'error');
        } else if (result.status === 'Pending') {
          toast('Check-in sent. Waiting for your lecturer to approve.', 'success');
        } else {
          toast('Attendance recorded.', 'success');
        }
        await load(view, ctx, query);
      } catch (err) {
        if (err.code === 'CHECKIN_CLOSED' || err.code === 'CHECKIN_REJECTED') {
          renderError(view, ctx, err.message, query);
        } else {
          ctx.fail(err);
          confirm.disabled = false;
          confirm.textContent = 'Confirm attendance';
        }
      }
    });
  }

  const refresh = view.querySelector('#refreshStatus');
  if (refresh) {
    refresh.addEventListener('click', () => load(view, ctx, query));
  }

  if (pending) schedulePoll(view, ctx, query);
}

function schedulePoll(view, ctx, query) {
  stopPolling();
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    if (!view.isConnected) return;
    try {
      const data = await api.getCheckinSession(query);
      if (!view.isConnected) return;
      renderSession(view, ctx, data, query);
    } catch (err) {
      if (!view.isConnected) return;
      if (err.code === 'CHECKIN_CLOSED' || err.code === 'CHECKIN_NOT_FOUND') {
        renderError(view, ctx, err.message, query);
      } else {
        schedulePoll(view, ctx, query);
      }
    }
  }, 6000);
}
