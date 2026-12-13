import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, avatar, badge, toast, confirmDialog, formModal, openModal, emptyState, fmtDate, debounce } from '../ui.js';
import { refresh } from '../router.js';

const ROLES = [
  { value: 'staff', label: 'Department staff' },
  { value: 'receptionist', label: 'Receptionists' },
  { value: 'admin', label: 'Administrators' }
];

export default {
  async render() {
    const role = window._staffRole || 'staff';
    const data = await api.get('/api/users', { ...store.scope(), role, pageSize: 200, search: window._staffSearch || '' });
    const isSuper = store.get('user').role === 'super_admin';
    const tabs = ROLES.filter(r => isSuper || r.value !== 'admin');
    const rows = data.users.map(u => `<tr>
      <td><div class="flex gap-10">${avatar(u)}<div><span class="cell-primary">${esc(u.fullName)}</span>
        <div class="small muted">${esc(u.email)}</div></div></div></td>
      <td><span class="badge badge-outline">${esc(u.role.replace('_', ' '))}</span></td>
      <td class="small">${esc(u.counters.length ? [...new Set(u.counters.map(c => c.deptName))].join(', ') : '—')}</td>
      <td>${esc(u.phone || '—')}</td>
      <td>${badge(u.isActive ? 'active' : 'inactive')}</td>
      <td class="small muted">${esc(fmtDate(u.createdAt))}</td>
      <td><div class="cell-actions">
        ${u.role === 'staff' ? `<button class="btn btn-icon btn-sm" data-counters="${u.id}" title="Assign counters">${icon('monitor', 14)}</button>` : ''}
        <button class="btn btn-icon btn-sm" data-reset="${u.id}" title="Reset password">${icon('lock', 14)}</button>
        <button class="btn btn-icon btn-sm" data-edit="${u.id}" title="Edit">${icon('edit', 14)}</button>
        <button class="btn btn-icon btn-sm" data-toggle="${u.id}" title="Toggle status">${icon(u.isActive ? 'x' : 'check', 14)}</button>
        <button class="btn btn-icon btn-sm btn-danger" data-delete="${u.id}" title="Delete">${icon('trash', 14)}</button>
      </div></td>
    </tr>`).join('');

    return `<div class="page-head">
      <div><h1>Staff & accounts</h1><p>Manage team members who operate your service counters.</p></div>
      <div class="page-actions"><button class="btn btn-primary" data-create>${icon('plus', 16)} Add ${role === 'admin' ? 'administrator' : role === 'receptionist' ? 'receptionist' : 'staff member'}</button></div>
    </div>
    <div class="tabs">${tabs.map(t => `<button class="tab ${t.value === role ? 'active' : ''}" data-role="${t.value}">${esc(t.label)}</button>`).join('')}</div>
    <div class="card">
      <div class="table-toolbar">
        <div class="search-box">${icon('search', 16)}<input id="staff-search" placeholder="Search by name or email…" value="${esc(window._staffSearch || '')}"></div>
        <span class="badge">${data.total} accounts</span>
      </div>
      <div class="table-wrap"><table class="data-table"><thead><tr>
        <th>Name</th><th>Role</th><th>Counters</th><th>Phone</th><th>Status</th><th>Joined</th><th class="text-right">Actions</th>
      </tr></thead><tbody>${rows || `<tr><td colspan="7">${emptyState({ iconName: 'users', title: 'No accounts found', message: 'Add a team member to get started.' })}</td></tr>`}</tbody></table></div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');
    const isSuper = store.get('user').role === 'super_admin';

    const openForm = async id => {
      const user = id ? (await api.get(`/api/users/${id}`, store.scope())).user : null;
      const currentRole = window._staffRole || 'staff';
      formModal({
        title: user ? 'Edit account' : 'Add team member',
        submitLabel: user ? 'Save changes' : 'Create account',
        size: 'wide',
        values: user ? {
          fullName: user.fullName, idNumber: user.idNumber, email: user.email, phone: user.phone, avatarColor: user.avatarColor, isActive: user.isActive
        } : {
          role: currentRole, isActive: true, avatarColor: '#6366f1',
          ...(isSuper ? { orgId: store.get('activeOrgId') } : {})
        },
        fields: [
          ...(user ? [] : [
            ...(isSuper ? [{ name: 'orgId', label: 'Organization ID', type: 'number', required: true, min: 1 }] : []),
            { name: 'role', label: 'Role', type: 'select', required: true, options: (isSuper ? ROLES : ROLES.filter(r => r.value !== 'admin')).map(r => ({ value: r.value, label: r.label })) },
            { name: 'password', label: 'Initial password', type: 'text', required: true, hint: 'Create a strong password and share it with the team member.' }
          ]),
          { name: 'fullName', label: 'Full name', required: true },
          { name: 'idNumber', label: 'ID number', required: true, hint: 'Employee or student ID.' },
          { name: 'email', label: 'Email', type: 'email', required: true, placeholder: 'name@shu.edu.pk' },
          { name: 'phone', label: 'Phone', placeholder: '+92 300 0000000' },
          { name: 'avatarColor', label: 'Avatar color', type: 'color' },
          { name: 'isActive', label: 'Account is active', type: 'checkbox' }
        ],
        onSubmit: async values => {
          if (user) await api.put(`/api/users/${id}`, values);
          else await api.post('/api/users', values);
          toast(user ? 'Account updated' : 'Account created', values.fullName, 'success');
          await refresh();
        }
      });
    };

    const openCounters = async id => {
      const [{ user }, { counters }] = await Promise.all([
        api.get(`/api/users/${id}`, store.scope()),
        api.get('/api/counters', { ...store.scope(), pageSize: 200 })
      ]);
      const assigned = new Set(user.counters.map(c => c.id));
      const modal = openModal({
        title: 'Assign counters',
        subtitle: user.fullName,
        body: `<div class="stack">${counters.length ? counters.map(c => `<label class="checkline" style="padding:9px 11px;border:1px solid var(--border);border-radius:9px">
          <input type="checkbox" name="counter" value="${c.id}" ${assigned.has(c.id) ? 'checked' : ''}>
          <span>${esc(c.name)} <span class="muted small">· ${esc(c.deptName)} (${esc(c.code)})</span></span></label>`).join('') : emptyState({ iconName: 'monitor', title: 'No counters available', message: 'Create counters first.' })}</div>`,
        footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-save>Save</button>`
      });
      modal.el.querySelector('[data-cancel]').onclick = modal.close;
      modal.el.querySelector('[data-save]').onclick = async () => {
        const counterIds = [...modal.el.querySelectorAll('input[name="counter"]:checked')].map(i => Number(i.value));
        try {
          await api.put(`/api/users/${id}/counters`, { counterIds });
          modal.close();
          toast('Counters updated', `${counterIds.length} counter(s) assigned.`, 'success');
          await refresh();
        } catch (err) { toast('Failed', err.message, 'error'); }
      };
    };

    root.querySelector('[data-create]').onclick = () => openForm(null);
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openForm(b.dataset.edit));
    root.querySelectorAll('[data-counters]').forEach(b => b.onclick = () => openCounters(b.dataset.counters));
    root.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => {
      formModal({
        title: 'Reset password',
        subtitle: 'Set a new password for this team member. Share it with them directly.',
        size: 'narrow',
        submitLabel: 'Reset password',
        fields: [
          { name: 'password', label: 'New password', type: 'password', required: true, full: true, hint: 'At least 8 characters.' },
          { name: 'confirmPassword', label: 'Confirm password', type: 'password', required: true, full: true }
        ],
        onSubmit: async values => {
          if (values.password !== values.confirmPassword) throw new Error('Passwords do not match.');
          await api.post(`/api/users/${b.dataset.reset}/reset-password`, { password: values.password });
          toast('Password reset', 'The member must sign in with the new password.', 'success');
          await refresh();
        }
      });
    });
    root.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
      const r = await api.post(`/api/users/${b.dataset.toggle}/toggle`, store.scope());
      toast(r.user.isActive ? 'Account enabled' : 'Account disabled', r.user.fullName, 'success');
      await refresh();
    });
    root.querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => {
      const ok = await confirmDialog({ title: 'Delete account?', message: 'This removes the account and its sessions permanently.', confirmLabel: 'Delete account', danger: true });
      if (!ok) return;
      try { await api.del(`/api/users/${b.dataset.delete}`, store.scope()); toast('Account deleted', '', 'success'); await refresh(); }
      catch (err) { toast('Cannot delete', err.message, 'error'); }
    });
    root.querySelectorAll('[data-role]').forEach(tab => tab.onclick = () => { window._staffRole = tab.dataset.role; refresh(); });
    root.querySelector('#staff-search').addEventListener('input', debounce(async e => {
      window._staffSearch = e.target.value.trim();
      await refresh();
      const input = document.getElementById('staff-search');
      input?.focus(); input?.setSelectionRange(input.value.length, input.value.length);
    }, 350));
  }
};

