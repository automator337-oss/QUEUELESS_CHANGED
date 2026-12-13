'use strict';

const { route } = require('../http');
const { all, get, run } = require('../db');
const { ApiError, parseId } = require('../validate');
const S = require('../support');

const STATUS_COLORS = {
  waiting: '#f59e0b', called: '#6366f1', serving: '#0ea5e9',
  completed: '#10b981', skipped: '#f97316', cancelled: '#94a3b8'
};

function lastDays(n) {
  const base = new Date(`${S.today()}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base.getTime() - (n - 1 - i) * 86400000);
    return { date: d.toISOString().slice(0, 10), label: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) };
  });
}

route.get('/api/dashboard', ctx => {
  const user = ctx.user;
  const orgId = S.orgFor(ctx);
  const today = S.today();
  const isStudent = user.role === 'student';
  const student = isStudent ? S.studentOf(user) : null;

  const depts = all('SELECT * FROM departments WHERE org_id = ? AND is_active = 1 ORDER BY name', orgId);
  const liveQueues = depts.map(d => ({
    dept: S.serializeDept(d, false),
    stats: S.deptStats(d),
    current: S.liveTokens(d.id)
  }));

  const t = get(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(status='waiting'),0) AS waiting,
            COALESCE(SUM(status='completed'),0) AS completed
     FROM tokens WHERE org_id = ? AND issued_date = ?`, orgId, today);
  const avgWait = get(
    `SELECT AVG((julianday(called_at) - julianday(created_at)) * 1440) AS m FROM tokens
     WHERE org_id = ? AND issued_date = ? AND called_at IS NOT NULL`, orgId, today).m;
  const estWait = liveQueues.reduce((m, q) => Math.max(m, q.stats.estimatedWaitMinutes), 0);

  let kpis;
  let activeToken = null;
  if (isStudent) {
    const active = student ? S.activeTokenRow(student.id) : null;
    if (active) activeToken = S.serializeToken(active);
    const mine = student
      ? get(`SELECT COUNT(*) AS total, COALESCE(SUM(status='completed'),0) AS completed,
                    COALESCE(SUM(issued_date = date('now')),0) AS today FROM tokens WHERE student_id = ?`, student.id)
      : { total: 0, completed: 0, today: 0 };
    kpis = [
      { tone: 'indigo', icon: 'ticket', label: 'My tokens', value: mine.total, trend: `${mine.today} today` },
      { tone: 'amber', icon: 'hourglass', label: 'Active token', value: activeToken ? activeToken.tokenNumber : 'None', trend: activeToken ? activeToken.status : 'Nothing in progress' },
      { tone: 'teal', icon: 'checkcircle', label: 'Completed visits', value: mine.completed, trend: 'All time' },
      { tone: 'violet', icon: 'clock', label: 'Estimated wait', value: `${activeToken ? activeToken.estimatedWaitMinutes : 0} min`, trend: activeToken ? `Position ${activeToken.position}` : 'No active token' }
    ];
  } else {
    const rate = t.total ? Math.round((t.completed / t.total) * 100) : 0;
    kpis = [
      { tone: 'indigo', icon: 'ticket', label: 'Tokens today', value: t.total, trend: `${t.completed} completed` },
      { tone: 'amber', icon: 'hourglass', label: 'Waiting now', value: t.waiting, trend: `Longest wait ≈ ${estWait} min` },
      { tone: 'teal', icon: 'checkcircle', label: 'Completion rate', value: `${rate}%`, trend: `${t.completed} of ${t.total} today` },
      { tone: 'violet', icon: 'clock', label: 'Avg. wait', value: `${avgWait ? avgWait.toFixed(1) : 0} min`, trend: 'Issue → call, today' }
    ];
  }

  const recentRows = isStudent
    ? (student ? all(`${S.TOKEN_SQL} WHERE t.student_id = ? ORDER BY t.id DESC LIMIT 8`, student.id) : [])
    : all(`${S.TOKEN_SQL} WHERE t.org_id = ? ORDER BY t.id DESC LIMIT 8`, orgId);

  const activities = isStudent ? [] : all(
    `SELECT a.action, a.entity, a.details, a.created_at, u.full_name AS actor
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     WHERE a.org_id = ? ORDER BY a.id DESC LIMIT 8`, orgId);

  const days = lastDays(7);
  const perDay = Object.fromEntries(all(
    `SELECT issued_date AS d, COUNT(*) AS total, COALESCE(SUM(status='completed'),0) AS completed
     FROM tokens WHERE org_id = ? AND issued_date >= ? GROUP BY issued_date`, orgId, days[0].date).map(r => [r.d, r]));
  const last7 = days.map(d => ({ date: d.date, label: d.label, total: perDay[d.date]?.total || 0, completed: perDay[d.date]?.completed || 0 }));

  const byDept = all(
    `SELECT d.code, d.name, d.color, COUNT(t.id) AS total FROM departments d
     LEFT JOIN tokens t ON t.dept_id = d.id AND t.issued_date = ?
     WHERE d.org_id = ? GROUP BY d.id ORDER BY total DESC, d.name`, today, orgId);

  const statusCounts = Object.fromEntries(all(
    'SELECT status, COUNT(*) AS n FROM tokens WHERE org_id = ? AND issued_date = ? GROUP BY status', orgId, today).map(r => [r.status, r.n]));
  const status = Object.keys(STATUS_COLORS).map(k => ({
    key: k, label: k[0].toUpperCase() + k.slice(1), value: statusCounts[k] || 0, color: STATUS_COLORS[k]
  }));

  return {
    role: user.role,
    kpis,
    liveQueues,
    recentTokens: recentRows.map(S.serializeToken),
    activities,
    context: { activeToken },
    charts: { last7, byDept, status }
  };
});

/* ------------------------------ notifications ----------------------------- */

route.get('/api/notifications', ctx => {
  const limit = Math.min(100, Math.max(1, Number(ctx.query.limit) || 30));
  const rows = all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?', ctx.user.id, limit);
  return {
    notifications: rows.map(n => ({
      id: n.id, title: n.title, body: n.body || '', type: n.type, link: n.link || '',
      isRead: !!n.is_read, createdAt: n.created_at
    })),
    unread: get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', ctx.user.id).n
  };
});

route.post('/api/notifications/read-all', ctx => {
  run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', ctx.user.id);
  return { ok: true };
});

route.post('/api/notifications/:id/read', ctx => {
  const id = parseId(ctx.params.id);
  const res = run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', id, ctx.user.id);
  if (!res.changes) throw new ApiError(404, 'Notification not found.', 'not_found');
  return { ok: true };
});

route.delete('/api/notifications/:id', ctx => {
  const id = parseId(ctx.params.id);
  const res = run('DELETE FROM notifications WHERE id = ? AND user_id = ?', id, ctx.user.id);
  if (!res.changes) throw new ApiError(404, 'Notification not found.', 'not_found');
  return { ok: true };
});
