export class ApiError extends Error {
  constructor(status, payload = {}) {
    const error = payload.error || {};
    super(error.message || `Request failed (${status})`);
    this.status = status;
    this.code = error.code || 'error';
    this.details = error.details || null;
  }
}

export async function request(path, options = {}) {
  const { method = 'GET', body, headers = {} } = options;
  const config = {
    method,
    credentials: 'same-origin',
    headers: { ...headers }
  };
  if (body !== undefined) {
    config.headers['Content-Type'] = 'application/json';
    config.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, config);
  } catch {
    throw new ApiError(0, { error: { message: 'Cannot reach the server. Check that it is running.' } });
  }

  const text = await response.text();
  let data = {};
  if (text) {
    try { data = JSON.parse(text); } catch { data = {}; }
  }

  if (!response.ok) {
    if (response.status === 401 && !path.includes('/auth/login')) {
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    throw new ApiError(response.status, data);
  }
  return data;
}

export const api = {
  get: (path, query = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, value);
    }
    const qs = params.toString();
    return request(path + (qs ? `?${qs}` : ''));
  },
  post: (path, body = {}) => request(path, { method: 'POST', body }),
  put: (path, body = {}) => request(path, { method: 'PUT', body }),
  patch: (path, body = {}) => request(path, { method: 'PATCH', body }),
  del: (path, query = {}) => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') params.set(k, v); });
    const qs = params.toString();
    return request(path + (qs ? `?${qs}` : ''), { method: 'DELETE' });
  }
};

export default api;
