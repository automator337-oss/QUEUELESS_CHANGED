import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, toast, emptyState, relativeTime, fmtDateTime } from '../ui.js';
import { navigate, refresh } from '../router.js';

const TYPE_ICONS = {
  success: 'checkcircle', info: 'info', warning: 'alert', error: 'alert', token: 'ticket'
};

function typeColor(type) {
  return ({ success: 'var(--success-soft)', info: 'var(--info-soft)', warning: 'var(--warning-soft)', error: 'var(--danger-soft)', token: 'var(--primary-soft)' })[type] || 'var(--surface-3)';
}

function typeText(type) {
  return ({ success: 'var(--success)', info: 'var(--info)', warning: 'var(--warning)', error: 'var(--danger)', token: 'var(--primary)' })[type] || 'var(--text-2)';
}

export default {
  async render() {
    const { notifications, unread } = await api.get('/api/notifications', { limit: 60 });
    window._notifications = notifications;
    const items = notifications.map(n => `<div class="notif-item ${n.isRead ? '' : 'unread'}" data-notif="${n.id}" data-link="${esc(n.link)}">
      <span class="ni" style="background:${typeColor(n.type)};color:${typeText(n.type)}">${icon(TYPE_ICONS[n.type] || 'bell', 17)}</span>
      <div style="min-width:0;flex:1">
        <div class="flex gap-8 wrap"><strong>${esc(n.title)}</strong>${n.isRead ? '' : '<span class="badge badge-active"><span class="dot"></span>New</span>'}</div>
        <p>${esc(n.body)}</p>
        <time title="${esc(fmtDateTime(n.createdAt))}">${esc(relativeTime(n.createdAt))}</time>
      </div>
      <div class="flex gap-6" style="align-self:center">
        ${n.isRead ? '' : `<button class="btn btn-icon btn-sm" data-read="${n.id}" title="Mark as read">${icon('check', 13)}</button>`}
        <button class="btn btn-icon btn-sm btn-danger" data-delete="${n.id}" title="Delete">${icon('trash', 13)}</button>
      </div>
    </div>`).join('');

    return `<div class="page-head">
      <div><h1>Notifications</h1><p>${unread ? `${unread} unread message${unread === 1 ? '' : 's'}` : 'You are all caught up.'}</p></div>
      <div class="page-actions">
        <button class="btn" data-read-all ${unread ? '' : 'disabled'}>${icon('check', 15)} Mark all as read</button>
      </div>
    </div>
    <div class="card">
      ${items || emptyState({ iconName: 'bell', title: 'No notifications yet', message: 'Updates about your tokens and account will appear here.' })}
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');

    const markRead = async id => {
      await api.post(`/api/notifications/${id}/read`, {});
      await store.refreshNotifications();
      await refresh();
    };

    root.querySelectorAll('[data-notif]').forEach(item => {
      item.addEventListener('click', async e => {
        if (e.target.closest('[data-read]') || e.target.closest('[data-delete]')) return;
        const id = Number(item.dataset.notif);
        if (!item.classList.contains('unread')) {
          navigateFromLink(item.dataset.link);
          return;
        }
        await markRead(id);
        navigateFromLink(item.dataset.link);
      });
    });

    root.querySelectorAll('[data-read]').forEach(btn => btn.onclick = async e => {
      e.stopPropagation();
      await markRead(btn.dataset.read);
      toast('Marked as read', '', 'success');
    });

    root.querySelectorAll('[data-delete]').forEach(btn => btn.onclick = async e => {
      e.stopPropagation();
      try {
        await api.del(`/api/notifications/${btn.dataset.delete}`);
        await store.refreshNotifications();
        await refresh();
        toast('Notification removed', '', 'success');
      } catch (err) { toast('Cannot delete', err.message, 'error'); }
    });

    root.querySelector('[data-read-all]')?.addEventListener('click', async () => {
      await api.post('/api/notifications/read-all', {});
      await store.refreshNotifications();
      await refresh();
      toast('All caught up', 'Notifications marked as read.', 'success');
    });
  }
};

function navigateFromLink(link) {
  if (!link) return;
  const path = link.startsWith('#') ? link.slice(1) : link;
  if (path.startsWith('/')) navigate(path);
}
