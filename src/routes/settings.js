'use strict';

const { route } = require('../http');
const { all, get, run, audit } = require('../db');
const { ApiError, validate, parseId } = require('../validate');
const { getOrganization, getDepartment, settingsFor, assertOrgAccess, parsePagination } = require('../helpers');
const { orgFor, flag, serializeSettings, serializeOrg, serializeDept, conflict } = require('../support');

const ADMINS = ['admin', 'super_admin'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

route.get('/api/settings', { roles: ADMINS }, ctx => {
  const orgId = orgFor(ctx);
  const org = getOrganization(orgId);
  return {
    settings: serializeSettings(settingsFor(orgId)),
    organization: serializeOrg(org),
    departments: all('SELECT * FROM departments WHERE org_id = ? ORDER BY name', orgId).map(d => serializeDept(d, false))
  };
});

route.put('/api/settings', { roles: ADMINS }, ctx => {
  const orgId = orgFor(ctx);
  getOrganization(orgId);
  const v = validate(ctx.body, {
    avgServiceMinutes: { type: 'integer', min: 1, max: 120, label: 'Default service time' },
    maxQueueSize: { type: 'integer', min: 5, max: 1000, label: 'Maximum queue size' },
    tokenExpiryMinutes: { type: 'integer', min: 10, max: 480, label: 'Token expiry' },
    workingHoursStart: { pattern: TIME, message: 'Use HH:MM (24-hour).', label: 'Opening time' },
    workingHoursEnd: { pattern: TIME, message: 'Use HH:MM (24-hour).', label: 'Closing time' },
    autoCall: { type: 'boolean', required: false, default: false },
    showPosition: { type: 'boolean', required: false, default: true },
    announcements: { required: false, max: 500, default: '' }
  });
  const { supportEmail } = validate(ctx.body, { supportEmail: { type: 'email', required: false, default: '' } });
  if (v.workingHoursEnd <= v.workingHoursStart) {
    throw new ApiError(422, 'Closing time must be after opening time.', 'validation_error', { workingHoursEnd: 'Closing time must be after opening time.' });
  }
  settingsFor(orgId);
  run(`UPDATE queue_settings SET avg_service_minutes=?, max_queue_size=?, auto_call=?, token_expiry_minutes=?,
         show_position=?, working_hours_start=?, working_hours_end=?, support_email=?, announcements=? WHERE org_id=?`,
    v.avgServiceMinutes, v.maxQueueSize, flag(v.autoCall), v.tokenExpiryMinutes, flag(v.showPosition),
    v.workingHoursStart, v.workingHoursEnd, supportEmail, v.announcements, orgId);
  audit(orgId, ctx.user.id, 'update', 'settings', orgId, 'Queue configuration updated');
  return { settings: serializeSettings(settingsFor(orgId)) };
});

route.get('/api/settings/departments/:id', { roles: ADMINS }, ctx => {
  const dept = getDepartment(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, dept.org_id);
  return { department: serializeDept(dept, false) };
});

route.put('/api/settings/departments/:id', { roles: ADMINS }, ctx => {
  const dept = getDepartment(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, dept.org_id);
  const v = validate(ctx.body, {
    prefix: { min: 2, max: 6, pattern: /^[A-Za-z0-9]+$/, message: 'Letters and numbers only, 2–6 characters.', label: 'Prefix' },
    avgServiceMinutes: { type: 'integer', min: 1, max: 120, label: 'Average service time' },
    isActive: { type: 'boolean', required: false, default: true }
  });
  const prefix = v.prefix.toUpperCase();
  if (get('SELECT 1 FROM departments WHERE org_id=? AND prefix=? AND id<>?', dept.org_id, prefix, dept.id)) {
    throw conflict('prefix', 'That prefix is used by another department.');
  }
  run('UPDATE departments SET prefix=?, avg_service_minutes=?, is_active=? WHERE id=?',
    prefix, v.avgServiceMinutes, flag(v.isActive), dept.id);
  audit(dept.org_id, ctx.user.id, 'update', 'department', dept.id, `${dept.name} configuration`);
  return { department: serializeDept(getDepartment(dept.id), false) };
});

route.get('/api/settings/audit', { roles: ADMINS }, ctx => {
  const orgId = orgFor(ctx);
  const { page, pageSize, offset } = parsePagination(ctx.query);
  const total = get('SELECT COUNT(*) AS n FROM audit_logs WHERE org_id = ?', orgId).n;
  const logs = all(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at, u.full_name AS actor
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     WHERE a.org_id = ? ORDER BY a.id DESC LIMIT ? OFFSET ?`, orgId, pageSize, offset);
  return { logs, total, page, pageSize };
});
