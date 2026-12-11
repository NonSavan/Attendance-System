/**
 * app.js
 * Application shell, navigation and hash-based router.
 */
import { CONFIG } from './config.js';
import { api } from './api.js';
import { getSession, setSession, clearSession, isAuthed, getUser } from './store.js';
import { prefetch, clearCache } from './cache.js';
import { toast, esc, confirmDialog } from './ui.js';
import * as loginView from './views/login.js';
import * as dashboardView from './views/dashboard.js';
import * as attendanceView from './views/attendance.js';
import * as historyView from './views/history.js';
import * as adminView from './views/admin.js';
import * as myAttendanceView from './views/myAttendance.js';
import * as checkinView from './views/checkin.js';
import * as profileView from './views/profile.js';

const ROUTES = {
  dashboard: { title: 'Dashboard', icon: 'grid', roles: ['Admin', 'Lecturer'], render: dashboardView.render },
  attendance: { title: 'Mark Attendance', icon: 'check', roles: ['Admin', 'Lecturer'], render: attendanceView.render },
  history: { title: 'History & Reports', icon: 'list', roles: ['Admin', 'Lecturer'], render: historyView.render },
  admin: { title: 'Administration', icon: 'settings', roles: ['Admin'], render: adminView.render },
  'my-attendance': { title: 'My Attendance', icon: 'user', roles: ['Student'], render: myAttendanceView.render },
  checkin: { title: 'Check In', icon: 'check', roles: ['Student'], render: checkinView.render },
  profile: { title: 'My Profile', icon: 'lock', roles: ['Admin', 'Lecturer', 'Student'], render: profileView.render }
};

const ICONS = {
  grid: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/></svg>',
  settings: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
};

let currentRoute = null;

function defaultRoute() {
  const role = getUser() ? getUser().role : 'Student';
  return role === 'Student' ? 'my-attendance' : 'dashboard';
}

function navItemsForRole(role) {
  return Object.keys(ROUTES).filter((key) => ROUTES[key].roles.includes(role));
}

function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
  if (!raw) return { route: defaultRoute(), param: '' };
  const slash = raw.indexOf('/');
  if (slash === -1) return { route: raw, param: '' };
  return { route: raw.slice(0, slash), param: raw.slice(slash + 1) };
}

function getRouteFromHash() {
  return parseHash().route;
}

