'use strict';

const { route } = require('../http');
const { all, get, run, transaction, audit, slugify } = require('../db');
const { hashPassword } = require('../crypto');
const { ApiError, validate, parseId } = require('../validate');
const { getOrganization, getDepartment, getCounter, assertOrgAccess } = require('../helpers');
const { broadcast } = require('../events');
const {
  flag, today, orgFor, serializeOrg, serializeDept, staffForCounter, conflict
} = require('../support');

const ADMINS = ['admin', 'super_admin'];
const TYPES = ['university', 'bank', 'hospital', 'office', 'service_center'];

/* ------------------------------ organizations ----------------------------- */

function orgWithStats(o) {
  return {
    ...serializeOrg(o),
    stats: {
      departments: get('SELECT COUNT(*) AS n FROM departments WHERE org_id=?', o.id).n,
      users: get('SELECT COUNT(*) AS n FROM users WHERE org_id=?', o.id).n,
      todayTokens: get('SELECT COUNT(*) AS n FROM tokens WHERE org_id=? AND issued_date=?', o.id, today()).n
    }
  };
}

function uniqueSlug(name, ignoreId = 0) {
  const base = slugify(name) || 'organization';
  let slug = base;
  for (let i = 2; get('SELECT 1 FROM organizations WHERE slug=? AND id<>?', slug, ignoreId); i++) slug = `${base}-${i}`;
  return slug;
}

