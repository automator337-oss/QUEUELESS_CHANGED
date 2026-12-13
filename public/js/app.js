import { api } from './api.js';
import { store } from './store.js';
import { renderLogin } from './views/login.js';
import { renderShell } from './shell.js';
import { defineRoutes, renderRoute } from './router.js';

import dashboardView from './views/dashboard.js';
import organizationsView from './views/organizations.js';
import departmentsView from './views/departments.js';
import countersView from './views/counters.js';
import staffView from './views/staff.js';
import studentsView from './views/students.js';
import generateTokenView from './views/generate-token.js';
import liveQueueView from './views/live-queue.js';
import queueBoardView from './views/queue-board.js';
import walkInView from './views/walk-in.js';
import myTokensView from './views/my-tokens.js';
import historyView from './views/history.js';
import reportsView from './views/reports.js';
import settingsView from './views/settings.js';
import notificationsView from './views/notifications.js';
import profileView from './views/profile.js';

const app = document.getElementById('app');
let eventSource = null;
let refreshTimer = null;

const ALL = ['super_admin', 'admin', 'staff', 'receptionist', 'student'];
const ADMIN = ['admin', 'super_admin'];
const OPERATIONS = ['staff', 'receptionist', 'admin', 'super_admin'];

defineRoutes([
  { path: '/dashboard', title: 'Dashboard', roles: ALL, view: dashboardView },
  { path: '/organizations', title: 'Organizations', roles: ['super_admin'], view: organizationsView },
  { path: '/departments', title: 'Departments', roles: ADMIN, view: departmentsView },
  { path: '/counters', title: 'Counters', roles: ADMIN, view: countersView },
  { path: '/staff', title: 'Staff & accounts', roles: ADMIN, view: staffView },
  { path: '/students', title: 'Students & visitors', roles: [...ADMIN, 'receptionist'], view: studentsView },
  { path: '/generate-token', title: 'Get a token', roles: ['student'], view: generateTokenView },
  { path: '/my-tokens', title: 'My tokens', roles: ['student'], view: myTokensView },
  { path: '/live-queue', title: 'Live queue', roles: OPERATIONS, view: liveQueueView },
  { path: '/queue-board', title: 'Display board', roles: ALL, view: queueBoardView },
  { path: '/walk-in', title: 'Walk-in desk', roles: ['receptionist', ...ADMIN], view: walkInView },
  { path: '/history', title: 'Queue history', roles: OPERATIONS, view: historyView },
  { path: '/reports', title: 'Analytics', roles: ADMIN, view: reportsView },
  { path: '/settings', title: 'System settings', roles: ADMIN, view: settingsView },
  { path: '/notifications', title: 'Notifications', roles: ALL, view: notificationsView },
  { path: '/profile', title: 'My profile', roles: ALL, view: profileView }
]);

function clearViewState() {
  Object.keys(window).filter(k => k.startsWith('_') && (
    k.startsWith('_hist') || k.startsWith('_dept') || k.startsWith('_counter') ||
    k.startsWith('_staff') || k.startsWith('_student') || k.startsWith('_gen') ||
    k.startsWith('_live') || k.startsWith('_walkin') || k.startsWith('_report') ||
    k.startsWith('_audit') || k.startsWith('_notif') || k.startsWith('_org')
  )).forEach(k => { window[k] = undefined; });
}

function showBoot(message = 'Loading QUEUELESS…') {
  app.innerHTML = `<div class="boot-screen"><div class="boot-logo">Q</div><div class="boot-spinner"></div><p>${message}</p></div>`;
}

function showLogin(message = '') {
  if (eventSource) { eventSource.close(); eventSource = null; }
  if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
  store.clear();
  clearViewState();
  renderLogin(app);
  if (message) {
    const box = document.getElementById('login-error');
    if (box) { box.textContent = message; box.hidden = false; }
  }
}

async function enterApp() {
  showBoot('Preparing your workspace…');
  if (!store.get('user')) await store.init();
  try {
    if (store.get('user').role === 'super_admin') {
      const orgs = (await api.get('/api/organizations')).organizations || [];
      const active = orgs.find(o => Number(o.id) === Number(store.get('activeOrgId')));
      if (active) store.set('activeOrgName', active.name);
    }
    await store.refreshNotifications();
  } catch { /* non-critical */ }

  renderShell();
  connectLiveUpdates();

  if (!location.hash || location.hash === '#') location.hash = '/dashboard';
  await renderRoute();
}

function connectLiveUpdates() {
  if (eventSource) return;
  eventSource = new EventSource('/api/events');

  eventSource.addEventListener('token', event => {
    try {
      const payload = JSON.parse(event.data);
      store.emit('live', payload);
    } catch { /* ignore */ }
    store.refreshNotifications();
    scheduleRefresh();
  });

  for (const name of ['departments', 'counters']) {
    eventSource.addEventListener(name, () => scheduleRefresh());
  }
}

function scheduleRefresh() {
  const route = store.get('route');
  if (!['/dashboard', '/queue-board', '/live-queue', '/history', '/reports'].includes(route)) return;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    renderRoute().catch(() => {});
  }, 700);
}

window.addEventListener('hashchange', () => {
  if (!store.get('user')) return;
  renderRoute().catch(() => {});
});
window.addEventListener('auth:login', () => enterApp().catch(() => showLogin()));
window.addEventListener('auth:expired', () => showLogin('Your session has expired. Please sign in again.'));
window.addEventListener('auth:logout', async () => {
  try { await api.post('/api/auth/logout', {}); } catch { /* ignore */ }
  location.hash = '';
  showLogin();
});

async function boot() {
  showBoot();
  try {
    await store.init();
    await enterApp();
  } catch {
    showLogin();
  }
}

boot();
