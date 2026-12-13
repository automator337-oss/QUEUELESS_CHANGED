import { api } from './api.js';
import { store } from './store.js';
import { icon, initials } from './icons.js';
import { esc, toast, openModal, formModal, relativeTime } from './ui.js';
import { navigate, renderRoute } from './router.js';

const ALL = ['super_admin', 'admin', 'staff', 'receptionist', 'student'];
const MANAGEMENT = ['admin', 'super_admin'];
const OPERATIONS = ['staff', 'receptionist', 'admin', 'super_admin'];

function navItem(path, label, iconName, count = null) {
  return `<button class="nav-item" data-path="${path}">
    <span class="ni">${icon(iconName, 17)}</span><span>${esc(label)}</span>
    ${count !== null && count > 0 ? `<span class="nav-count">${count}</span>` : ''}
  </button>`;
}

function navMarkup() {
  const role = store.get('user')?.role;
  const groups = [];

  const overview = [navItem('/dashboard', 'Dashboard', 'dashboard')];
  if (OPERATIONS.includes(role)) overview.push(navItem('/live-queue', 'Live queue', 'activity'));
  overview.push(navItem('/queue-board', 'Display board', 'monitor'));
  if (MANAGEMENT.includes(role)) overview.push(navItem('/reports', 'Analytics', 'chart'));
  groups.push(['Overview', overview]);

  const service = [];
  if (role === 'student') {
    service.push(navItem('/generate-token', 'Get a token', 'ticket'));
    service.push(navItem('/my-tokens', 'My tokens', 'clipboard'));
  }
  if (['receptionist', ...MANAGEMENT].includes(role)) service.push(navItem('/walk-in', 'Walk-in desk', 'user-plus'));
  if (OPERATIONS.includes(role)) service.push(navItem('/history', 'Queue history', 'list'));
  if (service.length) groups.push(['Service', service]);

  const admin = [];
  if (role === 'super_admin') admin.push(navItem('/organizations', 'Organizations', 'building2'));
  if (MANAGEMENT.includes(role)) {
    admin.push(navItem('/departments', 'Departments', 'layers'));
    admin.push(navItem('/counters', 'Counters', 'monitor'));
    admin.push(navItem('/staff', 'Staff & accounts', 'users'));
    admin.push(navItem('/students', 'Students & visitors', 'user'));
    admin.push(navItem('/settings', 'System settings', 'settings'));
  }
  if (admin.length) groups.push(['Administration', admin]);

  const account = [navItem('/notifications', 'Notifications', 'bell', store.get('unread')), navItem('/profile', 'My profile', 'user')];
  groups.push(['Account', account]);

  return groups.map(([label, items]) => `<div class="nav-group"><div class="nav-label">${label}</div>${items.join('')}</div>`).join('');
}

function orgLabel() {
  const user = store.get('user');
  if (user?.role === 'super_admin') return store.get('activeOrgName') || 'All organizations';
  return user?.orgName || 'Workspace';
}

