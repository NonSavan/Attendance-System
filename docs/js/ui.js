/**
 * ui.js
 * Small UI toolkit: escaping, toasts, modals, badges, CSV export, formatting.
 */

export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDate(value) {
  if (!value) return '';
  const s = String(value);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  const d = new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T00:00:00');
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

export function pct(value) {
  const n = Number(value) || 0;
  return (Math.round(n * 10) / 10) + '%';
}

export function statusBadge(status) {
  const key = String(status || '').toLowerCase();
  if (!key) return '<span class="badge badge-muted">Unmarked</span>';
  const known = ['present', 'absent', 'late', 'excused'];
  const cls = known.includes(key) ? key : 'muted';
  return `<span class="badge badge-${cls}">${esc(status)}</span>`;
}

export function loading(text = 'Loading…') {
  return `<div class="loading"><span class="spinner"></span><span>${esc(text)}</span></div>`;
}

export function emptyState(text, hint = '') {
  return `<div class="empty-state"><div class="empty-icon">—</div><p>${esc(text)}</p>${hint ? `<small>${esc(hint)}</small>` : ''}</div>`;
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
let toastHost = null;
function ensureToastHost() {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toast-host';
    document.body.appendChild(toastHost);
  }
  return toastHost;
}

export function toast(message, type = 'info', ms = 4000) {
  const host = ensureToastHost();
  const node = document.createElement('div');
  node.className = `toast toast-${type}`;
  node.innerHTML = `<span class="toast-msg">${esc(message)}</span><button class="toast-close" aria-label="Dismiss">&times;</button>`;
  host.appendChild(node);
  const remove = () => {
    node.classList.add('toast-out');
    setTimeout(() => node.remove(), 200);
  };
  node.querySelector('.toast-close').addEventListener('click', remove);
  if (ms > 0) setTimeout(remove, ms);
  return remove;
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
export function modal({ title, body, wide = false }) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="modal-close" aria-label="Close">&times;</button>
      </div>
      <div class="modal-body">${body}</div>
    </div>`;
  document.body.appendChild(overlay);

  let closed = false;
  const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Esc') close(); };
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };

  overlay.querySelector('.modal-close').addEventListener('click', close);
  // Click the dimmed backdrop to close. We require the press to have started on
  // the backdrop (pointerdown) and check the exact target, because a button's
  // own handler can replace the DOM mid-event and detach the event target —
  // `closest('.modal')` would then wrongly report the click as "outside".
  let backdropPressed = false;
  overlay.addEventListener('pointerdown', (e) => { backdropPressed = e.target === overlay; });
  overlay.addEventListener('click', (e) => {
    if (backdropPressed && e.target === overlay) close();
    backdropPressed = false;
  });
  document.addEventListener('keydown', onKey);
  return { overlay, body: overlay.querySelector('.modal-body'), close };
}

export function confirmDialog(message, { title = 'Please confirm', confirmText = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      body: `<p class="confirm-text">${esc(message)}</p>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-act="cancel">Cancel</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${esc(confirmText)}</button>
        </div>`
    });
    m.body.querySelector('[data-act="cancel"]').addEventListener('click', () => { m.close(); resolve(false); });
    m.body.querySelector('[data-act="ok"]').addEventListener('click', () => { m.close(); resolve(true); });
  });
}

// ---------------------------------------------------------------------------
// CSV export
// ---------------------------------------------------------------------------
export function downloadCSV(filename, headers, rows) {
  const escapeCell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [headers.map(escapeCell).join(',')];
  rows.forEach((row) => lines.push(row.map(escapeCell).join(',')));
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function debounce(fn, ms = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
