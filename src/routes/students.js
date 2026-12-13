'use strict';

const { route } = require('../http');
const { all, get, run, transaction, audit } = require('../db');
const { hashPassword } = require('../crypto');
const { ApiError, validate, parseId } = require('../validate');
const { assertOrgAccess, parsePagination } = require('../helpers');
const { orgFor, serializeStudent, emailDomainFor, conflict } = require('../support');

const ROLES = ['admin', 'super_admin', 'receptionist'];

function loadStudent(id, user) {
  const s = get('SELECT * FROM students WHERE id = ?', id);
  if (!s) throw new ApiError(404, 'Student record not found.', 'not_found');
  assertOrgAccess(user, s.org_id);
  return s;
}

const FIELDS = {
  fullName: { min: 2, max: 80, label: 'Full name' },
  studentNo: { min: 2, max: 40, label: 'ID number' },
  program: { required: false, max: 100, default: '' },
  yearLevel: { required: false, max: 30, default: '' },
  phone: { required: false, max: 40, default: '' }
};

route.get('/api/students', { roles: ROLES }, ctx => {
  const orgId = orgFor(ctx);
  const { page, pageSize, offset } = parsePagination(ctx.query);
  const where = ['s.org_id = ?'];
  const params = [orgId];
  const q = (ctx.query.search || '').trim();
  if (q) {
    where.push('(s.full_name LIKE ? OR s.student_no LIKE ? OR s.program LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const clause = where.join(' AND ');
  const total = get(`SELECT COUNT(*) AS n FROM students s WHERE ${clause}`, ...params).n;
  const rows = all(`SELECT s.* FROM students s WHERE ${clause} ORDER BY s.full_name, s.id LIMIT ? OFFSET ?`, ...params, pageSize, offset);
  return { students: rows.map(serializeStudent), total, page, pageSize };
});

route.get('/api/students/:id', { roles: ROLES }, ctx => {
  return { student: serializeStudent(loadStudent(parseId(ctx.params.id), ctx.user)) };
});

route.post('/api/students', { roles: ROLES }, ctx => {
  const orgId = orgFor(ctx);
  if (!get('SELECT 1 FROM organizations WHERE id=?', orgId)) throw new ApiError(404, 'Organization not found.', 'not_found');
  const v = validate(ctx.body, FIELDS);
  const createAccount = ctx.body.createAccount === true || ctx.body.createAccount === 'true';
  let account = null;
  if (createAccount) {
    account = validate(ctx.body, {
      email: { type: 'email', domain: emailDomainFor(orgId) || undefined, label: 'Email' },
      password: { min: 8, max: 128, trim: false, label: 'Password' }
    });
    if (get('SELECT 1 FROM users WHERE email=?', account.email)) throw conflict('email', 'That email is already registered.');
    if (get("SELECT 1 FROM users WHERE user_code=? AND user_code<>''", v.studentNo)) throw conflict('studentNo', 'That ID number already has an account.');
  }
  if (get('SELECT 1 FROM students WHERE org_id=? AND student_no=?', orgId, v.studentNo)) {
    throw conflict('studentNo', 'A record with that number already exists.');
  }
  const id = transaction(() => {
    let userId = null;
    if (account) {
      const u = run(`INSERT INTO users (org_id, role, full_name, user_code, email, password_hash, phone) VALUES (?,?,?,?,?,?,?)`,
        orgId, 'student', v.fullName, v.studentNo, account.email, hashPassword(account.password), v.phone);
      userId = Number(u.lastInsertRowid);
    }
    const res = run(
      `INSERT INTO students (user_id, org_id, student_no, full_name, phone, program, year_level) VALUES (?,?,?,?,?,?,?)`,
      userId, orgId, v.studentNo, v.fullName, v.phone, v.program, v.yearLevel);
    const sid = Number(res.lastInsertRowid);
    audit(orgId, ctx.user.id, 'create', 'student', sid, `${v.fullName} (${v.studentNo})${account ? ' with account' : ''}`);
    return sid;
  });
  return { status: 201, student: serializeStudent(get('SELECT * FROM students WHERE id=?', id)) };
});

route.put('/api/students/:id', { roles: ROLES }, ctx => {
  const s = loadStudent(parseId(ctx.params.id), ctx.user);
  const v = validate(ctx.body, FIELDS);
  if (get('SELECT 1 FROM students WHERE org_id=? AND student_no=? AND id<>?', s.org_id, v.studentNo, s.id)) {
    throw conflict('studentNo', 'A record with that number already exists.');
  }
  transaction(() => {
    run('UPDATE students SET full_name=?, student_no=?, program=?, year_level=?, phone=? WHERE id=?',
      v.fullName, v.studentNo, v.program, v.yearLevel, v.phone, s.id);
    if (s.user_id) run('UPDATE users SET full_name=?, phone=? WHERE id=?', v.fullName, v.phone, s.user_id);
    audit(s.org_id, ctx.user.id, 'update', 'student', s.id, v.fullName);
  });
  return { student: serializeStudent(get('SELECT * FROM students WHERE id=?', s.id)) };
});

route.delete('/api/students/:id', { roles: ROLES }, ctx => {
  const s = loadStudent(parseId(ctx.params.id), ctx.user);
  transaction(() => {
    run('DELETE FROM tokens WHERE student_id=?', s.id);
    run('DELETE FROM students WHERE id=?', s.id);
    if (s.user_id) run('DELETE FROM users WHERE id=?', s.user_id);
    audit(s.org_id, ctx.user.id, 'delete', 'student', s.id, `${s.full_name} (${s.student_no})`);
  });
  return { ok: true };
});
