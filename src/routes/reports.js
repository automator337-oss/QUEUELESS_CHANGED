'use strict';

const { route } = require('../http');
const { all, get } = require('../db');
const { ApiError } = require('../validate');
const S = require('../support');

const ADMINS = ['admin', 'super_admin'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Resolves ?from=&to=&deptId= into a validated range plus a reusable SQL filter. */
function filters(ctx) {
  const orgId = S.orgFor(ctx);
  const to = DATE.test(ctx.query.to || '') ? ctx.query.to : S.today();
  const from = DATE.test(ctx.query.from || '')
    ? ctx.query.from
    : new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
  if (from > to) throw new ApiError(422, 'The start date must be before the end date.', 'validation_error', { from: 'Start date must be before end date.' });
  if (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 366 * 86400000) {
    throw new ApiError(422, 'Please choose a range of one year or less.', 'validation_error', { from: 'Range is too long.' });
  }
  let where = 't.org_id = ? AND t.issued_date BETWEEN ? AND ?';
  const params = [orgId, from, to];
  if (ctx.query.deptId) { where += ' AND t.dept_id = ?'; params.push(Number(ctx.query.deptId)); }
  return { orgId, from, to, where, params, deptId: ctx.query.deptId ? Number(ctx.query.deptId) : null };
}

const round1 = n => (n === null || n === undefined ? 0 : Math.round(n * 10) / 10);

route.get('/api/reports/summary', { roles: ADMINS }, ctx => {
  const f = filters(ctx);
  const r = get(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(t.status='completed'),0) AS completed,
            COALESCE(SUM(t.status='skipped'),0) AS skipped,
            COALESCE(SUM(t.status='cancelled'),0) AS cancelled,
            COALESCE(SUM(t.source='walkin'),0) AS walkins,
            COALESCE(SUM(t.priority > 0),0) AS priority,
            AVG(CASE WHEN t.called_at IS NOT NULL
                 THEN (julianday(t.called_at) - julianday(t.created_at)) * 1440 END) AS wait,
            AVG(CASE WHEN t.status='completed' AND t.completed_at IS NOT NULL AND COALESCE(t.started_at, t.called_at) IS NOT NULL
                 THEN (julianday(t.completed_at) - julianday(COALESCE(t.started_at, t.called_at))) * 1440 END) AS service
     FROM tokens t WHERE ${f.where}`, ...f.params);
  return {
    summary: {
      total: r.total,
      completed: r.completed,
      skipped: r.skipped,
      cancelled: r.cancelled,
      walkins: r.walkins,
      priority: r.priority,
      completionRate: r.total ? Math.round((r.completed / r.total) * 100) : 0,
      skipRate: r.total ? Math.round((r.skipped / r.total) * 100) : 0,
      avgWaitMinutes: round1(r.wait),
      avgServiceMinutes: round1(r.service),
      range: { from: f.from, to: f.to }
    }
  };
});

route.get('/api/reports/trend', { roles: ADMINS }, ctx => {
  const f = filters(ctx);
  const rows = Object.fromEntries(all(
    `SELECT t.issued_date AS d, COUNT(*) AS total, COALESCE(SUM(t.status='completed'),0) AS completed
     FROM tokens t WHERE ${f.where} GROUP BY t.issued_date`, ...f.params).map(r => [r.d, r]));
  const trend = [];
  for (let ms = Date.parse(`${f.from}T00:00:00Z`); ms <= Date.parse(`${f.to}T00:00:00Z`); ms += 86400000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    trend.push({ date, total: rows[date]?.total || 0, completed: rows[date]?.completed || 0 });
  }
  return { trend };
});

route.get('/api/reports/hourly', { roles: ADMINS }, ctx => {
  const f = filters(ctx);
  const rows = Object.fromEntries(all(
    `SELECT CAST(strftime('%H', t.created_at, 'localtime') AS INTEGER) AS h, COUNT(*) AS n
     FROM tokens t WHERE ${f.where} GROUP BY h`, ...f.params).map(r => [r.h, r.n]));
  return { hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, count: rows[hour] || 0 })) };
});

route.get('/api/reports/departments', { roles: ADMINS }, ctx => {
  const f = filters(ctx);
  const rows = all(
    `SELECT d.id, d.name, d.code, d.color, COUNT(t.id) AS total,
            COALESCE(SUM(t.status='completed'),0) AS completed,
            COALESCE(SUM(t.status='waiting'),0) AS waiting,
            COALESCE(SUM(t.status='skipped'),0) AS skipped
     FROM departments d
     LEFT JOIN tokens t ON t.dept_id = d.id AND t.issued_date BETWEEN ? AND ?
     WHERE d.org_id = ? ${f.deptId ? 'AND d.id = ?' : ''}
     GROUP BY d.id ORDER BY total DESC, d.name`,
    f.from, f.to, f.orgId, ...(f.deptId ? [f.deptId] : []));
  return { departments: rows };
});

route.get('/api/reports/staff', { roles: ADMINS }, ctx => {
  const f = filters(ctx);
  const rows = all(
    `SELECT u.id, u.full_name, u.avatar_color, d.name AS deptName, c.name AS counterName,
            COUNT(t.id) AS served,
            COALESCE(SUM(t.status='completed'),0) AS completed,
            COALESCE(SUM(t.status='skipped'),0) AS skipped
     FROM staff_counters sc
     JOIN users u ON u.id = sc.staff_id
     JOIN counters c ON c.id = sc.counter_id
     JOIN departments d ON d.id = c.dept_id
     JOIN tokens t ON t.counter_id = c.id AND t.status IN ('completed','skipped','serving','called')
                  AND t.issued_date BETWEEN ? AND ?
     WHERE c.org_id = ? ${f.deptId ? 'AND c.dept_id = ?' : ''}
     GROUP BY u.id, c.id ORDER BY served DESC, u.full_name`,
    f.from, f.to, f.orgId, ...(f.deptId ? [f.deptId] : []));
  return { staff: rows };
});
