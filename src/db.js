'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword, slugify } = require('./crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'queueless.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS organizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'university',
  address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  accent TEXT DEFAULT '#4f46e5',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('super_admin','admin','staff','student','receptionist')),
  full_name TEXT NOT NULL,
  user_code TEXT DEFAULT '',
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  phone TEXT DEFAULT '',
  avatar_color TEXT DEFAULT '#4f46e5',
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_users_org_role ON users(org_id, role);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT DEFAULT '',
  icon TEXT DEFAULT 'layers',
  color TEXT DEFAULT '#4f46e5',
  prefix TEXT NOT NULL,
  avg_service_minutes INTEGER NOT NULL DEFAULT 5,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(org_id, code)
);

CREATE TABLE IF NOT EXISTS counters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  dept_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  location TEXT DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(dept_id, code)
);

CREATE TABLE IF NOT EXISTS staff_counters (
  staff_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  counter_id INTEGER NOT NULL REFERENCES counters(id) ON DELETE CASCADE,
  PRIMARY KEY (staff_id, counter_id)
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_no TEXT NOT NULL,
  full_name TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  program TEXT DEFAULT '',
  year_level TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(org_id, student_no)
);

CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  dept_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  counter_id INTEGER REFERENCES counters(id) ON DELETE SET NULL,
  student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
  issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  token_number TEXT NOT NULL,
  seq INTEGER NOT NULL,
  issued_date TEXT NOT NULL DEFAULT (date('now')),
  source TEXT NOT NULL DEFAULT 'online' CHECK(source IN ('online','walkin','admin')),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','called','serving','completed','skipped','cancelled')),
  priority INTEGER NOT NULL DEFAULT 0,
  visit_reason TEXT DEFAULT '',
  visitor_name TEXT DEFAULT '',
  visitor_phone TEXT DEFAULT '',
  called_at TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(dept_id, issued_date, seq)
);
CREATE INDEX IF NOT EXISTS idx_tokens_queue ON tokens(dept_id, status, priority, seq);
CREATE INDEX IF NOT EXISTS idx_tokens_date ON tokens(issued_date);
CREATE INDEX IF NOT EXISTS idx_tokens_student ON tokens(student_id);

CREATE TABLE IF NOT EXISTS queue_settings (
  org_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  avg_service_minutes INTEGER NOT NULL DEFAULT 5,
  max_queue_size INTEGER NOT NULL DEFAULT 100,
  auto_call INTEGER NOT NULL DEFAULT 0,
  token_expiry_minutes INTEGER NOT NULL DEFAULT 60,
  show_position INTEGER NOT NULL DEFAULT 1,
  working_hours_start TEXT NOT NULL DEFAULT '08:00',
  working_hours_end TEXT NOT NULL DEFAULT '17:00',
  support_email TEXT DEFAULT '',
  announcements TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'info' CHECK(type IN ('info','success','warning','danger')),
  link TEXT DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  details TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
`;

db.exec(SCHEMA);

// Lightweight forward migration for databases created by earlier builds.
const studentColumns = db.prepare('PRAGMA table_info(students)').all().map(c => c.name);
if (!studentColumns.includes('full_name')) db.exec("ALTER TABLE students ADD COLUMN full_name TEXT DEFAULT ''");
if (!studentColumns.includes('phone')) db.exec("ALTER TABLE students ADD COLUMN phone TEXT DEFAULT ''");
const userColumns = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!userColumns.includes('user_code')) db.exec("ALTER TABLE users ADD COLUMN user_code TEXT DEFAULT ''");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_user_code ON users(user_code) WHERE user_code <> ''");

function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}

function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}

function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function audit(orgId, actorId, action, entity, entityId, details = '') {
  run(
    'INSERT INTO audit_logs (org_id, actor_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?)',
    orgId ?? null,
    actorId ?? null,
    action,
    entity,
    entityId ?? null,
    String(details)
  );
}

/* ------------------------------------------------------------------ *
 * Initial workspace — runs once on a brand new database.
 *
 * Only the real organization structure and its service departments are
 * created here. There are no demo users, visitors or tokens: every
 * account is created by the person themselves through registration.
 * ------------------------------------------------------------------ */

const SERVICE_DEPARTMENTS = [
  ['Admissions', 'ADM', 'Undergraduate and graduate admissions services', 'user-plus', '#4f46e5', 'ADM', 7],
  ['Accounts & Finance', 'ACC', 'Fee payments, refunds and financial aid', 'credit-card', '#0d9488', 'ACC', 6],
  ['Examination Department', 'EXM', 'Exam registration, results and certificates', 'clipboard-check', '#7c3aed', 'EXM', 5],
  ['Student Affairs', 'STU', 'Student welfare, clubs and housing', 'users', '#db2777', 'STU', 8],
  ['IT Support', 'ITS', 'Accounts, campus network and device help', 'monitor', '#2563eb', 'ITS', 4],
  ['Registrar Office', 'REG', 'Enrollment records and official documents', 'file-text', '#ea580c', 'REG', 9],
  ['Library', 'LIB', 'Borrowing, reservations and library access', 'library', '#059669', 'LIB', 3]
];

function seed() {
  const existing = get('SELECT COUNT(*) AS c FROM organizations');
  if (existing.c > 0) return;

  transaction(() => {
    const result = run(
      `INSERT INTO organizations (name, slug, type, address, city, phone, email, accent)
       VALUES (?,?,?,?,?,?,?,?)`,
      'Salim Habib University', 'salim-habib-university', 'university',
      'Main Campus, Shahrah-e-Quaid-e-Azam', '', '', 'info@shu.edu.pk', '#4f46e5'
    );
    const orgId = Number(result.lastInsertRowid);

    run(
      `INSERT INTO queue_settings (org_id, avg_service_minutes, max_queue_size, auto_call,
        token_expiry_minutes, show_position, working_hours_start, working_hours_end, support_email, announcements)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      orgId, 6, 120, 0, 90, 1, '08:00', '17:00', 'support@shu.edu.pk',
      'Welcome to Salim Habib University. Please arrive 5 minutes before your token is called.'
    );

    for (const [name, code, description, icon, color, prefix, avg] of SERVICE_DEPARTMENTS) {
      run(
        `INSERT INTO departments (org_id, name, code, description, icon, color, prefix, avg_service_minutes)
         VALUES (?,?,?,?,?,?,?,?)`,
        orgId, name, code, description, icon, color, prefix, avg
      );
    }

    audit(orgId, null, 'system', 'organization', orgId, 'Salim Habib University workspace created');
  });
}

seed();

module.exports = {
  db,
  all,
  get,
  run,
  transaction,
  audit,
  DB_PATH,
  slugify
};
