import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, toast, confirmDialog, formModal, debounce, emptyState, colorStyle } from '../ui.js';
import { refresh } from '../router.js';

const ICONS = ['user-plus', 'credit-card', 'clipboard-check', 'users', 'monitor', 'file-text', 'library', 'building', 'heart', 'briefcase'];
const COLORS = ['#4f46e5', '#0d9488', '#7c3aed', '#db2777', '#2563eb', '#ea580c', '#059669', '#0891b2'];

export default {
  async render() {
    const scope = store.scope({ search: window._deptSearch || '', active: window._deptActive || '' });
    const data = await api.get('/api/departments', scope);
    const cards = data.departments.map(d => `<div class="dept-card" style="--dept-color:${esc(d.color)}" data-detail="${d.id}">
      <div class="dept-card-top">
        <span class="dept-icon" style="${colorStyle(d.color)}">${icon(d.icon, 19)}</span>
        ${badge(d.isActive ? 'active' : 'inactive')}
      </div>
      <h4>${esc(d.name)}</h4>
      <div class="dept-code">${esc(d.code)} · PREFIX ${esc(d.prefix)}</div>
      <p>${esc(d.description || 'No description provided.')}</p>
      <div class="dept-metrics">
        <div class="dept-metric"><strong>${d.waiting}</strong><span>Waiting</span></div>
        <div class="dept-metric"><strong>${d.today}</strong><span>Today</span></div>
        <div class="dept-metric"><strong>${d.counters}</strong><span>Counters</span></div>
      </div>
      <div class="flex gap-6 mt-16" style="flex-wrap:wrap">
        <button class="btn btn-sm" data-edit="${d.id}">${icon('edit', 13)} Edit</button>
        <button class="btn btn-sm" data-toggle="${d.id}">${icon(d.isActive ? 'x' : 'check', 13)} ${d.isActive ? 'Disable' : 'Enable'}</button>
        <button class="btn btn-sm btn-danger btn-icon" data-delete="${d.id}" title="Delete">${icon('trash', 14)}</button>
      </div>
    </div>`).join('');

    return `<div class="page-head">
      <div><h1>Departments</h1><p>Configure the service areas where tokens are issued and managed.</p></div>
      <div class="page-actions">
        <button class="btn btn-primary" data-create>${icon('plus', 16)} New department</button>
      </div>
    </div>
    <div class="filter-bar">
      <div class="search-box" style="flex:1;max-width:340px">${icon('search', 16)}<input id="dept-search" placeholder="Search departments…" value="${esc(window._deptSearch || '')}"></div>
      <select class="select" id="dept-active">
        <option value="">All statuses</option>
        <option value="active" ${window._deptActive === 'active' ? 'selected' : ''}>Active only</option>
        <option value="inactive" ${window._deptActive === 'inactive' ? 'selected' : ''}>Inactive only</option>
      </select>
      <span class="badge">${data.departments.length} departments</span>
    </div>
    ${cards ? `<div class="dept-grid">${cards}</div>` : `<div class="card">${emptyState({
      iconName: 'layers', title: 'No departments found', message: 'Create a department to start accepting tokens.',
      actionLabel: 'New department', onAction: null
    })}</div>`}`;
  },

  async mount() {
    const root = document.getElementById('view');
    root.querySelector('[data-empty-action]')?.addEventListener('click', () => openForm(null));

    async function openForm(id) {
      let dept = null;
      if (id) dept = (await api.get(`/api/departments/${id}`, store.scope())).department;
      formModal({
        title: dept ? 'Edit department' : 'New department',
        subtitle: dept ? 'Update service details and token configuration.' : 'Create a new service area for your organization.',
        size: 'wide',
        submitLabel: dept ? 'Save changes' : 'Create department',
        values: dept ? {
          name: dept.name, code: dept.code, description: dept.description, icon: dept.icon,
          color: dept.color, prefix: dept.prefix, avgServiceMinutes: dept.avgServiceMinutes, isActive: dept.isActive
        } : { icon: 'layers', color: '#4f46e5', avgServiceMinutes: 5, isActive: true, ...(store.get('user').role === 'super_admin' ? { orgId: store.get('activeOrgId') } : {}) },
        fields: [
          ...(store.get('user').role === 'super_admin' ? [{ name: 'orgId', label: 'Organization ID', type: 'number', required: true, min: 1 }] : []),
          { name: 'name', label: 'Department name', required: true, placeholder: 'e.g. Admissions' },
          { name: 'code', label: 'Short code', required: true, placeholder: 'e.g. ADM', hint: 'Used internally to identify the department.' },
          { name: 'prefix', label: 'Token prefix', required: true, placeholder: 'e.g. ADM', hint: 'Tokens will look like ADM-001.' },
          { name: 'icon', label: 'Icon', type: 'select', options: ICONS },
          { name: 'color', label: 'Color', type: 'color' },
          { name: 'avgServiceMinutes', label: 'Average service time (min)', type: 'number', min: 1, max: 120 },
          { name: 'description', label: 'Description', type: 'textarea', full: true, placeholder: 'What does this department handle?' },
          { name: 'isActive', label: 'Department is active', type: 'checkbox' }
        ],
        onSubmit: async values => {
          if (dept) await api.put(`/api/departments/${id}`, values);
          else await api.post('/api/departments', values);
          toast(dept ? 'Department updated' : 'Department created', values.name, 'success');
          await refresh();
        }
      });
    }

    async function showDetail(id) {
      const { department: d, counters } = await api.get(`/api/departments/${id}`, store.scope());
      const { openModal } = await import('../ui.js');
      const modal = openModal({
        title: d.name,
        subtitle: `${d.code} · ${d.description || 'No description'}`,
        size: 'wide',
        body: `<div class="stat-strip">
            <div class="stat-box"><span>Waiting</span><strong>${d.waiting}</strong></div>
            <div class="stat-box"><span>Today</span><strong>${d.today}</strong></div>
            <div class="stat-box"><span>Counters</span><strong>${d.counters}</strong></div>
            <div class="stat-box"><span>Service time</span><strong>${d.avgServiceMinutes}m</strong></div>
          </div>
          <h4 class="section-title">Counters</h4>
          ${counters.length ? `<div class="counter-grid">${counters.map(c => `<div class="counter-card">
            <div class="counter-card-head"><span class="counter-name">${esc(c.name)}</span><span class="counter-code">${esc(c.code)}</span></div>
            <div class="small muted mt-16">${esc(c.location || 'No location set')}</div>
            <div class="flex gap-6 mt-16">${c.staff.length ? c.staff.map(s => `<span class="badge">${esc(s.full_name)}</span>`).join('') : '<span class="muted small">No staff assigned</span>'}</div>
          </div>`).join('')}</div>` : emptyState({ iconName: 'monitor', title: 'No counters yet', message: 'Add counters from the Counters page.' })}
          <div class="flex gap-8 mt-20"><button class="btn btn-primary btn-sm" data-modal-counters>Manage counters</button></div>`,
        footer: '<button class="btn" data-close>Close</button>'
      });
      modal.el.querySelector('[data-modal-counters]').onclick = () => {
        modal.close();
        window.location.hash = '/counters';
      };
    }

    root.querySelector('[data-create]').onclick = () => openForm(null);
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = e => { e.stopPropagation(); openForm(b.dataset.edit); });
    root.querySelectorAll('[data-detail]').forEach(card => card.onclick = e => {
      if (e.target.closest('button')) return;
      showDetail(card.dataset.detail);
    });
    root.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const result = await api.post(`/api/departments/${b.dataset.toggle}/toggle`, { ...store.scope() });
      toast(result.department.isActive ? 'Department enabled' : 'Department disabled', result.department.name, 'success');
      await refresh();
    });
    root.querySelectorAll('[data-delete]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const ok = await confirmDialog({
        title: 'Delete department?', message: 'All counters and token history for this department will be permanently removed.',
        confirmLabel: 'Delete department', danger: true
      });
      if (!ok) return;
      try {
        await api.del(`/api/departments/${b.dataset.delete}`, store.scope());
        toast('Department deleted', '', 'success');
        await refresh();
      } catch (err) { toast('Cannot delete', err.message, 'error'); }
    });

    root.querySelector('#dept-search').addEventListener('input', debounce(async e => {
      window._deptSearch = e.target.value.trim();
      await refresh();
      const input = document.getElementById('dept-search');
      input?.focus(); input?.setSelectionRange(input.value.length, input.value.length);
    }, 350));
    root.querySelector('#dept-active').onchange = async e => {
      window._deptActive = e.target.value;
      await refresh();
    };
  }
};
