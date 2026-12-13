import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, toast, formModal, confirmDialog, activityIcon, relativeTime, pagination, bindPagination, emptyState } from '../ui.js';
import { navigate, refresh } from '../router.js';

const auditPageSize = 12;

export default {
  async render() {
    const isSuper = store.get('user').role === 'super_admin';
    let organizations = [];
    if (isSuper) organizations = (await api.get('/api/organizations')).organizations;

    const data = await api.get('/api/settings', store.scope());
    const s = data.settings;
    const org = data.organization;
    window._auditPage = Math.max(1, Number(window._auditPage) || 1);
    const audit = await api.get('/api/settings/audit', { ...store.scope(), page: window._auditPage, pageSize: auditPageSize });

    const logs = audit.logs.map(log => `<div class="tl-item">
      <span class="tl-dot done">${icon(activityIcon(log.action), 11)}</span>
      <div style="min-width:0"><strong>${esc(log.action.replace('_', ' '))} · ${esc(log.entity)}</strong>
        <span class="truncate">${esc(log.details || 'System event')} · ${esc(log.actor || 'System')} · ${esc(relativeTime(log.created_at))}</span></div>
    </div>`).join('');

    const deptRows = data.departments.map(d => `<tr>
      <td><span class="flex gap-8"><span class="badge" style="background:${esc(d.color)}18;color:${esc(d.color)}">${esc(d.code)}</span>
        <span class="cell-primary">${esc(d.name)}</span></span></td>
      <td><span class="badge badge-outline">${esc(d.prefix)}</span></td>
      <td><strong>${d.avgServiceMinutes} min</strong></td>
      <td>${d.isActive ? '<span class="badge badge-active"><span class="dot"></span>Active</span>' : '<span class="badge badge-inactive"><span class="dot"></span>Inactive</span>'}</td>
      <td><div class="cell-actions"><button class="btn btn-sm" data-dept="${d.id}">${icon('edit', 13)} Configure</button></div></td>
    </tr>`).join('');

    return `<div class="page-head">
      <div><h1>System settings</h1><p>Configure queue behaviour, service times and organization-wide preferences.</p></div>
      ${isSuper ? `<div class="page-actions">
        <select class="select" id="settings-org" style="width:auto;min-width:240px">
          ${organizations.map(o => `<option value="${o.id}" ${Number(o.id) === Number(store.get('activeOrgId')) ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
        </select>
        <button class="btn" data-open-orgs>${icon('building', 15)} Organizations</button>
      </div>` : ''}
    </div>

    <div class="grid-main-side">
      <div>
        <div class="card">
          <div class="card-head"><div><h3>Queue configuration</h3><p>Defaults applied when tokens are generated and displayed.</p></div>
            <span class="badge badge-outline">${esc(org.name)}</span></div>
          <div class="card-body">
            <div class="form-error-banner" id="settings-error" hidden></div>
            <form id="settings-form" novalidate>
              <div class="form-grid">
                <div class="field"><label>Default service time (min) <span class="req">*</span></label>
                  <input class="input" type="number" name="avgServiceMinutes" min="1" max="120" value="${esc(s.avgServiceMinutes)}" required></div>
                <div class="field"><label>Maximum queue size <span class="req">*</span></label>
                  <input class="input" type="number" name="maxQueueSize" min="5" max="1000" value="${esc(s.maxQueueSize)}" required></div>
                <div class="field"><label>Token expiry (min) <span class="req">*</span></label>
                  <input class="input" type="number" name="tokenExpiryMinutes" min="10" max="480" value="${esc(s.tokenExpiryMinutes)}" required></div>
                <div class="field"><label>Support email</label>
                  <input class="input" type="email" name="supportEmail" value="${esc(s.supportEmail)}"></div>
                <div class="field"><label>Opening time <span class="req">*</span></label>
                  <input class="input" type="time" name="workingHoursStart" value="${esc(s.workingHoursStart)}" required></div>
                <div class="field"><label>Closing time <span class="req">*</span></label>
                  <input class="input" type="time" name="workingHoursEnd" value="${esc(s.workingHoursEnd)}" required></div>
                <label class="checkline"><input type="checkbox" name="autoCall" ${s.autoCall ? 'checked' : ''}> <span>Automatically call the next token after completion</span></label>
                <label class="checkline"><input type="checkbox" name="showPosition" ${s.showPosition ? 'checked' : ''}> <span>Show queue position to students</span></label>
                <div class="field full"><label>Announcement banner</label>
                  <textarea class="textarea" name="announcements" maxlength="500" placeholder="Optional message shown on dashboards…">${esc(s.announcements)}</textarea>
                  <span class="hint">Maximum 500 characters. Leave blank to hide the banner.</span></div>
              </div>
              <div class="flex gap-8 mt-20"><button class="btn btn-primary" type="submit">${icon('check', 15)} Save settings</button>
                <button class="btn" type="reset">Reset changes</button></div>
            </form>
          </div>
        </div>

        <div class="card mt-20">
          <div class="card-head"><div><h3>Department queue settings</h3><p>Per-service token prefixes, service times and availability.</p></div>
            <span class="badge">${data.departments.length} departments</span></div>
          <div class="table-wrap"><table class="data-table"><thead><tr>
            <th>Department</th><th>Prefix</th><th>Service time</th><th>Status</th><th class="text-right">Action</th>
          </tr></thead><tbody>${deptRows || `<tr><td colspan="5">${emptyState({ iconName: 'layers', title: 'No departments', message: 'Create a department first.' })}</td></tr>`}</tbody></table></div>
        </div>
      </div>

      <div>
        <div class="card">
          <div class="card-head"><div><h3>Organization profile</h3><p>Details used across the workspace.</p></div></div>
          <div class="card-body stack">
            <div class="flex gap-12"><span class="avatar" style="background:${esc(org.accent)}">${esc((org.name || '?').split(/\s+/).slice(0, 2).map(p => p[0]).join(''))}</span>
              <div><strong>${esc(org.name)}</strong><div class="small muted">${esc(org.type.replace('_', ' '))} · ${esc(org.city || 'No city')}</div></div></div>
            <div class="small"><span class="muted">Email</span><br><strong>${esc(org.email || '—')}</strong></div>
            <div class="small"><span class="muted">Phone</span><br><strong>${esc(org.phone || '—')}</strong></div>
            <div class="small"><span class="muted">Address</span><br><strong>${esc(org.address || '—')}</strong></div>
          </div>
        </div>

        <div class="card mt-20">
          <div class="card-head"><div><h3>Audit trail</h3><p>Recent configuration and management actions.</p></div>
            <span class="badge">${audit.total} total</span></div>
          <div class="card-body">${logs || emptyState({ iconName: 'list', title: 'No activity recorded', message: 'Changes will appear here.' })}</div>
          <div class="card-foot" id="audit-pagination">${pagination({ page: window._auditPage, pageSize: auditPageSize, total: audit.total })}</div>
        </div>
      </div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');
    const isSuper = store.get('user').role === 'super_admin';

    root.querySelector('#settings-form').addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.currentTarget;
      const errorBox = root.querySelector('#settings-error');
      errorBox.hidden = true;
      const payload = {};
      for (const el of form.elements) {
        if (!el.name) continue;
        payload[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
      }
      if (payload.workingHoursEnd <= payload.workingHoursStart) {
        errorBox.textContent = 'Closing time must be after opening time.';
        errorBox.hidden = false;
        return;
      }
      if (isSuper) payload.orgId = Number(store.get('activeOrgId'));
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      button.textContent = 'Saving…';
      try {
        const result = await api.put('/api/settings', payload);
        store.set('settings', {
          ...(store.get('settings') || {}),
          avgServiceMinutes: result.settings.avgServiceMinutes,
          showPosition: result.settings.showPosition,
          workingHoursStart: result.settings.workingHoursStart,
          workingHoursEnd: result.settings.workingHoursEnd,
          announcements: result.settings.announcements,
          supportEmail: result.settings.supportEmail
        });
        toast('Settings saved', 'Queue configuration updated.', 'success');
        await refresh();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
        button.disabled = false;
        button.textContent = 'Save settings';
        return;
      }
      button.disabled = false;
      button.textContent = 'Save settings';
    });

    root.querySelectorAll('[data-dept]').forEach(btn => btn.onclick = async () => {
      const id = btn.dataset.dept;
      const { department } = await api.get(`/api/settings/departments/${id}`, store.scope());
      formModal({
        title: `Configure ${department.name}`,
        subtitle: 'Token prefix, default service time and availability.',
        size: 'narrow',
        submitLabel: 'Save configuration',
        values: {
          prefix: department.prefix,
          avgServiceMinutes: department.avgServiceMinutes,
          isActive: department.isActive
        },
        fields: [
          { name: 'prefix', label: 'Token prefix', required: true, hint: 'Letters and numbers only, 2–6 characters.' },
          { name: 'avgServiceMinutes', label: 'Average service time (min)', type: 'number', required: true, min: 1, max: 120 },
          { name: 'isActive', label: 'Department is active', type: 'checkbox' }
        ],
        onSubmit: async values => {
          await api.put(`/api/settings/departments/${id}`, values);
          toast('Department configured', department.name, 'success');
          await refresh();
        }
      });
    });

    root.querySelector('#settings-org')?.addEventListener('change', async e => {
      const id = Number(e.target.value);
      store.set('activeOrgId', id);
      const orgs = (await api.get('/api/organizations')).organizations;
      store.set('activeOrgName', orgs.find(o => Number(o.id) === id)?.name || '');
      window._auditPage = 1;
      await refresh();
    });

    root.querySelector('[data-open-orgs]')?.addEventListener('click', () => navigate('/organizations'));

    bindPagination(root.querySelector('#audit-pagination'), page => {
      window._auditPage = page;
      refresh();
    });
  }
};