export function renderShell() {
  const user = store.get('user');
  const app = document.getElementById('app');
  const isSuper = user.role === 'super_admin';

  app.innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar">
      <div class="sidebar-head">
        <span class="brand-mark">Q</span>
        <span class="brand-name">QUEUELESS<small>Queue intelligence</small></span>
      </div>
      ${isSuper
        ? `<button class="sidebar-org" id="org-switch" style="width:calc(100% - 28px);cursor:pointer;text-align:left">
             <span class="org-avatar">${icon('building2', 16)}</span>
             <span style="min-width:0;flex:1"><strong id="sidebar-org-name">${esc(orgLabel())}</strong><span>Super admin workspace</span></span>
             ${icon('chevron-down', 14)}
           </button>`
        : `<div class="sidebar-org">
             <span class="org-avatar">${icon('building', 16)}</span>
             <span style="min-width:0"><strong title="${esc(user.orgName)}">${esc(user.orgName)}</strong><span>${esc(user.orgType.replace('_', ' '))}</span></span>
           </div>`}
      <nav class="sidebar-nav" id="sidebar-nav">${navMarkup()}</nav>
      <div class="sidebar-foot">
        <div class="sidebar-user">
          <span class="avatar avatar-sm" style="background:${esc(user.avatarColor)}">${esc(initials(user.fullName))}</span>
          <span class="meta"><strong>${esc(user.fullName)}</strong><span>${esc(user.role.replace('_', ' '))}${user.idNumber ? ` · ${esc(user.idNumber)}` : ''}</span></span>
          <button class="icon-btn-dark" data-logout title="Sign out">${icon('log-out', 16)}</button>
        </div>
      </div>
    </aside>
    <div class="overlay" id="sidebar-overlay"></div>
    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <button class="icon-btn mobile-menu" id="mobile-menu">${icon('menu', 18)}</button>
          <div class="crumb"><span>QUEUELESS</span><span class="crumb-sep">/</span><strong id="crumb-current">Dashboard</strong></div>
        </div>
        <div class="topbar-right">
          <div class="top-search">${icon('search', 16)}<input id="global-search" placeholder="Search tokens, visitors…" value=""></div>
          <span class="live-pill" title="Live updates connected"><span class="live-dot"></span>Live</span>
          <button class="icon-btn" id="notif-btn" title="Notifications">${icon('bell', 18)}<span class="notif-dot ${store.get('unread') ? '' : 'hidden'}" id="notif-count">${store.get('unread') || ''}</span></button>
          <button class="top-avatar" id="top-avatar" style="background:${esc(user.avatarColor)}" title="My profile">${esc(initials(user.fullName))}</button>
        </div>
      </header>
      <div id="notif-popover" class="notif-popover hidden"></div>
      <div class="content" id="view"></div>
    </main>
  </div>`;

  mountShell();
}

function mountShell() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');

  document.getElementById('mobile-menu')?.addEventListener('click', () => {
    sidebar.classList.add('open');
    overlay.classList.add('show');
  });
  overlay.addEventListener('click', () => {
    sidebar.classList.remove('open');
    overlay.classList.remove('show');
  });
  sidebar.querySelectorAll('.nav-item').forEach(item => item.addEventListener('click', () => {
    navigate(item.dataset.path);
    sidebar.classList.remove('open');
    overlay.classList.remove('show');
  }));

  document.getElementById('top-avatar').onclick = () => navigate('/profile');
  document.querySelectorAll('[data-logout]').forEach(btn => btn.onclick = logout);

  const search = document.getElementById('global-search');
  search.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const term = search.value.trim();
    const role = store.get('user').role;
    if (role === 'student') {
      window._genSearch = term;
      navigate('/generate-token');
    } else {
      window._histSearch = term;
      window._histPage = 1;
      navigate('/history');
    }
  });

  const notifBtn = document.getElementById('notif-btn');
  const popover = document.getElementById('notif-popover');
  notifBtn.onclick = e => {
    e.stopPropagation();
    popover.classList.toggle('hidden');
    if (!popover.classList.contains('hidden')) renderPopover();
  };
  document.addEventListener('click', e => {
    if (!popover.contains(e.target) && e.target !== notifBtn && !notifBtn.contains(e.target)) popover.classList.add('hidden');
  });

  document.getElementById('org-switch')?.addEventListener('click', openOrgSwitcher);

  renderNavCounts();
  store.on('change:unread', () => { renderNavCounts(); renderBadge(); if (!popover.classList.contains('hidden')) renderPopover(); });
  store.on('change:notifications', () => { renderNavCounts(); renderBadge(); });
  store.on('change:activeOrgName', () => {
    const label = document.getElementById('sidebar-org-name');
    if (label) label.textContent = orgLabel();
  });
}

function renderNavCounts() {
  const unread = store.get('unread') || 0;
  const item = document.querySelector('.nav-item[data-path="/notifications"]');
  if (!item) return;
  let count = item.querySelector('.nav-count');
  if (unread) {
    if (!count) {
      count = document.createElement('span');
      count.className = 'nav-count';
      item.appendChild(count);
    }
    count.textContent = unread;
  } else count?.remove();
}

function renderBadge() {
  const badge = document.getElementById('notif-count');
  if (!badge) return;
  const unread = store.get('unread') || 0;
  badge.textContent = unread;
  badge.classList.toggle('hidden', !unread);
}

function renderPopover() {
  const popover = document.getElementById('notif-popover');
  if (!popover) return;
  const items = store.get('notifications').slice(0, 8);
  popover.innerHTML = `<div class="card-head"><div><h3>Notifications</h3><p>${store.get('unread') || 0} unread</p></div>
      <button class="btn btn-link" id="pop-read-all">Mark all read</button></div>
    <div class="notif-list">${items.map(n => `<div class="notif-item ${n.isRead ? '' : 'unread'}" data-pop-notif="${n.id}" data-link="${esc(n.link)}">
      <span class="ni" style="background:${n.type === 'success' ? 'var(--success-soft)' : n.type === 'warning' ? 'var(--warning-soft)' : 'var(--primary-soft)'}">${icon(n.type === 'success' ? 'checkcircle' : n.type === 'warning' ? 'alert' : 'info', 16)}</span>
      <div style="min-width:0"><strong>${esc(n.title)}</strong><p>${esc(n.body)}</p><time>${esc(relativeTime(n.createdAt))}</time></div>
    </div>`).join('') || '<div class="empty-state"><h4>No notifications</h4><p>You are all caught up.</p></div>'}</div>`;

  popover.querySelector('#pop-read-all').onclick = async () => {
    await api.post('/api/notifications/read-all', {});
    await store.refreshNotifications();
    renderPopover();
    toast('All caught up', 'Notifications marked as read.', 'success');
  };
  popover.querySelectorAll('[data-pop-notif]').forEach(item => item.onclick = async () => {
    const id = Number(item.dataset.popNotif);
    if (!item.classList.contains('unread')) {
      popover.classList.add('hidden');
      goToLink(item.dataset.link);
      return;
    }
    await api.post(`/api/notifications/${id}/read`, {});
    await store.refreshNotifications();
    popover.classList.add('hidden');
    goToLink(item.dataset.link);
  });
}

function goToLink(link) {
  if (!link || !link.startsWith('#/')) return;
  navigate(link.slice(1));
}

async function openOrgSwitcher() {
  const orgs = (await api.get('/api/organizations')).organizations;
  let selected = Number(store.get('activeOrgId'));
  const modal = openModal({
    title: 'Switch workspace',
    subtitle: 'Choose which organization to administer.',
    size: 'narrow',
    body: `<div class="stack">${orgs.map(o => `<label class="checkline" style="padding:11px;border:1px solid var(--border);border-radius:9px;cursor:pointer">
      <input type="radio" name="org" value="${o.id}" ${Number(o.id) === selected ? 'checked' : ''}>
      <span style="flex:1"><strong class="small">${esc(o.name)}</strong><span class="small muted" style="display:block">${esc(o.type.replace('_', ' '))} · ${esc(o.city || 'No city')}</span></span>
    </label>`).join('')}</div>`,
    footer: '<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-save>Use workspace</button>'
  });
  modal.el.querySelectorAll('input[name="org"]').forEach(radio => radio.onchange = () => { selected = Number(radio.value); });
  modal.el.querySelector('[data-cancel]').onclick = modal.close;
  modal.el.querySelector('[data-save]').onclick = async () => {
    const org = orgs.find(o => Number(o.id) === selected);
    store.set('activeOrgId', selected);
    store.set('activeOrgName', org?.name || '');
    modal.close();
    await renderRoute();
    toast('Workspace switched', org?.name || '', 'success');
  };
}

async function logout() {
  const ok = await import('./ui.js').then(({ confirmDialog }) => confirmDialog({
    title: 'Sign out?', message: 'You will need to sign in again to continue.', confirmLabel: 'Sign out'
  }));
  if (ok) window.dispatchEvent(new CustomEvent('auth:logout'));
}

export function updateNavActive(path) {
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.path === path));
}

export default { renderShell, updateNavActive };
