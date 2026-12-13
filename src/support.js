'use strict';

/*
 * Shared backend logic used by several route files:
 * organization scoping, settings/token serializers, the token state machine
 * and the live-queue builders.
 */

const { get, all, run, transaction, audit } = require('./db');
const { ApiError } = require('./validate');
const { effectiveOrg, settingsFor, notify, assertOrgAccess } = require('./helpers');
const { broadcast } = require('./events');

const flag = v => (v ? 1 : 0);

function today() {
  return get("SELECT date('now') AS d").d;
}

/** Organization a request operates on. Super admins choose with ?orgId=. */
function orgFor(ctx) {
  const id = effectiveOrg(ctx) || (ctx.user && ctx.user.org_id) || null;
  if (id) return Number(id);
  const first = get('SELECT id FROM organizations ORDER BY id LIMIT 1');
  return first ? first.id : null;
}

/** The @domain an organization's accounts must use (only the university enforces one). */
function emailDomainFor(orgId) {
  const org = get('SELECT slug FROM organizations WHERE id = ?', orgId);
  return org && org.slug === 'salim-habib-university' ? 'shu.edu.pk' : null;
}

function conflict(field, message) {
  return new ApiError(409, message, 'conflict', { [field]: message });
}

/* ------------------------------ serializers ------------------------------ */

function serializeSettings(row) {
  return {
    orgId: row.org_id,
    avgServiceMinutes: row.avg_service_minutes,
    maxQueueSize: row.max_queue_size,
    autoCall: !!row.auto_call,
    tokenExpiryMinutes: row.token_expiry_minutes,
    showPosition: !!row.show_position,
    workingHoursStart: row.working_hours_start,
    workingHoursEnd: row.working_hours_end,
    supportEmail: row.support_email || '',
    announcements: row.announcements || ''
  };
}

function serializeOrg(o) {
  return {
    id: o.id,
    name: o.name,
    slug: o.slug,
    type: o.type,
    address: o.address || '',
    city: o.city || '',
    phone: o.phone || '',
    email: o.email || '',
    accent: o.accent || '#4f46e5',
    isActive: !!o.is_active,
    created_at: o.created_at,
    createdAt: o.created_at
  };
}

function deptCounts(deptId) {
  const t = today();
  return {
    waiting: get("SELECT COUNT(*) AS n FROM tokens WHERE dept_id=? AND issued_date=? AND status='waiting'", deptId, t).n,
    today: get('SELECT COUNT(*) AS n FROM tokens WHERE dept_id=? AND issued_date=?', deptId, t).n,
    counters: get('SELECT COUNT(*) AS n FROM counters WHERE dept_id=?', deptId).n
  };
}

function serializeDept(d, withCounts = true) {
  const out = {
    id: d.id,
    orgId: d.org_id,
    name: d.name,
    code: d.code,
    description: d.description || '',
    icon: d.icon || 'layers',
    color: d.color || '#4f46e5',
    prefix: d.prefix,
    avgServiceMinutes: d.avg_service_minutes,
    isActive: !!d.is_active,
    createdAt: d.created_at
  };
  return withCounts ? { ...out, ...deptCounts(d.id) } : out;
}

