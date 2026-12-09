/**
 * Auth.gs
 * Authentication (username + password), session lifecycle and role checks.
 *
 * Sessions are opaque random tokens stored server-side in the Sessions sheet.
 * The browser only ever holds the token; it never holds a password or secret.
 */

function login(username, password) {
  username = clean(username);
  if (!username || !password) {
    throwErr('BAD_CREDENTIALS', 'Username and password are required.');
  }

  checkLoginRateLimit(username);

  var users = readTable('Users');
  var user = null;
  for (var i = 0; i < users.length; i++) {
    if (clean(users[i].Username).toLowerCase() === username.toLowerCase()) {
      user = users[i];
      break;
    }
  }

  if (!user || !isActive(user) || !verifyPassword(password, user.PasswordHash)) {
    registerFailedLogin(username);
    throwErr('BAD_CREDENTIALS', 'Incorrect username or password.');
  }

  clearLoginAttempts(username);

  var token = createSession(user);
  updateObjectById('Users', 'UserID', user.UserID, { LastLogin: nowIso() });
  cleanupExpiredSessions();

  return { token: token, user: publicUser(user) };
}

function createSession(user) {
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  var created = new Date();
  var expires = new Date(created.getTime() + CONFIG.SESSION_TTL_HOURS * 3600 * 1000);
  appendObject('Sessions', {
    SessionID: token,
    UserID: user.UserID,
    Role: user.Role,
    CreatedAt: created.toISOString(),
    ExpiresAt: expires.toISOString(),
    LastSeen: created.toISOString(),
    UserAgent: ''
  });
  return token;
}

/**
 * Resolve a token to a live session + fresh user record.
 * Rejects expired/deactivated sessions.
 */
function requireSession(token) {
  if (!token) throwErr('UNAUTHORIZED', 'Authentication required.');
  var sessions = readTable('Sessions');
  var session = null;
  var now = new Date().getTime();
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].SessionID === token) {
      session = sessions[i];
      break;
    }
  }
  if (!session) throwErr('UNAUTHORIZED', 'Session not found. Please log in again.');

  var exp = new Date(session.ExpiresAt).getTime();
  if (!exp || exp < now) {
    removeSession(token);
    throwErr('SESSION_EXPIRED', 'Session expired. Please log in again.');
  }

  var user = findById('Users', 'UserID', session.UserID);
  if (!user || !isActive(user)) {
    removeSession(token);
    throwErr('UNAUTHORIZED', 'Account is no longer active.');
  }

  // Touch last-seen at most once every 5 minutes. Writing the Sessions sheet on
  // every request was a needless full-sheet write and a real slowdown.
  var lastSeen = new Date(session.LastSeen).getTime();
  if (!lastSeen || (new Date().getTime() - lastSeen) > 5 * 60 * 1000) {
    try {
      updateObjectById('Sessions', 'SessionID', token, { LastSeen: new Date().toISOString() });
    } catch (ignored) {}
  }

  return {
    token: token,
    userId: user.UserID,
    role: user.Role,
    linkedId: user.LinkedID || '',
    fullName: user.FullName || user.Username,
    email: user.Email || '',
    user: user
  };
}

function requireRole(session, roles) {
  if (!session) throwErr('UNAUTHORIZED', 'Authentication required.');
  if (roles.indexOf(session.role) === -1) {
    throwErr('FORBIDDEN', 'You do not have permission to perform this action.');
  }
}

function logout(token) {
  removeSession(token);
}

/**
 * Self-service password change. Requires the current password, enforces the
 * minimum length, re-hashes with a fresh salt and invalidates all sessions.
 */
function changePassword(session, payload) {
  payload = payload || {};
  var user = findById('Users', 'UserID', session.userId);
  if (!user) throwErr('NOT_FOUND', 'User not found.');
  if (!verifyPassword(payload.currentPassword || '', user.PasswordHash)) {
    throwErr('BAD_CREDENTIALS', 'Current password is incorrect.');
  }
  var next = clean(payload.newPassword);
  if (next.length < CONFIG.MIN_PASSWORD_LENGTH) {
    throwErr('VALIDATION', 'New password must be at least ' + CONFIG.MIN_PASSWORD_LENGTH + ' characters.');
  }
  var hp = hashPassword(next);
  updateObjectById('Users', 'UserID', user.UserID, { PasswordHash: hp.hash, PasswordSalt: hp.salt });
  // Invalidate every session for this user, then issue a fresh one.
  readTable('Sessions').forEach(function (s) {
    if (String(s.UserID) === String(user.UserID)) removeSession(s.SessionID);
  });
  var token = createSession(user);
  return { changed: true, token: token };
}

function removeSession(token) {
  var sh = getSheet('Sessions');
  if (!sh) return;
  var values = sh.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (values[r][0] === token) {
      sh.deleteRow(r + 1);
      invalidateTableCache('Sessions');
      return true;
    }
  }
  return false;
}

function cleanupExpiredSessions() {
  try {
    var sh = getSheet('Sessions');
    if (!sh) return;
    var now = new Date().getTime();
    var values = sh.getDataRange().getValues();
    var removed = false;
    for (var r = values.length - 1; r >= 1; r--) {
      var exp = new Date(values[r][4]).getTime();
      if (!exp || exp < now) { sh.deleteRow(r + 1); removed = true; }
    }
    if (removed) invalidateTableCache('Sessions');
  } catch (ignored) {}
}

// ---------------------------------------------------------------------------
// Login rate limiting (per username, stored in cache)
// ---------------------------------------------------------------------------

function checkLoginRateLimit(username) {
  var cache = CacheService.getScriptCache();
  var key = 'login_lock_' + username.toLowerCase();
  if (cache.get(key)) {
    throwErr('RATE_LIMITED', 'Too many failed attempts. Try again in a few minutes.');
  }
}

function registerFailedLogin(username) {
  var cache = CacheService.getScriptCache();
  var cKey = 'login_count_' + username.toLowerCase();
  var count = parseInt(cache.get(cKey) || '0', 10) + 1;
  cache.put(cKey, String(count), CONFIG.LOGIN_LOCK_MINUTES * 60);
  if (count >= CONFIG.MAX_LOGIN_ATTEMPTS) {
    cache.put('login_lock_' + username.toLowerCase(), '1', CONFIG.LOGIN_LOCK_MINUTES * 60);
    cache.remove(cKey);
  }
}

function clearLoginAttempts(username) {
  var cache = CacheService.getScriptCache();
  cache.remove('login_count_' + username.toLowerCase());
  cache.remove('login_lock_' + username.toLowerCase());
}