export function navigate(route) {
  if (getRouteFromHash() === route) {
    renderRoute();
  } else {
    location.hash = '#/' + route;
  }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
export async function boot() {
  window.addEventListener('hashchange', renderRoute);

  if (!isAuthed()) {
    clearCache();
    renderLogin();
    return;
  }

  // Paint the shell (and any cached page) immediately, then validate the
  // session and warm the cache in the background. A slow backend no longer
  // blocks the first screen.
  renderApp();
  prefetchCommon();

  api.me().then((info) => {
    const session = getSession();
    if (!session) return;
    setSession({ token: session.token, user: { ...session.user, ...info } });
  }).catch((err) => {
    if (err && (err.code === 'UNAUTHORIZED' || err.code === 'SESSION_EXPIRED')) {
      handleAuthLost(err.message);
    }
    // Network errors: keep the cached session so the UI stays usable.
  });
}

function prefetchCommon() {
  const user = getUser();
  if (!user || user.role === 'Student') return;
  // Warm only the one endpoint shared by Attendance + History, and only after
  // the first screen is idle. Prefetching many endpoints at once is what made
  // Apps Script rate-limit the app.
  setTimeout(() => {
    if (!getUser()) return;
    prefetch([{ action: 'getAssignments' }]).catch(() => {});
  }, 2500);
}

// ---------------------------------------------------------------------------
// Login screen
// ---------------------------------------------------------------------------
function renderLogin() {
  document.body.className = 'auth-body';
  document.body.innerHTML = '<div id="root"></div>';
  loginView.render(document.getElementById('root'), {
    onLogin: (session) => {
      clearCache();
      setSession(session);
      if (!location.hash) location.hash = '#/' + defaultRoute();
      renderApp();
      prefetchCommon();
    }
  });
}

// ---------------------------------------------------------------------------
// Authenticated shell
// ---------------------------------------------------------------------------
function renderApp() {
  const user = getUser();
  const role = user.role;
  const items = navItemsForRole(role);

  document.body.className = 'app-body';
  document.title = CONFIG.UNIVERSITY_NAME + ' — Attendance System';
  document.body.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" id="sidebar">
        <div class="brand">
          <div class="brand-mark">N</div>
          <div class="brand-text">
            <strong>${esc(CONFIG.UNIVERSITY_NAME)}</strong>
            <span>Attendance System</span>
          </div>
        </div>
        <nav class="nav" id="nav">
          ${items.map((key) => `
            <a class="nav-item" data-route="${key}" href="#/${key}">
              <span class="nav-icon">${ICONS[ROUTES[key].icon] || ''}</span>
              <span>${esc(ROUTES[key].title)}</span>
            </a>`).join('')}
        </nav>
        <div class="sidebar-foot">
          <span class="role-chip role-${role.toLowerCase()}">${esc(role)}</span>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="icon-btn menu-btn" id="menuBtn" aria-label="Toggle menu">&#9776;</button>
          <h1 class="page-title" id="pageTitle">Dashboard</h1>
          <div class="topbar-right">
            <div class="user-box">
              <div class="avatar">${esc((user.fullName || user.username || '?').charAt(0).toUpperCase())}</div>
              <div class="user-meta">
                <strong>${esc(user.fullName || user.username)}</strong>
                <span>${esc(role)}</span>
              </div>
            </div>
            <button class="btn btn-ghost" id="logoutBtn">Log out</button>
          </div>
        </header>
        <main class="view" id="view"></main>
      </div>
    </div>`;

  document.getElementById('logoutBtn').addEventListener('click', () => {
    confirmDialog('Are you sure you want to log out? You will need to log in again.', {
      title: 'Log out',
      confirmText: 'Log out',
      danger: true
    }).then((ok) => { if (ok) doLogout(); });
  });
  document.getElementById('menuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });
  document.getElementById('nav').addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('open');
  });

  renderRoute();
}

async function doLogout() {
  try { await api.logout(); } catch (e) { /* best effort */ }
  clearSession();
  clearCache();
  location.hash = '';
  currentRoute = null;
  renderLogin();
  toast('You have been logged out.', 'info');
}

function handleAuthLost(message) {
  clearSession();
  clearCache();
  location.hash = '';
  currentRoute = null;
  renderLogin();
  toast(message || 'Your session expired. Please log in again.', 'error');
}

// ---------------------------------------------------------------------------
// Route rendering
// ---------------------------------------------------------------------------
async function renderRoute() {
  if (!isAuthed()) { renderLogin(); return; }

  const user = getUser();
  const role = user.role;
  const parsed = parseHash();
  const param = parsed.param;
  let route = parsed.route;
  let def = ROUTES[route];

  if (!def || !def.roles.includes(role)) {
    route = defaultRoute();
    def = ROUTES[route];
    location.hash = '#/' + route;
    if (getRouteFromHash() !== route) {
      // hashchange will re-trigger; safe to continue rendering default anyway
    }
  }

  // Preserve an in-progress view across token refresh, but re-render on nav.
  currentRoute = route;

  document.querySelectorAll('.nav-item').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('data-route') === route);
  });
  const titleEl = document.getElementById('pageTitle');
  if (titleEl) titleEl.textContent = def.title;

  // Replace the view node on every route change. Any late response from the
  // previous page then writes into a detached node instead of overwriting the
  // page the user is now looking at.
  const currentView = document.getElementById('view');
  if (!currentView) return;
  const view = currentView.cloneNode(false);
  currentView.replaceWith(view);

  const ctx = {
    user,
    role,
    param,
    navigate,
    logout: doLogout,
    fail: (err) => {
      if (err && (err.code === 'UNAUTHORIZED' || err.code === 'SESSION_EXPIRED')) {
        handleAuthLost(err.message);
      } else {
        const msg = err && err.message ? err.message : 'Something went wrong.';
        toast(err && err.code ? msg + ' (' + err.code + ')' : msg, 'error');
      }
    }
  };

  try {
    await def.render(view, ctx);
  } catch (err) {
    ctx.fail(err);
    view.innerHTML = '<div class="empty-state"><p>Unable to load this page.</p></div>';
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
