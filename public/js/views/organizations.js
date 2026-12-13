import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, toast, confirmDialog, formModal, debounce, emptyState, fmtDate } from '../ui.js';
import { navigate, refresh } from '../router.js';

const TYPES = ['university', 'bank', 'hospital', 'office', 'service_center'];

function typeLabel(type) {
  return ({ university: 'University', bank: 'Bank', hospital: 'Hospital', office: 'Office', service_center: 'Service center' })[type] || type;
}

export default {
  async render() {
    const search = window._orgSearch || '';
    const data = await api.get('/api/organizations', { search });
    const rows = data.organizations.map(o => `<tr>
      <td><div class="flex gap-12">${icon('building2', 20)}<div><span class="cell-primary">${esc(o.name)}</span>
        <div class="small muted">${esc(o.slug)} · ${esc(o.city || 'No city set')}</div></div></div></td>
      <td><span class="badge badge-outline">${esc(typeLabel(o.type))}</span></td>
      <td><div class="flex gap-6" style="flex-wrap:wrap">
        <span class="badge">${o.stats.departments} depts</span>
        <span class="badge">${o.stats.users} users</span>
        <span class="badge">${o.stats.todayTokens} today</span>
      </div></td>
      <td>${badge(o.isActive ? 'active' : 'inactive')}</td>
      <td class="muted small">${esc(fmtDate(o.created_at))}</td>
      <td><div class="cell-actions">
        <button class="btn btn-icon btn-sm" data-manage="${o.id}" title="Manage organization">${icon('external', 15)}</button>
        <button class="btn btn-icon btn-sm" data-edit="${o.id}" title="Edit">${icon('edit', 15)}</button>
        <button class="btn btn-icon btn-sm" data-toggle="${o.id}" title="${o.isActive ? 'Deactivate' : 'Activate'}">${icon(o.isActive ? 'x' : 'check', 15)}</button>
        <button class="btn btn-icon btn-sm btn-danger" data-delete="${o.id}" title="Delete">${icon('trash', 15)}</button>
      </div></td>
    </tr>`).join('');

    return `<div class="page-head">
      <div><h1>Organizations</h1><p>Manage every organization on the QUEUELESS platform.</p></div>
      <div class="page-actions"><button class="btn btn-primary" data-create>${icon('plus', 16)} New organization</button></div>
    </div>
    <div class="card">
      <div class="table-toolbar">
        <div class="search-box">${icon('search', 16)}<input id="org-search" placeholder="Search organizations…" value="${esc(search)}"></div>
        <span class="badge">${data.organizations.length} organizations</span>
      </div>
      <div class="table-wrap"><table class="data-table"><thead><tr>
        <th>Organization</th><th>Type</th><th>Overview</th><th>Status</th><th>Created</th><th class="text-right">Actions</th>
      </tr></thead><tbody>${rows || `<tr><td colspan="6">${emptyState({ iconName: 'building', title: 'No organizations found', message: 'Create your first organization to get started.' })}</td></tr>`}</tbody></table></div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');
    const openForm = async id => {
      const org = id ? (await api.get(`/api/organizations/${id}`)).organization : null;
      formModal({
        title: org ? 'Edit organization' : 'New organization',
        subtitle: org ? 'Update the organization profile and branding.' : 'Create an organization and optional administrator account.',
        size: 'wide',
        submitLabel: org ? 'Save changes' : 'Create organization',
        values: org ? {
          name: org.name, type: org.type, address: org.address, city: org.city,
          phone: org.phone, email: org.email, accent: org.accent, isActive: org.isActive
        } : { type: 'university', accent: '#4f46e5', isActive: true },
        fields: [
          { name: 'name', label: 'Organization name', required: true, placeholder: 'e.g. Salim Habib University' },
          { name: 'type', label: 'Organization type', type: 'select', required: true, options: TYPES.map(t => ({ value: t, label: typeLabel(t) })) },
          { name: 'city', label: 'City', placeholder: 'e.g. Karachi' },
          { name: 'phone', label: 'Phone', placeholder: '+92 21 0000 0000' },
          { name: 'email', label: 'Email', type: 'email', placeholder: 'info@shu.edu.pk' },
          { name: 'address', label: 'Address', full: true, placeholder: 'Street address' },
          { name: 'accent', label: 'Brand color', type: 'color', value: '#4f46e5' },
          { name: 'isActive', label: 'Organization is active', type: 'checkbox' },
          ...(org ? [] : [
            { name: 'adminName', label: 'Administrator name', placeholder: 'Optional — complete all four fields to add one', full: true },
            { name: 'adminIdNumber', label: 'Administrator ID number', placeholder: 'Employee ID' },
            { name: 'adminEmail', label: 'Administrator email', type: 'email', placeholder: 'name@shu.edu.pk' },
            { name: 'adminPassword', label: 'Administrator password', type: 'password', hint: 'At least 8 characters. Leave all admin fields blank to skip.' }
          ])
        ],
        onSubmit: async values => {
          if (org) await api.put(`/api/organizations/${id}`, values);
          else await api.post('/api/organizations', values);
          toast(org ? 'Organization updated' : 'Organization created', values.name, 'success');
          await refresh();
        }
      });
    };

    root.querySelector('[data-create]').onclick = () => openForm(null);
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openForm(b.dataset.edit));
    root.querySelectorAll('[data-manage]').forEach(b => b.onclick = () => {
      store.set('activeOrgId', Number(b.dataset.manage));
      navigate('/departments');
    });
    root.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
      const result = await api.post(`/api/organizations/${b.dataset.toggle}/toggle`);
      toast(result.organization.isActive ? 'Organization activated' : 'Organization deactivated', '', 'success');
      await refresh();
    });
    root.querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => {
      const ok = await confirmDialog({
        title: 'Delete organization?',
        message: 'This permanently removes its departments, counters, staff and all token history.',
        confirmLabel: 'Delete organization', danger: true
      });
      if (!ok) return;
      try {
        await api.del(`/api/organizations/${b.dataset.delete}`);
        toast('Organization deleted', '', 'success');
        await refresh();
      } catch (err) { toast('Cannot delete', err.message, 'error'); }
    });

    const search = root.querySelector('#org-search');
    search.addEventListener('input', debounce(async e => {
      window._orgSearch = e.target.value.trim();
      await refresh();
      const input = document.getElementById('org-search');
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }, 350));
  }
};
