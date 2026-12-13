'use strict';

const { get, run, audit } = require('./db');
const { ApiError } = require('./validate');

function publicUser(user) {
  if (!user) return null;
  const org = user.org_id ? get('SELECT name, slug, type, accent FROM organizations WHERE id = ?', user.org_id) : null;
  return {
    id: user.id,
    orgId: user.org_id,
    orgName: org?.name || 'System',
    orgType: org?.type || 'platform',
    orgAccent: org?.accent || '#4f46e5',
    role: user.role,
    fullName: user.full_name,
    idNumber: user.user_code || '',
    email: user.email,
    phone: user.phone || '',
    avatarColor: user.avatar_color || '#4f46e5',
    isActive: !!user.is_active,
    lastLoginAt: user.last_login_at || null,
    createdAt: user.created_at
  };
}

function effectiveOrg(ctx) {
  if (!ctx.user) return Number(ctx.query.orgId) || null;
  if (ctx.user.role === 'super_admin') {
    const requested = ctx.query.orgId || ctx.body?.orgId;
    return requested ? Number(requested) : null;
  }
  return ctx.user.org_id;
}

function assertOrgAccess(user, orgId) {
  if (!orgId) return;
  if (user.role !== 'super_admin' && Number(user.org_id) !== Number(orgId)) {
    throw new ApiError(403, 'That record belongs to another organization.', 'forbidden');
  }
}

function getOrganization(id) {
  const org = get('SELECT * FROM organizations WHERE id = ?', id);
  if (!org) throw new ApiError(404, 'Organization not found.', 'not_found');
  return org;
}

function getDepartment(id, orgId = null) {
  const dept = get('SELECT * FROM departments WHERE id = ?', id);
  if (!dept) throw new ApiError(404, 'Department not found.', 'not_found');
  if (orgId && Number(dept.org_id) !== Number(orgId)) {
    throw new ApiError(404, 'Department not found.', 'not_found');
  }
  return dept;
}

function getCounter(id, orgId = null) {
  const counter = get('SELECT * FROM counters WHERE id = ?', id);
  if (!counter) throw new ApiError(404, 'Counter not found.', 'not_found');
  if (orgId && Number(counter.org_id) !== Number(orgId)) {
    throw new ApiError(404, 'Counter not found.', 'not_found');
  }
  return counter;
}

function getUser(id, orgId = null) {
  const user = get('SELECT * FROM users WHERE id = ?', id);
  if (!user) throw new ApiError(404, 'User not found.', 'not_found');
  if (orgId && Number(user.org_id) !== Number(orgId)) {
    throw new ApiError(404, 'User not found.', 'not_found');
  }
  return user;
}

function notify(userId, orgId, title, body, type = 'info', link = '') {
  if (!userId) return;
  run(
    `INSERT INTO notifications (user_id, org_id, title, body, type, link)
     VALUES (?,?,?,?,?,?)`,
    userId, orgId || null, title, body, type, link
  );
}

function logAction(ctx, action, entity, entityId, details = '') {
  audit(ctx?.user?.org_id ?? null, ctx?.user?.id ?? null, action, entity, entityId, details);
}

function settingsFor(orgId) {
  let settings = get('SELECT * FROM queue_settings WHERE org_id = ?', orgId);
  if (!settings) {
    run('INSERT INTO queue_settings (org_id) VALUES (?)', orgId);
    settings = get('SELECT * FROM queue_settings WHERE org_id = ?', orgId);
  }
  return settings;
}

function parsePagination(query) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(200, Math.max(5, Number(query.pageSize) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

module.exports = {
  publicUser,
  effectiveOrg,
  assertOrgAccess,
  getOrganization,
  getDepartment,
  getCounter,
  getUser,
  notify,
  logAction,
  settingsFor,
  parsePagination
};
