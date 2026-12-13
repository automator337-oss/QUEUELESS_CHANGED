'use strict';

const { route } = require('../http');
const { all, get, run, transaction, audit } = require('../db');
const { hashPassword } = require('../crypto');
const { ApiError, validate, parseId } = require('../validate');
const { publicUser, getUser, assertOrgAccess, parsePagination } = require('../helpers');
const { flag, orgFor, emailDomainFor, conflict } = require('../support');

const ADMINS = ['admin', 'super_admin'];
const MANAGED_ROLES = ['staff', 'receptionist', 'admin'];
const COLOR = { required: false, pattern: /^#[0-9a-fA-F]{6}$/, message: 'Use a hex color like #6366f1.', default: '#6366f1' };

function serializeUser(u) {
  const counters = all(
    `SELECT c.id, c.name, c.code, c.dept_id AS deptId, d.name AS deptName
     FROM staff_counters sc JOIN counters c ON c.id = sc.counter_id JOIN departments d ON d.id = c.dept_id
     WHERE sc.staff_id = ? ORDER BY d.name, c.name`, u.id);
  return { ...publicUser(u), counters };
}

/** Admins may only manage staff/receptionists; only super admins touch admins. */
function assertCanManage(actor, target) {
  assertOrgAccess(actor, target.org_id);
  if (target.id === actor.id) return;
  if (target.role === 'super_admin' && actor.role !== 'super_admin') {
    throw new ApiError(403, 'Only a super administrator can manage that account.', 'forbidden');
  }
  if (target.role === 'admin' && actor.role !== 'super_admin') {
    throw new ApiError(403, 'Only a super administrator can manage administrators.', 'forbidden');
  }
}

route.get('/api/users', { roles: ADMINS }, ctx => {
  const orgId = orgFor(ctx);
  const { page, pageSize, offset } = parsePagination(ctx.query);
  const where = ['org_id = ?'];
  const params = [orgId];
  if (ctx.query.role) { where.push('role = ?'); params.push(ctx.query.role); }
  if (ctx.user.role !== 'super_admin') where.push("role <> 'super_admin'");
  const q = (ctx.query.search || '').trim();
  if (q) {
    where.push('(full_name LIKE ? OR email LIKE ? OR user_code LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const clause = where.join(' AND ');
  const total = get(`SELECT COUNT(*) AS n FROM users WHERE ${clause}`, ...params).n;
  const rows = all(`SELECT * FROM users WHERE ${clause} ORDER BY full_name LIMIT ? OFFSET ?`, ...params, pageSize, offset);
  return { users: rows.map(serializeUser), total, page, pageSize };
});

route.get('/api/users/:id', { roles: ADMINS }, ctx => {
  const user = getUser(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, user.org_id);
  return { user: serializeUser(user) };
});

route.post('/api/users', { roles: ADMINS }, ctx => {
  const orgId = orgFor(ctx);
  const v = validate(ctx.body, {
    role: { type: 'enum', values: MANAGED_ROLES, label: 'Role' },
    fullName: { min: 2, max: 80, label: 'Full name' },
    idNumber: { min: 2, max: 40, label: 'ID number' },
    password: { min: 8, max: 128, trim: false, label: 'Password' },
    phone: { required: false, max: 40, default: '' },
    avatarColor: COLOR,
    isActive: { type: 'boolean', required: false, default: true }
  });
  const { email } = validate(ctx.body, { email: { type: 'email', domain: emailDomainFor(orgId) || undefined, label: 'Email' } });
  if (v.role === 'admin' && ctx.user.role !== 'super_admin') {
    throw new ApiError(403, 'Only a super administrator can create administrators.', 'forbidden');
  }
  if (get('SELECT 1 FROM users WHERE email=?', email)) throw conflict('email', 'That email is already registered.');
  if (get("SELECT 1 FROM users WHERE user_code=? AND user_code<>''", v.idNumber)) throw conflict('idNumber', 'That ID number is already registered.');
  const res = run(
    `INSERT INTO users (org_id, role, full_name, user_code, email, password_hash, phone, avatar_color, is_active)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    orgId, v.role, v.fullName, v.idNumber, email, hashPassword(v.password), v.phone, v.avatarColor, flag(v.isActive));
  const id = Number(res.lastInsertRowid);
  audit(orgId, ctx.user.id, 'create', 'user', id, `${v.role}: ${v.fullName}`);
  return { status: 201, user: serializeUser(getUser(id)) };
});

route.put('/api/users/:id', { roles: ADMINS }, ctx => {
  const user = getUser(parseId(ctx.params.id));
  assertCanManage(ctx.user, user);
  const v = validate(ctx.body, {
    fullName: { min: 2, max: 80, label: 'Full name' },
    idNumber: { min: 2, max: 40, label: 'ID number' },
    phone: { required: false, max: 40, default: '' },
    avatarColor: COLOR,
    isActive: { type: 'boolean', required: false, default: true }
  });
  const { email } = validate(ctx.body, { email: { type: 'email', domain: emailDomainFor(user.org_id) || undefined, label: 'Email' } });
  if (get('SELECT 1 FROM users WHERE email=? AND id<>?', email, user.id)) throw conflict('email', 'That email is already registered.');
  if (get("SELECT 1 FROM users WHERE user_code=? AND user_code<>'' AND id<>?", v.idNumber, user.id)) throw conflict('idNumber', 'That ID number is already registered.');
  const active = user.id === ctx.user.id ? 1 : flag(v.isActive);
  transaction(() => {
    run(`UPDATE users SET full_name=?, user_code=?, email=?, phone=?, avatar_color=?, is_active=? WHERE id=?`,
      v.fullName, v.idNumber, email, v.phone, v.avatarColor, active, user.id);
    if (!active) run('DELETE FROM sessions WHERE user_id=?', user.id);
    run('UPDATE students SET full_name=?, phone=? WHERE user_id=?', v.fullName, v.phone, user.id);
    audit(user.org_id, ctx.user.id, 'update', 'user', user.id, v.fullName);
  });
  return { user: serializeUser(getUser(user.id)) };
});

route.post('/api/users/:id/toggle', { roles: ADMINS }, ctx => {
  const user = getUser(parseId(ctx.params.id));
  assertCanManage(ctx.user, user);
  if (user.id === ctx.user.id) throw new ApiError(409, 'You cannot disable your own account.', 'conflict');
  const next = user.is_active ? 0 : 1;
  run('UPDATE users SET is_active=? WHERE id=?', next, user.id);
  if (!next) run('DELETE FROM sessions WHERE user_id=?', user.id);
  audit(user.org_id, ctx.user.id, 'toggle', 'user', user.id, `${user.full_name} ${next ? 'enabled' : 'disabled'}`);
  return { user: serializeUser(getUser(user.id)) };
});

route.post('/api/users/:id/reset-password', { roles: ADMINS }, ctx => {
  const user = getUser(parseId(ctx.params.id));
  assertCanManage(ctx.user, user);
  const { password } = validate(ctx.body, { password: { min: 8, max: 128, trim: false, label: 'Password' } });
  run('UPDATE users SET password_hash=? WHERE id=?', hashPassword(password), user.id);
  run('DELETE FROM sessions WHERE user_id=?', user.id);
  audit(user.org_id, ctx.user.id, 'reset_password', 'user', user.id, user.full_name);
  return { ok: true };
});

route.put('/api/users/:id/counters', { roles: ADMINS }, ctx => {
  const user = getUser(parseId(ctx.params.id));
  assertCanManage(ctx.user, user);
  if (user.role !== 'staff') throw new ApiError(422, 'Only department staff can be assigned to counters.', 'validation_error');
  const { counterIds } = validate(ctx.body, { counterIds: { type: 'array', required: false, default: [], label: 'Counters' } });
  const ids = [...new Set(counterIds.map(Number).filter(Number.isInteger))];
  for (const cid of ids) {
    if (!get('SELECT 1 FROM counters WHERE id=? AND org_id=?', cid, user.org_id)) {
      throw new ApiError(422, `Counter ${cid} does not belong to this organization.`, 'validation_error');
    }
  }
  transaction(() => {
    run('DELETE FROM staff_counters WHERE staff_id=?', user.id);
    for (const cid of ids) run('INSERT INTO staff_counters (staff_id, counter_id) VALUES (?,?)', user.id, cid);
    audit(user.org_id, ctx.user.id, 'assign', 'user', user.id, `${ids.length} counter(s) for ${user.full_name}`);
  });
  return { user: serializeUser(getUser(user.id)) };
});

route.delete('/api/users/:id', { roles: ADMINS }, ctx => {
  const user = getUser(parseId(ctx.params.id));
  assertCanManage(ctx.user, user);
  if (user.id === ctx.user.id) throw new ApiError(409, 'You cannot delete your own account.', 'conflict');
  if (user.role === 'super_admin' && get("SELECT COUNT(*) AS n FROM users WHERE role='super_admin'").n <= 1) {
    throw new ApiError(409, 'The last super administrator cannot be deleted.', 'conflict');
  }
  transaction(() => {
    run('DELETE FROM tokens WHERE student_id IN (SELECT id FROM students WHERE user_id=?)', user.id);
    run('DELETE FROM users WHERE id=?', user.id);
    audit(user.org_id, ctx.user.id, 'delete', 'user', user.id, user.full_name);
  });
  return { ok: true };
});
