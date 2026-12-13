'use strict';

const { route } = require('../http');
const { all, get } = require('../db');
const { ApiError, parseId } = require('../validate');
const { getDepartment, assertOrgAccess } = require('../helpers');
const S = require('../support');

const OPS = ['staff', 'receptionist', 'admin', 'super_admin'];

route.get('/api/queue/board', ctx => {
  const orgId = S.orgFor(ctx);
  const depts = all('SELECT * FROM departments WHERE org_id = ? AND is_active = 1 ORDER BY name', orgId);
  return { boards: depts.map(S.buildBoard) };
});

route.get('/api/queue', { roles: OPS }, ctx => {
  const dept = getDepartment(parseId(ctx.query.deptId, 'department'));
  assertOrgAccess(ctx.user, dept.org_id);
  return { queue: S.buildQueue(dept) };
});

route.post('/api/queue/next', { roles: OPS }, ctx => {
  const dept = getDepartment(parseId(ctx.body.deptId, 'department'));
  assertOrgAccess(ctx.user, dept.org_id);
  const next = get(
    `${S.TOKEN_SQL} WHERE t.dept_id = ? AND t.issued_date = date('now') AND t.status = 'waiting'
     ORDER BY t.priority DESC, t.seq ASC LIMIT 1`, dept.id);
  if (!next) throw new ApiError(404, 'There are no waiting tokens in this queue.', 'queue_empty');
  const called = S.callToken(next, ctx.user, ctx.body.counterId);
  return { token: S.serializeToken(called) };
});
