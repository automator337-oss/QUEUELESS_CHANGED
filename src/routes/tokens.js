'use strict';

const { route } = require('../http');
const { all, get, run, audit } = require('../db');
const { ApiError, validate, parseId } = require('../validate');
const { getDepartment, assertOrgAccess, parsePagination } = require('../helpers');
const S = require('../support');

const OPS = ['staff', 'receptionist', 'admin', 'super_admin'];
const STATUSES = ['waiting', 'called', 'serving', 'completed', 'skipped', 'cancelled'];

route.get('/api/tokens/my', { roles: ['student'] }, ctx => {
  const student = S.studentOf(ctx.user);
  if (!student) return { tokens: [], active: null };
  const rows = all(`${S.TOKEN_SQL} WHERE t.student_id = ? ORDER BY t.id DESC LIMIT 50`, student.id);
  const active = S.activeTokenRow(student.id);
  return { tokens: rows.map(S.serializeToken), active: active ? S.serializeToken(active) : null };
});

route.get('/api/tokens', { roles: OPS }, ctx => {
  const orgId = S.orgFor(ctx);
  const { page, pageSize, offset } = parsePagination(ctx.query);
  const where = ['t.org_id = ?'];
  const params = [orgId];
  const q = ctx.query;
  if (q.deptId) { where.push('t.dept_id = ?'); params.push(Number(q.deptId)); }
  if (q.studentId) { where.push('t.student_id = ?'); params.push(Number(q.studentId)); }
  if (q.status && STATUSES.includes(q.status)) { where.push('t.status = ?'); params.push(q.status); }
  if (q.date === 'today') where.push("t.issued_date = date('now')");
  else if (q.date === 'yesterday') where.push("t.issued_date = date('now','-1 day')");
  else if (q.date === '7days') where.push("t.issued_date >= date('now','-6 days')");
  const term = (q.search || '').trim();
  if (term) {
    where.push(`(t.token_number LIKE ? OR t.visit_reason LIKE ? OR s.full_name LIKE ? OR s.student_no LIKE ? OR t.visitor_name LIKE ?)`);
    const like = `%${term}%`;
    params.push(like, like, like, like, like);
  }
  const clause = where.join(' AND ');
  const total = get(
    `SELECT COUNT(*) AS n FROM tokens t LEFT JOIN students s ON s.id = t.student_id WHERE ${clause}`, ...params).n;
  const rows = all(`${S.TOKEN_SQL} WHERE ${clause} ORDER BY t.id DESC LIMIT ? OFFSET ?`, ...params, pageSize, offset);
  return { tokens: rows.map(S.serializeToken), total, page, pageSize };
});

route.get('/api/tokens/:id', ctx => {
  const row = S.loadToken(parseId(ctx.params.id), ctx.user);
  if (ctx.user.role === 'student') {
    const mine = S.studentOf(ctx.user);
    if (!mine || row.student_id !== mine.id) throw new ApiError(404, 'Token not found.', 'not_found');
  }
  return { token: S.serializeToken(row) };
});

route.post('/api/tokens', ctx => {
  const user = ctx.user;
  const v = validate(ctx.body, {
    deptId: { type: 'integer', min: 1, label: 'Department' },
    visitReason: { required: false, max: 200, default: '' },
    source: { type: 'enum', values: ['online', 'walkin', 'admin'], required: false, default: 'online' },
    priority: { type: 'integer', min: 0, max: 5, required: false, default: 0 }
  });
  const dept = getDepartment(v.deptId);
  assertOrgAccess(user, dept.org_id);
  if (!dept.is_active) throw new ApiError(409, 'That department is not accepting tokens right now.', 'dept_inactive');

  let studentId;
  let source = v.source;
  let priority = v.priority;
  if (user.role === 'student') {
    const mine = S.studentOf(user);
    if (!mine) throw new ApiError(422, 'Your account has no student record. Contact the front desk.', 'validation_error');
    studentId = mine.id;
    source = 'online';
    priority = 0;
  } else {
    const { studentId: sid } = validate(ctx.body, { studentId: { type: 'integer', min: 1, label: 'Visitor' } });
    const student = get('SELECT * FROM students WHERE id = ?', sid);
    if (!student || student.org_id !== dept.org_id) throw new ApiError(404, 'Visitor not found.', 'not_found');
    studentId = student.id;
    if (source === 'online') source = 'walkin';
  }
  if (S.activeTokenRow(studentId)) {
    throw new ApiError(409, user.role === 'student'
      ? 'You already have an active token. Cancel it before requesting another.'
      : 'This visitor already has an active token.', 'active_token_exists');
  }
  const row = S.issueToken({
    dept, studentId, visitReason: v.visitReason, source, priority, issuedBy: user.id
  });
  return { status: 201, token: S.serializeToken(row) };
});

for (const action of ['call', 'start', 'complete', 'skip', 'recall']) {
  route.post(`/api/tokens/:id/${action}`, { roles: OPS }, ctx => {
    const row = S.loadToken(parseId(ctx.params.id), ctx.user);
    const fresh = action === 'call'
      ? S.callToken(row, ctx.user, ctx.body.counterId)
      : S.applyAction(row, action, ctx.user);
    return { token: S.serializeToken(fresh) };
  });
}

route.post('/api/tokens/:id/cancel', ctx => {
  const row = S.loadToken(parseId(ctx.params.id), ctx.user);
  if (ctx.user.role === 'student') {
    const mine = S.studentOf(ctx.user);
    if (!mine || row.student_id !== mine.id) throw new ApiError(404, 'Token not found.', 'not_found');
  }
  return { token: S.serializeToken(S.applyAction(row, 'cancel', ctx.user)) };
});

route.delete('/api/tokens/:id', { roles: ['admin', 'super_admin'] }, ctx => {
  const row = S.loadToken(parseId(ctx.params.id), ctx.user);
  run('DELETE FROM tokens WHERE id = ?', row.id);
  audit(row.org_id, ctx.user.id, 'delete', 'token', row.id, row.token_number);
  S.emitToken('deleted', row);
  return { ok: true };
});
