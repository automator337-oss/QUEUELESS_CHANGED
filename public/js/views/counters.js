import { api } from '../api.js';
import { store } from '../store.js';
import { icon, initials } from '../icons.js';
import { esc, badge, toast, confirmDialog, formModal, openModal, emptyState } from '../ui.js';
import { refresh } from '../router.js';

export default {
  async render() {
    const scope = store.scope({ pageSize: 200 });
    const [{ counters }, { departments }, { users }] = await Promise.all([
      api.get('/api/counters', scope),
      api.get('/api/departments', { ...store.scope(), active: 'active' }),
      api.get('/api/users', { ...store.scope(), role: 'staff', pageSize: 200 })
    ]);
    window._counterDepts = departments;
    window._counterStaff = users;

    const deptId = window._counterFilter || '';
    const filtered = deptId ? counters.filter(c => String(c.dept_id) === String(deptId)) : counters;
    const rows = filtered.map(c => `<tr>
      <td><div class="flex gap-10"><span class="dept-icon" style="width:34px;height:34px;border-radius:9px;display:grid;place-items:center;background:${esc(c.deptColor)}18;color:${esc(c.deptColor)}">${icon('monitor', 16)}</span>
        <div><span class="cell-primary">${esc(c.name)}</span><div class="small muted">${esc(c.code)} · ${esc(c.location || 'No location')}</div></div></div></td>
      <td>${esc(c.deptName)}</td>
      <td><div class="avatar-stack">${c.staff.slice(0, 4).map(s => `<span class="avatar avatar-xs" style="background:${esc(s.avatar_color)}" title="${esc(s.full_name)}">${esc(initials(s.full_name))}</span>`).join('') || '<span class="muted small">Unassigned</span>'}</div></td>
      <td>${c.currentToken ? `<span class="badge badge-${esc(c.currentToken.status)}">${esc(c.currentToken.token_number)}</span>` : '<span class="muted small">Idle</span>'}</td>
      <td><strong>${c.servedToday}</strong></td>
      <td>${badge(c.isActive ? 'active' : 'inactive')}</td>
      <td><div class="cell-actions">
        <button class="btn btn-icon btn-sm" data-assign="${c.id}" title="Assign staff">${icon('users', 14)}</button>
        <button class="btn btn-icon btn-sm" data-edit="${c.id}" title="Edit">${icon('edit', 14)}</button>
        <button class="btn btn-icon btn-sm" data-toggle="${c.id}" title="Toggle status">${icon(c.isActive ? 'x' : 'check', 14)}</button>
        <button class="btn btn-icon btn-sm btn-danger" data-delete="${c.id}" title="Delete">${icon('trash', 14)}</button>
      </div></td>
    </tr>`).join('');

    return `<div class="page-head">
      <div><h1>Counters</h1><p>Set up service points and assign staff members to them.</p></div>
      <div class="page-actions"><button class="btn btn-primary" data-create>${icon('plus', 16)} New counter</button></div>
    </div>
    <div class="card">
      <div class="table-toolbar">
        <div class="search-box">${icon('search', 16)}<input id="counter-search" placeholder="Search counters…"></div>
        <select class="select" id="counter-dept" style="width:auto;min-width:190px;height:36px">
          <option value="">All departments</option>
          ${departments.map(d => `<option value="${d.id}" ${String(deptId) === String(d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
        </select>
        <span class="badge">${filtered.length} counters</span>
      </div>
      <div class="table-wrap"><table class="data-table"><thead><tr>
        <th>Counter</th><th>Department</th><th>Staff</th><th>Current token</th><th>Served today</th><th>Status</th><th class="text-right">Actions</th>
      </tr></thead><tbody id="counter-rows">${rows || `<tr><td colspan="7">${emptyState({ iconName: 'monitor', title: 'No counters found', message: 'Create a counter to start serving students.' })}</td></tr>`}</tbody></table></div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');

    const openForm = async id => {
      const counter = id ? (await api.get(`/api/counters/${id}`, store.scope())).counter : null;
      const depts = window._counterDepts || [];
      formModal({
        title: counter ? 'Edit counter' : 'New counter',
        submitLabel: counter ? 'Save changes' : 'Create counter',
        values: counter ? { name: counter.name, code: counter.code, location: counter.location, isActive: counter.isActive } : { isActive: true },
        fields: [
          ...(counter ? [] : [{ name: 'deptId', label: 'Department', type: 'select', required: true, placeholder: 'Select department', options: depts.map(d => ({ value: d.id, label: d.name })) }]),
          { name: 'name', label: 'Counter name', required: true, placeholder: 'e.g. Counter 1' },
          { name: 'code', label: 'Counter code', required: true, placeholder: 'e.g. A1' },
          { name: 'location', label: 'Location', placeholder: 'e.g. Ground floor, Main hall' },
          { name: 'isActive', label: 'Counter is active', type: 'checkbox' }
        ],
        onSubmit: async values => {
          if (counter) await api.put(`/api/counters/${id}`, values);
          else await api.post('/api/counters', values);
          toast(counter ? 'Counter updated' : 'Counter created', values.name, 'success');
          await refresh();
        }
      });
    };

    const openAssign = async id => {
      const [counterData, staffData] = await Promise.all([
        api.get(`/api/counters/${id}`, store.scope()),
        api.get('/api/users', { ...store.scope(), role: 'staff', pageSize: 200 })
      ]);
      const counter = counterData.counter;
      const staff = staffData.users;
      const assigned = new Set(counter.staff.map(s => s.id));
      const modal = openModal({
        title: 'Assign staff',
        subtitle: `${counter.name} · ${counter.deptName}`,
        body: `<div class="stack">${staff.length ? staff.map(s => `<label class="checkline" style="padding:9px 11px;border:1px solid var(--border);border-radius:9px">
          <input type="checkbox" name="staff" value="${s.id}" ${assigned.has(s.id) ? 'checked' : ''}>
          <span class="flex gap-10">${icon('user', 15)} ${esc(s.fullName)} <span class="muted small">${esc(s.email)}</span></span></label>`).join('') : emptyState({ iconName: 'users', title: 'No staff accounts', message: 'Add staff members first.' })}</div>`,
        footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-save>Save assignment</button>`
      });
      modal.el.querySelector('[data-cancel]').onclick = modal.close;
      modal.el.querySelector('[data-save]').onclick = async () => {
        const ids = [...modal.el.querySelectorAll('input[name="staff"]:checked')].map(i => Number(i.value));
        try {
          await api.put(`/api/counters/${id}/assign`, { staffIds: ids });
          modal.close();
          toast('Staff assigned', `${ids.length} member${ids.length === 1 ? '' : 's'} assigned to ${counter.name}.`, 'success');
          await refresh();
        } catch (err) { toast('Assignment failed', err.message, 'error'); }
      };
    };

    root.querySelector('[data-create]').onclick = () => openForm(null);
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openForm(b.dataset.edit));
    root.querySelectorAll('[data-assign]').forEach(b => b.onclick = () => openAssign(b.dataset.assign));
    root.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
      const r = await api.post(`/api/counters/${b.dataset.toggle}/toggle`);
      toast(r.counter.isActive ? 'Counter enabled' : 'Counter disabled', r.counter.name, 'success');
      await refresh();
    });
    root.querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => {
      const ok = await confirmDialog({ title: 'Delete counter?', message: 'Staff assignments will be removed. Past tokens remain in history.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      try { await api.del(`/api/counters/${b.dataset.delete}`); toast('Counter deleted', '', 'success'); await refresh(); }
      catch (err) { toast('Cannot delete', err.message, 'error'); }
    });

    root.querySelector('#counter-dept').onchange = async e => { window._counterFilter = e.target.value; await refresh(); };
    root.querySelector('#counter-search').addEventListener('input', e => {
      const term = e.target.value.toLowerCase();
      root.querySelectorAll('#counter-rows tr').forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(term) ? '' : 'none';
      });
    });
  }
};
