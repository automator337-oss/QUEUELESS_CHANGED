'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { get, run } = require('./db');
const { randomToken } = require('./crypto');
const { ApiError } = require('./validate');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY = 1024 * 1024;

const routes = [];

function register(method, routePath, options, handler) {
  if (typeof options === 'function') {
    handler = options;
    options = {};
  }
  const names = [];
  const parts = routePath.split('/').filter(Boolean).map(part => {
    if (part.startsWith(':')) {
      names.push(part.slice(1));
      return '([^/]+)';
    }
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  routes.push({
    method: method.toUpperCase(),
    pattern: new RegExp(`^/${parts.join('/')}/?$`),
    names,
    options,
    handler
  });
}

const route = {
  get: (p, o, h) => register('GET', p, o, h),
  post: (p, o, h) => register('POST', p, o, h),
  put: (p, o, h) => register('PUT', p, o, h),
  patch: (p, o, h) => register('PATCH', p, o, h),
  delete: (p, o, h) => register('DELETE', p, o, h)
};

function parseCookies(header = '') {
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(value);
  }
  return result;
}

function resolveUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies.ql_session;
  if (!token) return null;
  const user = get(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > datetime('now') AND u.is_active = 1`,
    token
  );
  if (!user) return null;
  return user;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new ApiError(413, 'Request body is too large.', 'payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(new ApiError(400, 'Request body must be a JSON object.', 'bad_request'));
        }
        resolve(parsed);
      } catch {
        reject(new ApiError(400, 'Malformed JSON in request body.', 'bad_request'));
      }
    });
    req.on('error', reject);
  });
}

function json(res, status, data, extraHeaders = {}) {
  if (res.headersSent) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

function sendError(res, err) {
  if (res.headersSent) {
    try { res.end(); } catch { /* ignore */ }
    return;
  }
  const status = err instanceof ApiError ? err.status : 500;
  const body = {
    error: {
      code: err instanceof ApiError ? err.code : 'internal_error',
      message: status === 500 ? 'Something went wrong. Please try again.' : err.message,
      details: err.details || null
    }
  };
  if (status === 500) console.error('[server error]', err);
  json(res, status, body);
}

function hasRole(user, roles) {
  if (!roles || roles.length === 0) return true;
  return roles.includes(user.role);
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  let matched = null;
  let params = {};

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = r.pattern.exec(pathname);
    if (!match) continue;
    if (r.options.superOnly) {
      // checked after user resolution below
    }
    params = {};
    r.names.forEach((name, i) => { params[name] = decodeURIComponent(match[i + 1]); });
    matched = r;
    break;
  }

  if (!matched) {
    return json(res, 404, { error: { code: 'not_found', message: 'Endpoint not found.', details: null } });
  }

  const user = resolveUser(req);
  req._user = user;

  if (matched.options.auth !== false && !user) {
    return json(res, 401, { error: { code: 'unauthorized', message: 'Please sign in to continue.', details: null } });
  }
  if (user) {
    if (matched.options.superOnly && user.role !== 'super_admin') {
      return json(res, 403, { error: { code: 'forbidden', message: 'Super administrator access is required.', details: null } });
    }
    if (!hasRole(user, matched.options.roles)) {
      return json(res, 403, { error: { code: 'forbidden', message: 'You do not have permission to do that.', details: null } });
    }
  }

  const query = Object.fromEntries(url.searchParams.entries());
  const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {};

  const ctx = {
    req, res, params, query, body, user,
    orgId: user && user.org_id ? user.org_id : (query.orgId ? Number(query.orgId) : null),
    sessionToken: parseCookies(req.headers.cookie).ql_session
  };

  try {
    const result = await matched.handler(ctx);
    if (result && result.stream) return; // handler took over the response
    const payload = result && Object.prototype.hasOwnProperty.call(result, 'data')
      ? result.data
      : result
        ? Object.fromEntries(Object.entries(result).filter(([key]) => !['stream', 'status', 'headers'].includes(key)))
        : { ok: true };
    json(res, result?.status || 200, payload, result?.headers || {});
  } catch (err) {
    sendError(res, err);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8'
};

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';

  let filePath = path.resolve(PUBLIC_DIR, '.' + pathname);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    return json(res, 403, { error: { code: 'forbidden', message: 'Access denied.' } });
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    // SPA fallback for extension-less routes
    if (!path.extname(pathname)) filePath = path.join(PUBLIC_DIR, 'index.html');
    else return json(res, 404, { error: { code: 'not_found', message: 'File not found.' } });
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ['html', 'js', 'mjs', 'css'].includes(ext.slice(1)) ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff'
  });
  fs.createReadStream(filePath).pipe(res);
}

function createServer() {
  return async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
      } else {
        serveStatic(req, res, url);
      }
    } catch (err) {
      sendError(res, err);
    }
  };
}

function cleanupSessions() {
  run('DELETE FROM sessions WHERE expires_at < datetime(\'now\', \'-1 day\')');
}

module.exports = { route, createServer, json, sendError, parseCookies, resolveUser, cleanupSessions, register };