function serializeStudent(s) {
  const tokens = get(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(status='completed'),0) AS completed,
            COALESCE(SUM(status='waiting' AND issued_date = date('now')),0) AS waiting
     FROM tokens WHERE student_id = ?`, s.id);
  const user = s.user_id ? get('SELECT * FROM users WHERE id = ?', s.user_id) : null;
  return {
    id: s.id,
    userId: s.user_id || null,
    orgId: s.org_id,
    fullName: s.full_name || (user && user.full_name) || '',
    studentNo: s.student_no,
    idNumber: (user && user.user_code) || '',
    program: s.program || '',
    yearLevel: s.year_level || '',
    phone: s.phone || (user && user.phone) || '',
    email: user ? user.email : '',
    avatarColor: user ? user.avatar_color : '#6366f1',
    hasAccount: !!user,
    createdAt: s.created_at,
    tokens: { total: tokens.total, completed: tokens.completed, waiting: tokens.waiting }
  };
}

/* -------------------------------- tokens --------------------------------- */

const TOKEN_SQL = `
  SELECT t.*, d.name AS deptName, d.code AS deptCode, d.color AS deptColor,
         d.avg_service_minutes AS deptAvg, c.name AS counterName,
         COALESCE(NULLIF(s.full_name,''), NULLIF(t.visitor_name,''), 'Walk-in visitor') AS studentName,
         s.student_no AS studentNo
  FROM tokens t
  JOIN departments d ON d.id = t.dept_id
  LEFT JOIN counters c ON c.id = t.counter_id
  LEFT JOIN students s ON s.id = t.student_id`;

function positionOf(t) {
  if (t.status !== 'waiting') return 0;
  const r = get(
    `SELECT COUNT(*) AS n FROM tokens
     WHERE dept_id=? AND issued_date=? AND status='waiting'
       AND (priority > ? OR (priority = ? AND seq < ?))`,
    t.dept_id, t.issued_date, t.priority, t.priority, t.seq);
  return r.n + 1;
}

function estimateWait(t, position) {
  if (t.status !== 'waiting') return 0;
  const counters = get('SELECT COUNT(*) AS n FROM counters WHERE dept_id=? AND is_active=1', t.dept_id).n || 1;
  return Math.ceil((position * (t.deptAvg || 5)) / counters);
}

function serializeToken(t) {
  const position = positionOf(t);
  return {
    id: t.id,
    orgId: t.org_id,
    deptId: t.dept_id,
    deptName: t.deptName,
    deptCode: t.deptCode,
    deptColor: t.deptColor,
    counterId: t.counter_id || null,
    counterName: t.counterName || null,
    studentId: t.student_id || null,
    studentName: t.studentName,
    studentNo: t.studentNo || '',
    visitorPhone: t.visitor_phone || '',
    tokenNumber: t.token_number,
    seq: t.seq,
    issuedDate: t.issued_date,
    source: t.source,
    status: t.status,
    priority: t.priority,
    visitReason: t.visit_reason || '',
    createdAt: t.created_at,
    calledAt: t.called_at || null,
    startedAt: t.started_at || null,
    completedAt: t.completed_at || null,
    position,
    estimatedWaitMinutes: estimateWait(t, position)
  };
}

function fetchTokenRow(id) {
  return get(`${TOKEN_SQL} WHERE t.id = ?`, id);
}

function loadToken(id, user) {
  const row = fetchTokenRow(id);
  if (!row) throw new ApiError(404, 'Token not found.', 'not_found');
  if (user) assertOrgAccess(user, row.org_id);
  return row;
}

function studentOf(user) {
  return user ? get('SELECT * FROM students WHERE user_id = ?', user.id) : null;
}

function activeTokenRow(studentId) {
  return get(
    `${TOKEN_SQL} WHERE t.student_id = ? AND t.issued_date = date('now')
       AND t.status IN ('waiting','called','serving')
     ORDER BY t.id DESC LIMIT 1`, studentId);
}

function emitToken(action, row) {
  broadcast('token', { action, token: serializeToken(row) }, row.org_id);
}

function issueToken({ dept, studentId = null, visitorName = '', visitorPhone = '', visitReason = '', source = 'online', priority = 0, issuedBy = null }) {
  const settings = settingsFor(dept.org_id);
  const id = transaction(() => {
    const t = today();
    const waiting = get("SELECT COUNT(*) AS n FROM tokens WHERE org_id=? AND issued_date=? AND status='waiting'", dept.org_id, t).n;
    if (waiting >= settings.max_queue_size) {
      throw new ApiError(409, 'The queue is full right now. Please try again later.', 'queue_full');
    }
    const seq = get('SELECT COALESCE(MAX(seq),0) + 1 AS n FROM tokens WHERE dept_id=? AND issued_date=?', dept.id, t).n;
    const number = `${dept.prefix}-${String(seq).padStart(3, '0')}`;
    const res = run(
      `INSERT INTO tokens (org_id, dept_id, student_id, issued_by, token_number, seq, issued_date,
                           source, priority, visit_reason, visitor_name, visitor_phone)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      dept.org_id, dept.id, studentId, issuedBy, number, seq, t, source, priority, visitReason, visitorName, visitorPhone);
    const newId = Number(res.lastInsertRowid);
    audit(dept.org_id, issuedBy, 'create', 'token', newId, `${number} issued (${source})`);
    return newId;
  });
  const row = fetchTokenRow(id);
  notifyStudent(row, 'Token issued', `Your token ${row.token_number} for ${row.deptName} is in the queue.`, 'success');
  emitToken('issued', row);
  return row;
}

function notifyStudent(row, title, body, type = 'info') {
  if (!row.student_id) return;
  const s = get('SELECT user_id FROM students WHERE id = ?', row.student_id);
  if (s && s.user_id) notify(s.user_id, row.org_id, title, body, type, '#/my-tokens');
}

