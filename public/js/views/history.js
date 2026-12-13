import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, toast, confirmDialog, openModal, emptyState, pagination, bindPagination, downloadCSV, debounce, fmtDateTime, minutesLabel } from '../ui.js';
import { refresh } from '../router.js';

const filters = () => ({
  search: window._histSearch || '',
  deptId: window._histDept || '',
  status: window._histStatus || '',
  date: window._histDate || 'today',
  page: window._histPage || 1,
  pageSize: 15
});

export default {
  async render() {
    const scope = store.scope(filters());
    const [{ tokens, total }, { departments }] = await Promise.all([
      api.get('/api/tokens', scope),
      api.get('/api/departments', store.scope())
    ]);
    const canDelete = ['admin', 'super_admin'].includes(store.get('user').role);
    const rows = tokens.map(t => `<tr>
      <td class="cell-primary">${esc(t.tokenNumber)}</td>
      <td>${esc(t.deptName)}</td>
      <td><span class="flex gap-8">${esc(t.studentName)} ${t.source === 'walkin' ? '<span class="badge badge-outline">Walk-in</span>' : ''}</span></td>
      <td>${badge(t.status)}</td>
      <td class="small muted">${esc(fmtDateTime(t.createdAt))}</td>
      <td>${t.counterName ? esc(t.counterName) : '—'}</td>
      <td><div class="cell-actions">
        <button class="btn btn-icon btn-sm" data-detail="${t.id}" title="Details">${icon('eye', 14)}</button>
        ${canDelete ? `<button class="btn btn-icon btn-sm btn-danger" data-delete="${t.id}" title="Delete">${icon('trash', 14)}</button>` : ''}
      </div></td>
    </tr>`).join('');

    return `<div class="page-head">
      <div><h1>Queue history</h1><p>Search and audit every token issued across your organization.</p></div>
      <div class="page-actions"><button class="btn" data-export>${icon('download', 15)} Export CSV</button></div>
    </div>
    <div class="card">
      <div class="table-toolbar">
        <div class="search-box">${icon('search', 16)}<input id="hist-search" placeholder="Search token, student or reason…" value="${esc(filters().search)}"></div>
        <select class="select" id="hist-dept" style="width:auto;min-width:160px;height:36px"><option value="">All departments</option>
          ${departments.map(d => `<option value="${d.id}" ${String(filters().deptId) === String(d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
        <select class="select" id="hist-status" style="width:auto;min-width:130px;height:36px">
          <option value="">All statuses</option>
          ${['waiting', 'called', 'serving', 'completed', 'skipped', 'cancelled'].map(s => `<option value="${s}" ${filters().status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <select class="select" id="hist-date" style="width:auto;min-width:130px;height:36px">
          ${[['today', 'Today'], ['yesterday', 'Yesterday'], ['7days', 'Last 7 days'], ['all', 'All time']].map(([v, l]) => `<option value="${v}" ${filters().date === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>
      <div class="table-wrap"><table class="data-table"><thead><tr>
        <th>Token</th><th>Department</th><th>Visitor</th><th>Status</th><th>Issued</th><th>Counter</th><th class="text-right">Actions</th>
      </tr></thead><tbody>${rows || `<tr><td colspan="7">${emptyState({ iconName: 'ticket', title: 'No tokens found', message: 'Adjust the filters or generate a token to see results.' })}</td></tr>`}</tbody></table></div>
      <div class="table-foot" id="hist-pagination">${pagination({ page: filters().page, pageSize: filters().pageSize, total })}</div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');
    bindPagination(root.querySelector('#hist-pagination'), page => { window._histPage = page; refresh(); });

    root.querySelector('#hist-dept').onchange = e => { window._histDept = e.target.value; window._histPage = 1; refresh(); };
    root.querySelector('#hist-status').onchange = e => { window._histStatus = e.target.value; window._histPage = 1; refresh(); };
    root.querySelector('#hist-date').onchange = e => { window._histDate = e.target.value; window._histPage = 1; refresh(); };
    root.querySelector('#hist-search').addEventListener('input', debounce(e => {
      window._histSearch = e.target.value.trim(); window._histPage = 1; refresh();
      const input = document.getElementById('hist-search');
      input?.focus(); input?.setSelectionRange(input.value.length, input.value.length);
    }, 350));

    root.querySelectorAll('[data-detail]').forEach(b => b.onclick = async () => {
      const { token: t } = await api.get(`/api/tokens/${b.dataset.detail}`, store.scope());
      openModal({
        title: `Token ${t.tokenNumber}`,
        subtitle: `${t.deptName} · ${t.issuedDate}`,
        body: `<div class="stat-strip"><div class="stat-box"><span>Status</span><strong>${esc(t.status)}</strong></div>
          <div class="stat-box"><span>Position</span><strong>${t.position || '—'}</strong></div>
          <div class="stat-box"><span>Est. wait</span><strong>${minutesLabel(t.estimatedWaitMinutes)}</strong></div></div>
          <div class="stack small">
            <div class="flex" style="justify-content:space-between"><span class="muted">Visitor</span><strong>${esc(t.studentName)} (${esc(t.studentNo || 'walk-in')})</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Reason</span><strong>${esc(t.visitReason || '—')}</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Source</span><strong>${esc(t.source)}</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Counter</span><strong>${esc(t.counterName || '—')}</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Issued</span><strong>${esc(fmtDateTime(t.createdAt))}</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Called</span><strong>${esc(fmtDateTime(t.calledAt))}</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Completed</span><strong>${esc(fmtDateTime(t.completedAt))}</strong></div>
          </div>`,
        footer: '<button class="btn" data-close>Close</button>'
      });
    });

    root.querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => {
      const ok = await confirmDialog({ title: 'Delete token?', message: 'This removes the token from history permanently.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      try { await api.del(`/api/tokens/${b.dataset.delete}`, store.scope()); toast('Token deleted', '', 'success'); await refresh(); }
      catch (err) { toast('Cannot delete', err.message, 'error'); }
    });

    root.querySelector('[data-export]').onclick = async () => {
      const { tokens } = await api.get('/api/tokens', { ...store.scope(filters()), pageSize: 200 });
      downloadCSV(`queueless-tokens-${new Date().toISOString().slice(0, 10)}.csv`, tokens.map(t => ({
        Token: t.tokenNumber, Department: t.deptName, Visitor: t.studentName,
        Status: t.status, Source: t.source, Reason: t.visitReason,
        Counter: t.counterName || '', Issued: t.createdAt, Called: t.calledAt || '', Completed: t.completedAt || ''
      })));
    };
  }
};
