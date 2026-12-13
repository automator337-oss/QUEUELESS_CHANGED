import { api } from './api.js';

class Store {
  constructor() {
    this.state = {
      user: null,
      activeOrgId: 1,
      activeOrgName: '',
      me: null,
      settings: null,
      student: null,
      notifications: [],
      unread: 0,
      route: '/dashboard',
      live: true
    };
    this.listeners = new Map();
  }

  get(key) { return this.state[key]; }

  scope(extra = {}) {
    const user = this.get('user');
    return user?.role === 'super_admin'
      ? { orgId: this.get('activeOrgId') || 1, ...extra }
      : { ...extra };
  }

  set(key, value) {
    this.state[key] = value;
    this.emit(`change:${key}`, value);
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  emit(event, payload) {
    for (const handler of this.listeners.get(event) || []) {
      try { handler(payload); } catch (err) { console.error(err); }
    }
  }

  async init() {
    const data = await api.get('/api/auth/me');
    this.set('user', data.user);
    this.set('student', data.student);
    this.set('settings', data.settings);
    await this.refreshNotifications();
    return data.user;
  }

  async refreshNotifications() {
    try {
      const data = await api.get('/api/notifications', { limit: 30 });
      this.set('notifications', data.notifications);
      this.set('unread', data.unread);
    } catch { /* non-critical */ }
  }

  clear() {
    this.state.user = null;
    this.state.me = null;
    this.state.student = null;
    this.state.settings = null;
    this.state.activeOrgId = 1;
    this.state.activeOrgName = '';
    this.state.notifications = [];
    this.state.unread = 0;
  }
}

export const store = new Store();
export default store;