function pickCounter(deptId, user, requested) {
  const counters = all('SELECT * FROM counters WHERE dept_id=? AND is_active=1 ORDER BY id', deptId);
  if (!counters.length) return null;
  const busy = new Set(all(
    `SELECT counter_id FROM tokens WHERE dept_id=? AND issued_date=? AND status IN ('called','serving')
       AND counter_id IS NOT NULL`, deptId, today()).map(r => r.counter_id));

  if (requested) {
    const c = counters.find(x => x.id === Number(requested));
    if (!c) throw new ApiError(404, 'Counter not found for this department.', 'not_found');
    if (busy.has(c.id)) throw new ApiError(409, 'That counter is already serving a token.', 'counter_busy');
    return c;
  }
  const free = counters.filter(c => !busy.has(c.id));
  if (!free.length) {
    throw new ApiError(409, 'All counters are busy. Complete or skip a current token first.', 'counters_busy');
  }
  if (user && user.role === 'staff') {
    const mine = new Set(all('SELECT counter_id FROM staff_counters WHERE staff_id=?', user.id).map(r => r.counter_id));
    const preferred = free.find(c => mine.has(c.id));
    if (preferred) return preferred;
  }
  return free[0];
}

function callToken(row, user, requestedCounter = null) {
  if (row.status !== 'waiting') {
    throw new ApiError(409, `Only waiting tokens can be called (this one is ${row.status}).`, 'invalid_state');
  }
  const counter = pickCounter(row.dept_id, user, requestedCounter);
  run(
    `UPDATE tokens SET status='called', counter_id=?, called_at=datetime('now'), updated_at=datetime('now') WHERE id=?`,
    counter ? counter.id : null, row.id);
  audit(row.org_id, user ? user.id : null, 'call', 'token', row.id,
    `${row.token_number}${counter ? ' → ' + counter.name : ''}`);
  const fresh = fetchTokenRow(row.id);
  notifyStudent(fresh, 'Your token is being called',
    `${fresh.token_number}: please go to ${fresh.counterName || 'the service counter'}.`, 'success');
  emitToken('called', fresh);
  return fresh;
}

const ACTIONS = {
  start: { from: ['called'], to: 'serving' },
  complete: { from: ['called', 'serving'], to: 'completed' },
  skip: { from: ['waiting', 'called', 'serving'], to: 'skipped' },
  recall: { from: ['called', 'serving', 'skipped'], to: 'waiting' },
  cancel: { from: ['waiting', 'called'], to: 'cancelled' }
};

function applyAction(row, action, user) {
  const def = ACTIONS[action];
  if (!def) throw new ApiError(404, 'Unknown token action.', 'not_found');
  if (!def.from.includes(row.status)) {
    throw new ApiError(409, `This token is ${row.status}, so it cannot be used with "${action}".`, 'invalid_state');
  }
  if (action === 'start') {
    run(`UPDATE tokens SET status='serving', started_at=datetime('now'), updated_at=datetime('now') WHERE id=?`, row.id);
  } else if (action === 'complete') {
    run(`UPDATE tokens SET status='completed', started_at=COALESCE(started_at, datetime('now')),
         completed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`, row.id);
  } else if (action === 'skip' || action === 'cancel') {
    run(`UPDATE tokens SET status=?, completed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`,
      def.to, row.id);
  } else if (action === 'recall') {
    run(`UPDATE tokens SET status='waiting', counter_id=NULL, called_at=NULL, started_at=NULL,
         completed_at=NULL, updated_at=datetime('now') WHERE id=?`, row.id);
  }
  audit(row.org_id, user ? user.id : null, action, 'token', row.id, row.token_number);
  let fresh = fetchTokenRow(row.id);

  if (action === 'complete') {
    notifyStudent(fresh, 'Service completed', `${fresh.token_number} has been completed. Thank you!`, 'success');
    maybeAutoCall(fresh, user);
  } else if (action === 'skip') {
    notifyStudent(fresh, 'Token skipped', `${fresh.token_number} was skipped. Please contact the desk.`, 'warning');
  } else if (action === 'cancel' && user && user.role !== 'student') {
    notifyStudent(fresh, 'Token cancelled', `${fresh.token_number} was cancelled by staff.`, 'warning');
  }
  emitToken(action, fresh);
  return fresh;
}

