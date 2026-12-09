/**
 * views/login.js
 */
import { api } from '../api.js';
import { CONFIG } from '../config.js';
import { esc, toast } from '../ui.js';

export function render(root, ctx) {
  root.innerHTML = `
    <div class="auth-layout">
      <div class="auth-hero">
        <div class="auth-hero-inner">
          <div class="auth-logo">N</div>
          <h1>${esc(CONFIG.UNIVERSITY_NAME)}</h1>
          <p class="auth-sub">${esc(CONFIG.UNIVERSITY_FULL_NAME)} · Faculty of ${esc(CONFIG.FACULTY_NAME)}</p>
          <p>Streamlined attendance for the Network Engineering department — and every major that follows.</p>
          <ul class="auth-points">
            <li>Role-based access for administrators, lecturers and students</li>
            <li>Real-time attendance with Present, Absent, Late and Excused</li>
            <li>Printable NPIC reports you can save as PDF</li>
          </ul>
        </div>
      </div>
      <div class="auth-panel">
        <form class="auth-card" id="loginForm" autocomplete="on">
          <h2>Sign in</h2>
          <p class="muted">Use your university account to continue.</p>
          <label class="field">
            <span>Username</span>
            <input type="text" id="username" name="username" autocomplete="username" required autofocus placeholder="e.g. admin" />
          </label>
          <label class="field">
            <span>Password</span>
            <input type="password" id="password" name="password" autocomplete="current-password" required placeholder="Your password" />
          </label>
          <div class="form-error" id="loginError" role="alert"></div>
          <button class="btn btn-primary btn-block" type="submit" id="loginBtn">Sign in</button>
          <p class="auth-note">Accounts are managed by the department administrator.</p>
        </form>
      </div>
    </div>`;

  const form = root.querySelector('#loginForm');
  const errEl = root.querySelector('#loginError');
  const btn = root.querySelector('#loginBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const username = form.username.value.trim();
    const password = form.password.value;
    if (!username || !password) {
      errEl.textContent = 'Please enter your username and password.';
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const session = await api.login(username, password);
      toast('Welcome back, ' + session.user.fullName + '!', 'success');
      ctx.onLogin(session);
    } catch (err) {
      errEl.textContent = err.message || 'Sign in failed.';
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  });
}