const ORG_RULES = {
  name: { min: 2, max: 100, label: 'Organization name' },
  type: { type: 'enum', values: TYPES, label: 'Type' },
  city: { required: false, max: 60, default: '' },
  phone: { required: false, max: 40, default: '' },
  address: { required: false, max: 200, default: '' },
  accent: { required: false, pattern: /^#[0-9a-fA-F]{6}$/, message: 'Use a hex color like #4f46e5.', default: '#4f46e5' },
  isActive: { type: 'boolean', required: false, default: true }
};

route.get('/api/organizations', { roles: ['super_admin'] }, ctx => {
  const search = `%${(ctx.query.search || '').trim()}%`;
  const rows = all('SELECT * FROM organizations WHERE name LIKE ? OR city LIKE ? OR slug LIKE ? ORDER BY id', search, search, search);
  return { organizations: rows.map(orgWithStats) };
});

route.get('/api/organizations/:id', { roles: ['super_admin'] }, ctx => {
  return { organization: serializeOrg(getOrganization(parseId(ctx.params.id))) };
});

route.post('/api/organizations', { roles: ['super_admin'] }, ctx => {
  const v = validate(ctx.body, ORG_RULES);
  const { email } = validate(ctx.body, { email: { type: 'email', required: false, default: '' } });
  const wantsAdmin = ['adminName', 'adminIdNumber', 'adminEmail', 'adminPassword'].some(k => ctx.body[k]);
  let admin = null;
  if (wantsAdmin) {
    admin = validate(ctx.body, {
      adminName: { min: 2, max: 80, label: 'Administrator name' },
      adminIdNumber: { min: 2, max: 40, label: 'Administrator ID number' },
      adminEmail: { type: 'email', label: 'Administrator email' },
      adminPassword: { min: 8, max: 128, trim: false, label: 'Administrator password' }
    });
    if (get('SELECT 1 FROM users WHERE email=?', admin.adminEmail)) throw conflict('adminEmail', 'That email is already registered.');
    if (get("SELECT 1 FROM users WHERE user_code=? AND user_code<>''", admin.adminIdNumber)) throw conflict('adminIdNumber', 'That ID number is already registered.');
  }
  const id = transaction(() => {
    const res = run(
      `INSERT INTO organizations (name, slug, type, address, city, phone, email, accent, is_active) VALUES (?,?,?,?,?,?,?,?,?)`,
      v.name, uniqueSlug(v.name), v.type, v.address, v.city, v.phone, email, v.accent, flag(v.isActive));
    const orgId = Number(res.lastInsertRowid);
    run('INSERT INTO queue_settings (org_id) VALUES (?)', orgId);
    if (admin) {
      run(`INSERT INTO users (org_id, role, full_name, user_code, email, password_hash) VALUES (?,?,?,?,?,?)`,
        orgId, 'admin', admin.adminName, admin.adminIdNumber, admin.adminEmail, hashPassword(admin.adminPassword));
    }
    audit(orgId, ctx.user.id, 'create', 'organization', orgId, v.name);
    return orgId;
  });
  return { status: 201, organization: serializeOrg(getOrganization(id)) };
});

route.put('/api/organizations/:id', { roles: ['super_admin'] }, ctx => {
  const id = parseId(ctx.params.id);
  getOrganization(id);
  const v = validate(ctx.body, ORG_RULES);
  const { email } = validate(ctx.body, { email: { type: 'email', required: false, default: '' } });
  run(`UPDATE organizations SET name=?, type=?, address=?, city=?, phone=?, email=?, accent=?, is_active=? WHERE id=?`,
    v.name, v.type, v.address, v.city, v.phone, email, v.accent, flag(v.isActive), id);
  audit(id, ctx.user.id, 'update', 'organization', id, v.name);
  return { organization: serializeOrg(getOrganization(id)) };
});

route.post('/api/organizations/:id/toggle', { roles: ['super_admin'] }, ctx => {
  const id = parseId(ctx.params.id);
  const org = getOrganization(id);
  if (org.is_active && Number(ctx.user.org_id) === id) {
    throw new ApiError(409, 'You cannot deactivate the organization you belong to.', 'conflict');
  }
  run('UPDATE organizations SET is_active = ? WHERE id = ?', org.is_active ? 0 : 1, id);
  audit(id, ctx.user.id, 'toggle', 'organization', id, org.is_active ? 'deactivated' : 'activated');
  return { organization: serializeOrg(getOrganization(id)) };
});

route.delete('/api/organizations/:id', { roles: ['super_admin'] }, ctx => {
  const id = parseId(ctx.params.id);
  const org = getOrganization(id);
  if (Number(ctx.user.org_id) === id) throw new ApiError(409, 'You cannot delete the organization you belong to.', 'conflict');
  if (get('SELECT COUNT(*) AS n FROM organizations').n <= 1) throw new ApiError(409, 'At least one organization must remain.', 'conflict');
  transaction(() => {
    run('DELETE FROM organizations WHERE id = ?', id);
    audit(null, ctx.user.id, 'delete', 'organization', id, org.name);
  });
  return { ok: true };
});

/* ------------------------------- departments ------------------------------ */

const DEPT_RULES = {
  name: { min: 2, max: 80, label: 'Department name' },
  code: { min: 2, max: 10, pattern: /^[A-Za-z0-9]+$/, message: 'Letters and numbers only.', label: 'Code' },
  prefix: { min: 2, max: 6, pattern: /^[A-Za-z0-9]+$/, message: 'Letters and numbers only (2–6 characters).', label: 'Prefix' },
  icon: { required: false, max: 30, default: 'layers' },
  color: { required: false, pattern: /^#[0-9a-fA-F]{6}$/, message: 'Use a hex color like #4f46e5.', default: '#4f46e5' },
  avgServiceMinutes: { type: 'integer', min: 1, max: 120, label: 'Average service time' },
  description: { required: false, max: 300, default: '' },
  isActive: { type: 'boolean', required: false, default: true }
};

function deptDetail(dept) {
  return all('SELECT * FROM counters WHERE dept_id = ? ORDER BY id', dept.id).map(c => ({
    id: c.id, name: c.name, code: c.code, location: c.location || '', isActive: !!c.is_active, staff: staffForCounter(c.id)
  }));
}

route.get('/api/departments', ctx => {
  const orgId = orgFor(ctx);
  const search = `%${(ctx.query.search || '').trim()}%`;
  let sql = 'SELECT * FROM departments WHERE org_id = ? AND (name LIKE ? OR code LIKE ?)';
  if (ctx.query.active === 'active') sql += ' AND is_active = 1';
  if (ctx.query.active === 'inactive') sql += ' AND is_active = 0';
  return { departments: all(sql + ' ORDER BY name', orgId, search, search).map(d => serializeDept(d)) };
});

route.get('/api/departments/:id', ctx => {
  const dept = getDepartment(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, dept.org_id);
  return { department: serializeDept(dept), counters: deptDetail(dept) };
});

route.post('/api/departments', { roles: ADMINS }, ctx => {
  const orgId = orgFor(ctx);
  getOrganization(orgId);
  const v = validate(ctx.body, DEPT_RULES);
  const code = v.code.toUpperCase();
  if (get('SELECT 1 FROM departments WHERE org_id=? AND code=?', orgId, code)) throw conflict('code', 'That code is already used by another department.');
  const res = run(
    `INSERT INTO departments (org_id, name, code, description, icon, color, prefix, avg_service_minutes, is_active)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    orgId, v.name, code, v.description, v.icon, v.color, v.prefix.toUpperCase(), v.avgServiceMinutes, flag(v.isActive));
  const id = Number(res.lastInsertRowid);
  audit(orgId, ctx.user.id, 'create', 'department', id, v.name);
  broadcast('departments', { action: 'created', id }, orgId);
  return { status: 201, department: serializeDept(getDepartment(id)) };
});

route.put('/api/departments/:id', { roles: ADMINS }, ctx => {
  const dept = getDepartment(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, dept.org_id);
  const v = validate(ctx.body, DEPT_RULES);
  const code = v.code.toUpperCase();
  if (get('SELECT 1 FROM departments WHERE org_id=? AND code=? AND id<>?', dept.org_id, code, dept.id)) {
    throw conflict('code', 'That code is already used by another department.');
  }
  run(`UPDATE departments SET name=?, code=?, description=?, icon=?, color=?, prefix=?, avg_service_minutes=?, is_active=? WHERE id=?`,
    v.name, code, v.description, v.icon, v.color, v.prefix.toUpperCase(), v.avgServiceMinutes, flag(v.isActive), dept.id);
  audit(dept.org_id, ctx.user.id, 'update', 'department', dept.id, v.name);
  broadcast('departments', { action: 'updated', id: dept.id }, dept.org_id);
  return { department: serializeDept(getDepartment(dept.id)) };
});

route.post('/api/departments/:id/toggle', { roles: ADMINS }, ctx => {
  const dept = getDepartment(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, dept.org_id);
  run('UPDATE departments SET is_active = ? WHERE id = ?', dept.is_active ? 0 : 1, dept.id);
  audit(dept.org_id, ctx.user.id, 'toggle', 'department', dept.id, `${dept.name} ${dept.is_active ? 'disabled' : 'enabled'}`);
  broadcast('departments', { action: 'toggled', id: dept.id }, dept.org_id);
  return { department: serializeDept(getDepartment(dept.id)) };
});

route.delete('/api/departments/:id', { roles: ADMINS }, ctx => {
  const dept = getDepartment(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, dept.org_id);
  run('DELETE FROM departments WHERE id = ?', dept.id);
  audit(dept.org_id, ctx.user.id, 'delete', 'department', dept.id, dept.name);
  broadcast('departments', { action: 'deleted', id: dept.id }, dept.org_id);
  return { ok: true };
});

/* -------------------------------- counters -------------------------------- */

function serializeCounter(c) {
  const dept = get('SELECT name, color FROM departments WHERE id = ?', c.dept_id);
  const current = get(
    `SELECT id, token_number, status FROM tokens WHERE counter_id=? AND issued_date=? AND status IN ('called','serving')
     ORDER BY id DESC LIMIT 1`, c.id, today());
  return {
    id: c.id,
    org_id: c.org_id,
    dept_id: c.dept_id,
    deptId: c.dept_id,
    name: c.name,
    code: c.code,
    location: c.location || '',
    isActive: !!c.is_active,
    deptName: dept ? dept.name : '',
    deptColor: dept ? dept.color : '#4f46e5',
    staff: staffForCounter(c.id),
    currentToken: current || null,
    servedToday: get(`SELECT COUNT(*) AS n FROM tokens WHERE counter_id=? AND issued_date=? AND status='completed'`, c.id, today()).n
  };
}

route.get('/api/counters', { roles: [...ADMINS, 'staff', 'receptionist'] }, ctx => {
  const orgId = orgFor(ctx);
  let sql = 'SELECT * FROM counters WHERE org_id = ?';
  const params = [orgId];
  if (ctx.query.deptId) { sql += ' AND dept_id = ?'; params.push(Number(ctx.query.deptId)); }
  return { counters: all(sql + ' ORDER BY dept_id, id', ...params).map(serializeCounter) };
});

route.get('/api/counters/:id', { roles: [...ADMINS, 'staff', 'receptionist'] }, ctx => {
  const c = getCounter(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, c.org_id);
  return { counter: serializeCounter(c) };
});

const COUNTER_RULES = {
  name: { min: 1, max: 60, label: 'Counter name' },
  code: { min: 1, max: 10, label: 'Counter code' },
  location: { required: false, max: 120, default: '' },
  isActive: { type: 'boolean', required: false, default: true }
};

route.post('/api/counters', { roles: ADMINS }, ctx => {
  const { deptId } = validate(ctx.body, { deptId: { type: 'integer', min: 1, label: 'Department' } });
  const dept = getDepartment(deptId);
  assertOrgAccess(ctx.user, dept.org_id);
  const v = validate(ctx.body, COUNTER_RULES);
  const code = v.code.toUpperCase();
  if (get('SELECT 1 FROM counters WHERE dept_id=? AND code=?', dept.id, code)) throw conflict('code', 'That code is already used in this department.');
  const res = run('INSERT INTO counters (org_id, dept_id, name, code, location, is_active) VALUES (?,?,?,?,?,?)',
    dept.org_id, dept.id, v.name, code, v.location, flag(v.isActive));
  const id = Number(res.lastInsertRowid);
  audit(dept.org_id, ctx.user.id, 'create', 'counter', id, `${v.name} (${dept.name})`);
  broadcast('counters', { action: 'created', id }, dept.org_id);
  return { status: 201, counter: serializeCounter(getCounter(id)) };
});

route.put('/api/counters/:id', { roles: ADMINS }, ctx => {
  const c = getCounter(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, c.org_id);
  const v = validate(ctx.body, COUNTER_RULES);
  const code = v.code.toUpperCase();
  if (get('SELECT 1 FROM counters WHERE dept_id=? AND code=? AND id<>?', c.dept_id, code, c.id)) throw conflict('code', 'That code is already used in this department.');
  run('UPDATE counters SET name=?, code=?, location=?, is_active=? WHERE id=?', v.name, code, v.location, flag(v.isActive), c.id);
  audit(c.org_id, ctx.user.id, 'update', 'counter', c.id, v.name);
  broadcast('counters', { action: 'updated', id: c.id }, c.org_id);
  return { counter: serializeCounter(getCounter(c.id)) };
});

route.post('/api/counters/:id/toggle', { roles: ADMINS }, ctx => {
  const c = getCounter(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, c.org_id);
  run('UPDATE counters SET is_active = ? WHERE id = ?', c.is_active ? 0 : 1, c.id);
  audit(c.org_id, ctx.user.id, 'toggle', 'counter', c.id, `${c.name} ${c.is_active ? 'disabled' : 'enabled'}`);
  broadcast('counters', { action: 'toggled', id: c.id }, c.org_id);
  return { counter: serializeCounter(getCounter(c.id)) };
});

route.delete('/api/counters/:id', { roles: ADMINS }, ctx => {
  const c = getCounter(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, c.org_id);
  run('DELETE FROM counters WHERE id = ?', c.id);
  audit(c.org_id, ctx.user.id, 'delete', 'counter', c.id, c.name);
  broadcast('counters', { action: 'deleted', id: c.id }, c.org_id);
  return { ok: true };
});

route.put('/api/counters/:id/assign', { roles: ADMINS }, ctx => {
  const c = getCounter(parseId(ctx.params.id));
  assertOrgAccess(ctx.user, c.org_id);
  const { staffIds } = validate(ctx.body, { staffIds: { type: 'array', required: false, default: [], label: 'Staff' } });
  const ids = [...new Set(staffIds.map(Number).filter(Number.isInteger))];
  for (const sid of ids) {
    const u = get("SELECT id FROM users WHERE id=? AND org_id=? AND role='staff'", sid, c.org_id);
    if (!u) throw new ApiError(422, `User ${sid} is not a staff member of this organization.`, 'validation_error');
  }
  transaction(() => {
    run('DELETE FROM staff_counters WHERE counter_id = ?', c.id);
    for (const sid of ids) run('INSERT INTO staff_counters (staff_id, counter_id) VALUES (?,?)', sid, c.id);
    audit(c.org_id, ctx.user.id, 'assign', 'counter', c.id, `${ids.length} staff assigned to ${c.name}`);
  });
  broadcast('counters', { action: 'assigned', id: c.id }, c.org_id);
  return { counter: serializeCounter(getCounter(c.id)) };
});