function maybeAutoCall(done, user) {
  try {
    if (!settingsFor(done.org_id).auto_call || !done.counter_id) return;
    const next = get(
      `${TOKEN_SQL} WHERE t.dept_id=? AND t.issued_date=date('now') AND t.status='waiting'
       ORDER BY t.priority DESC, t.seq ASC LIMIT 1`, done.dept_id);
    if (next) callToken(next, user, done.counter_id);
  } catch { /* auto-call is best effort */ }
}

/* --------------------------------- queue --------------------------------- */

function staffForCounter(counterId) {
  return all(
    `SELECT u.id, u.full_name, u.avatar_color FROM staff_counters sc
     JOIN users u ON u.id = sc.staff_id WHERE sc.counter_id = ? ORDER BY u.full_name`, counterId);
}

function deptStats(dept) {
  const t = today();
  const counts = Object.fromEntries(all(
    'SELECT status, COUNT(*) AS n FROM tokens WHERE dept_id=? AND issued_date=? GROUP BY status', dept.id, t)
    .map(r => [r.status, r.n]));
  const avg = get(
    `SELECT AVG((julianday(completed_at) - julianday(COALESCE(started_at, called_at))) * 1440) AS m
     FROM tokens WHERE dept_id=? AND issued_date=? AND status='completed' AND completed_at IS NOT NULL
       AND COALESCE(started_at, called_at) IS NOT NULL`, dept.id, t).m;
  const avgService = avg !== null && avg !== undefined ? Math.max(1, Math.round(avg)) : dept.avg_service_minutes;
  const counters = get('SELECT COUNT(*) AS n FROM counters WHERE dept_id=? AND is_active=1', dept.id).n || 1;
  const waiting = counts.waiting || 0;
  return {
    waiting,
    called: counts.called || 0,
    serving: counts.serving || 0,
    completed: counts.completed || 0,
    skipped: counts.skipped || 0,
    cancelled: counts.cancelled || 0,
    avgServiceMinutes: avgService,
    estimatedWaitMinutes: Math.ceil((waiting * avgService) / counters)
  };
}

function waitingList(deptId, limit = 100) {
  return all(
    `${TOKEN_SQL} WHERE t.dept_id=? AND t.issued_date=date('now') AND t.status='waiting'
     ORDER BY t.priority DESC, t.seq ASC LIMIT ?`, deptId, limit).map(serializeToken);
}

function liveTokens(deptId) {
  return all(
    `${TOKEN_SQL} WHERE t.dept_id=? AND t.issued_date=date('now') AND t.status IN ('called','serving')
     ORDER BY t.called_at, t.id`, deptId).map(serializeToken);
}

function buildQueue(dept) {
  const active = liveTokens(dept.id);
  const counters = all('SELECT * FROM counters WHERE dept_id=? AND is_active=1 ORDER BY id', dept.id).map(c => ({
    id: c.id,
    name: c.name,
    code: c.code,
    location: c.location || '',
    staff: staffForCounter(c.id),
    current: active.find(t => t.counterId === c.id) || null
  }));
  const recent = all(
    `${TOKEN_SQL} WHERE t.dept_id=? AND t.issued_date=date('now') AND t.status IN ('completed','skipped','cancelled')
     ORDER BY t.completed_at DESC, t.id DESC LIMIT 8`, dept.id).map(r => {
    const tok = serializeToken(r);
    const waited = r.called_at
      ? Math.max(0, Math.round((Date.parse(r.called_at.replace(' ', 'T') + 'Z') - Date.parse(r.created_at.replace(' ', 'T') + 'Z')) / 60000))
      : 0;
    return { ...tok, estimatedWaitMinutes: waited };
  });
  return {
    dept: serializeDept(dept, false),
    stats: deptStats(dept),
    counters,
    waiting: waitingList(dept.id),
    active,
    recent
  };
}

function buildBoard(dept) {
  return {
    dept: serializeDept(dept, false),
    stats: deptStats(dept),
    nowServing: liveTokens(dept.id),
    waiting: waitingList(dept.id, 20)
  };
}

module.exports = {
  flag, today, orgFor, emailDomainFor, conflict,
  serializeSettings, serializeOrg, serializeDept, serializeStudent, serializeToken,
  TOKEN_SQL, fetchTokenRow, loadToken, studentOf, activeTokenRow,
  issueToken, callToken, applyAction, pickCounter, emitToken,
  staffForCounter, deptStats, waitingList, liveTokens, buildQueue, buildBoard
};
