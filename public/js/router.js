import { store } from './store.js';
import { icon } from './icons.js';

let routeDefs = [];
let cleanup = null;
let current = null;

export function defineRoutes(defs) {
  routeDefs = defs;
}

export function currentPath() {
  const hash = location.hash.replace(/^#/, '').split('?')[0];
  return hash.startsWith('/') ? hash : '/dashboard';
}

function match(path) {
  for (const def of routeDefs) {
    if (def.path === path) return { def, params: {} };
    if (def.path.includes(':')) {
      const dp = def.path.split('/').filter(Boolean);
      const cp = path.split('/').filter(Boolean);
      if (dp.length !== cp.length) continue;
      const params = {};
      let ok = true;
      dp.forEach((part, i) => {
        if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(cp[i]);
        else if (part !== cp[i]) ok = false;
      });
      if (ok) return { def, params };
    }
  }
  return null;
}

function allowed(def) {
  if (!def.roles) return true;
  return def.roles.includes(store.get('user')?.role);
}

function accessDenied() {
  return `<div class="card"><div class="empty-state">
    <div class="es-icon">${icon('shield', 24)}</div>
    <h4>Access restricted</h4>
    <p>Your account does not have permission to view this page.</p>
    <button class="btn btn-primary btn-sm" data-go="/dashboard">Go to dashboard</button>
  </div></div>`;
}

export async function renderRoute() {
  const path = currentPath();
  const found = match(path) || { def: routeDefs[0], params: {} };
  const def = found.def;
  const viewRoot = document.getElementById('view');
  if (!viewRoot) return;

  if (cleanup) {
    try { cleanup(); } catch { /* ignore */ }
    cleanup = null;
  }
  current = def;
  store.set('route', path);

  const crumb = document.getElementById('crumb-current');
  if (crumb) crumb.textContent = def.title || 'Dashboard';

  if (!allowed(def)) {
    viewRoot.innerHTML = accessDenied();
    viewRoot.querySelector('[data-go]')?.addEventListener('click', () => navigate('/dashboard'));
    return;
  }

  viewRoot.innerHTML = `<div class="skeleton" style="height:180px;margin-bottom:16px"></div>
    <div class="skeleton" style="height:300px"></div>`;
  try {
    const html = await def.view.render(found.params);
    viewRoot.innerHTML = html;
    const result = await def.view.mount?.(found.params);
    if (typeof result === 'function') cleanup = result;
  } catch (err) {
    console.error('[view error]', err);
    viewRoot.innerHTML = `<div class="card"><div class="empty-state">
      <div class="es-icon">${icon('alert', 24)}</div>
      <h4>This page could not load</h4>
      <p>${err.message || 'Please try again.'}</p>
      <button class="btn btn-primary btn-sm" data-retry>Try again</button>
    </div></div>`;
    viewRoot.querySelector('[data-retry]')?.addEventListener('click', renderRoute);
  }
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.path === path);
  });
}

export function navigate(path) {
  if (currentPath() === path) {
    renderRoute();
    return;
  }
  location.hash = path;
}

export function refresh() {
  return renderRoute();
}

export function currentRoute() { return current; }
