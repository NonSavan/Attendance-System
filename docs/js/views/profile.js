/**
 * views/profile.js
 * Account details and self-service password change.
 */
import { api } from '../api.js';
import { getSession, setSession } from '../store.js';
import { esc, toast } from '../ui.js';

export async function render(view, ctx) {
  const user = ctx.user;

  view.innerHTML = `
    <div class="page-head">
      <div><h2>My Profile</h2><p class="muted">Manage your account security.</p></div>
    </div>

    <div class="two-col">
      <section class="card">
        <div class="card-head"><h3>Account details</h3></div>
        <div class="profile-rows">
          <div class="profile-row"><span>Full name</span><strong>${esc(user.fullName || '—')}</strong></div>
          <div class="profile-row"><span>Username</span><strong>${esc(user.username || '—')}</strong></div>
          <div class="profile-row"><span>Role</span><strong>${esc(user.role)}</strong></div>
          <div class="profile-row"><span>Email</span><strong>${esc(user.email || '—')}</strong></div>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h3>Change password</h3></div>
        <form id="pwForm">
          <label class="field"><span>Current password</span><input type="password" id="curPw" autocomplete="current-password" required /></label>
          <label class="field"><span>New password</span><input type="password" id="newPw" autocomplete="new-password" required minlength="6" /></label>
          <label class="field"><span>Confirm new password</span><input type="password" id="confPw" autocomplete="new-password" required minlength="6" /></label>
          <div class="form-error" id="pwError" role="alert"></div>
          <button class="btn btn-primary" type="submit" id="pwBtn">Update password</button>
        </form>
      </section>
    </div>`;

  const form = view.querySelector('#pwForm');
  const errEl = view.querySelector('#pwError');
  const btn = view.querySelector('#pwBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const cur = view.querySelector('#curPw').value;
    const next = view.querySelector('#newPw').value;
    const conf = view.querySelector('#confPw').value;
    if (next !== conf) { errEl.textContent = 'New passwords do not match.'; return; }
    btn.disabled = true;
    btn.textContent = 'Updating…';
    try {
      const res = await api.changePassword(cur, next);
      const session = getSession();
      if (res.token && session) setSession({ token: res.token, user: session.user });
      form.reset();
      toast('Password updated. Your other sessions were signed out.', 'success');
    } catch (err) {
      ctx.fail(err);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Update password';
    }
  });
}
