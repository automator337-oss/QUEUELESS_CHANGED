'use strict';

const { route } = require('../http');
const { get, run, transaction, audit } = require('../db');
const { hashPassword, verifyPassword, randomToken } = require('../crypto');
const { ApiError, validate } = require('../validate');
const { publicUser, settingsFor } = require('../helpers');
const { serializeSettings, emailDomainFor, conflict, orgFor } = require('../support');

const SESSION_DAYS = 7;
const AVATAR_COLORS = ['#4f46e5', '#0d9488', '#7c3aed', '#db2777', '#2563eb', '#ea580c', '#059669', '#0891b2'];

function sessionCookie(token) {
  return `ql_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}

function createSession(userId) {
  const token = randomToken();
  run(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,datetime('now','+${SESSION_DAYS} days'))`, token, userId);
  run("DELETE FROM sessions WHERE expires_at < datetime('now')");
  return token;
}

function studentPayload(userId) {
  const s = get('SELECT * FROM students WHERE user_id = ?', userId);
  if (!s) return null;
  return {
    id: s.id, studentNo: s.student_no, fullName: s.full_name, phone: s.phone || '',
    program: s.program || '', yearLevel: s.year_level || ''
  };
}

route.get('/api/public/organizations', { auth: false }, () => {
  const rows = require('../db').all("SELECT id, name, type FROM organizations WHERE is_active = 1 ORDER BY id");
  return { organizations: rows.map(o => ({ id: o.id, name: o.name, type: o.type })) };
});

route.post('/api/auth/register', { auth: false }, ctx => {
  const base = validate(ctx.body, {
    role: { type: 'enum', values: ['student', 'staff', 'receptionist', 'admin'], label: 'Role' },
    orgId: { type: 'integer', min: 1, label: 'Organization' },
    fullName: { min: 2, max: 80, label: 'Full name' },
    idNumber: { min: 2, max: 40, label: 'ID number' },
    program: { required: false, max: 100, default: '' },
    yearLevel: { required: false, max: 30, default: '' },
    password: { min: 8, max: 128, trim: false, label: 'Password' }
  });
  const org = get('SELECT * FROM organizations WHERE id = ?', base.orgId);
  if (!org || !org.is_active) throw new ApiError(422, 'Please correct the highlighted fields.', 'validation_error', { orgId: 'Choose a valid organization.' });
  const { email } = validate(ctx.body, { email: { type: 'email', domain: emailDomainFor(org.id) || undefined, label: 'Email' } });

  if (get('SELECT 1 FROM users WHERE email = ?', email)) throw conflict('email', 'That email is already registered.');
  if (get("SELECT 1 FROM users WHERE user_code = ? AND user_code <> ''", base.idNumber)) throw conflict('idNumber', 'That ID number is already registered.');

  const isFirst = get('SELECT COUNT(*) AS n FROM users').n === 0;
  const role = isFirst ? 'super_admin' : base.role;
  const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

  const userId = transaction(() => {
    const res = run(
      `INSERT INTO users (org_id, role, full_name, user_code, email, password_hash, avatar_color)
       VALUES (?,?,?,?,?,?,?)`,
      org.id, role, base.fullName, base.idNumber, email, hashPassword(base.password), color);
    const id = Number(res.lastInsertRowid);
    if (role === 'student') {
      const existing = get('SELECT * FROM students WHERE org_id = ? AND student_no = ?', org.id, base.idNumber);
      if (existing && existing.user_id) throw conflict('idNumber', 'That student number already has an account.');
      if (existing) {
        run('UPDATE students SET user_id=?, full_name=?, program=?, year_level=? WHERE id=?',
          id, base.fullName, base.program || existing.program, base.yearLevel || existing.year_level, existing.id);
      } else {
        run(`INSERT INTO students (user_id, org_id, student_no, full_name, program, year_level) VALUES (?,?,?,?,?,?)`,
          id, org.id, base.idNumber, base.fullName, base.program, base.yearLevel);
      }
    }
    audit(org.id, id, 'create', 'user', id, `${role} registered: ${base.fullName}${isFirst ? ' (first account → super admin)' : ''}`);
    return id;
  });

  const token = createSession(userId);
  run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", userId);
  return { status: 201, user: publicUser(get('SELECT * FROM users WHERE id = ?', userId)), headers: { 'Set-Cookie': sessionCookie(token) } };
});

route.post('/api/auth/login', { auth: false }, ctx => {
  const { email, password } = validate(ctx.body, {
    email: { type: 'email', label: 'Email' },
    password: { trim: false, label: 'Password' }
  });
  const user = get('SELECT * FROM users WHERE email = ?', email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw new ApiError(401, 'Incorrect email or password.', 'invalid_credentials');
  }
  if (!user.is_active) throw new ApiError(403, 'This account has been disabled. Contact your administrator.', 'account_disabled');
  if (user.org_id && user.role !== 'super_admin') {
    const org = get('SELECT is_active FROM organizations WHERE id = ?', user.org_id);
    if (!org || !org.is_active) throw new ApiError(403, 'Your organization is currently inactive.', 'org_inactive');
  }
  const token = createSession(user.id);
  run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", user.id);
  return { user: publicUser(get('SELECT * FROM users WHERE id = ?', user.id)), headers: { 'Set-Cookie': sessionCookie(token) } };
});

route.post('/api/auth/logout', { auth: false }, ctx => {
  if (ctx.sessionToken) run('DELETE FROM sessions WHERE token = ?', ctx.sessionToken);
  return { ok: true, headers: { 'Set-Cookie': 'ql_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' } };
});

route.get('/api/auth/me', ctx => {
  const orgId = ctx.user.org_id || orgFor(ctx);
  return {
    user: publicUser(ctx.user),
    student: ctx.user.role === 'student' ? studentPayload(ctx.user.id) : null,
    settings: serializeSettings(settingsFor(orgId))
  };
});

route.post('/api/auth/change-password', ctx => {
  const { currentPassword, newPassword } = validate(ctx.body, {
    currentPassword: { trim: false, label: 'Current password' },
    newPassword: { min: 8, max: 128, trim: false, label: 'New password' }
  });
  if (!verifyPassword(currentPassword, ctx.user.password_hash)) {
    throw new ApiError(422, 'Current password is incorrect.', 'validation_error', { currentPassword: 'Current password is incorrect.' });
  }
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(newPassword), ctx.user.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token <> ?', ctx.user.id, ctx.sessionToken);
  audit(ctx.user.org_id, ctx.user.id, 'update', 'user', ctx.user.id, 'Password changed');
  return { ok: true };
});
