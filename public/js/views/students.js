import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, avatar, badge, toast, confirmDialog, formModal, openModal, emptyState, debounce } from '../ui.js';
import { refresh } from '../router.js';

export default {
  async render() {
    const data = await api.get('/api/students', { ...store.scope(), pageSize: 200, search: window._studentSearch || '' });
    const rows = data.students.map(s => `<tr>
      <td><div class="flex gap-10">${avatar({ fullName: s.fullName, avatarColor: s.avatarColor })}<div>
        <span class="cell-primary">${esc(s.fullName)}</span><div class="small muted">${esc(s.email || 'No account')}</div></div></div></td>
      <td class="cell-primary">${esc(s.idNumber || s.studentNo)}</td>
      <td class="small">${esc(s.program || '—')}</td>
      <td>${esc(s.yearLevel || '—')}</td>
      <td>${s.hasAccount ? badge('active') : '<span class="badge badge-inactive"><span class="dot"></span>Walk-in</span>'}</td>
      <td><strong>${s.tokens.total}</strong> <span class="muted small">(${s.tokens.completed} done)</span></td>
      <td><div class="cell-actions">
        <button class="btn btn-icon btn-sm" data-tokens="${s.id}" title="Token history">${icon('ticket', 14)}</button>
        <button class="btn btn-icon btn-sm" data-edit="${s.id}" title="Edit">${icon('edit', 14)}</button>
        <button class="btn btn-icon btn-sm btn-danger" data-delete="${s.id}" title="Delete">${icon('trash', 14)}</button>
      </div></td>
    </tr>`).join('');

    return `<div class="page-head">
      <div><h1>Students & visitors</h1><p>Keep a directory of everyone your service desks assist.</p></div>
      <div class="page-actions"><button class="btn btn-primary" data-create>${icon('plus', 16)} Add student / visitor</button></div>
    </div>
    <div class="card">
      <div class="table-toolbar">
        <div class="search-box">${icon('search', 16)}<input id="student-search" placeholder="Search name, number or program…" value="${esc(window._studentSearch || '')}"></div>
        <span class="badge">${data.total} records</span>
      </div>
      <div class="table-wrap"><table class="data-table"><thead><tr>
        <th>Name</th><th>Student / ID no.</th><th>Program</th><th>Year</th><th>Type</th><th>Tokens</th><th class="text-right">Actions</th>
      </tr></thead><tbody>${rows || `<tr><td colspan="7">${emptyState({ iconName: 'users', title: 'No records found', message: 'Add a student or register a walk-in visitor.' })}</td></tr>`}</tbody></table></div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');

    const openForm = async id => {
      const student = id ? (await api.get(`/api/students/${id}`, store.scope())).student : null;
      formModal({
        title: student ? 'Edit record' : 'Add student / visitor',
        subtitle: student ? 'Update the directory record.' : 'Walk-in visitors do not need a login account.',
        size: 'wide',
        submitLabel: student ? 'Save changes' : 'Add record',
        values: student ? {
          fullName: student.fullName, studentNo: student.studentNo, program: student.program,
          yearLevel: student.yearLevel, phone: student.phone
        } : { program: 'Walk-in visitor', yearLevel: 'N/A', ...(store.get('user').role === 'super_admin' ? { orgId: store.get('activeOrgId') } : {}) },
        fields: [
          ...(!student && store.get('user').role === 'super_admin' ? [{ name: 'orgId', label: 'Organization ID', type: 'number', required: true, min: 1 }] : []),
          { name: 'fullName', label: 'Full name', required: true },
          { name: 'studentNo', label: 'Student / ID number', required: true, placeholder: 'e.g. SHU-2026-0001' },
          { name: 'program', label: 'Program' },
          { name: 'yearLevel', label: 'Year level' },
          { name: 'phone', label: 'Phone' },
          ...(!student ? [
            { name: 'createAccount', label: 'Create a login account', type: 'checkbox', hint: 'The student will sign in with the ID number above as their student number.' },
            { name: 'email', label: 'Email (required if account)', type: 'email', placeholder: 'name@shu.edu.pk' },
            { name: 'password', label: 'Password (required if account)', type: 'password', hint: 'Choose a password of at least 8 characters.' }
          ] : [])
        ],
        onSubmit: async values => {
          if (student) await api.put(`/api/students/${id}`, values);
          else await api.post('/api/students', values);
          toast(student ? 'Record updated' : 'Record added', values.fullName, 'success');
          await refresh();
        }
      });
    };

    const showTokens = async id => {
      const [studentData, tokenData] = await Promise.all([
        api.get(`/api/students/${id}`, store.scope()),
        api.get('/api/tokens', { ...store.scope(), studentId: id, pageSize: 50 })
      ]);
      const { openModal } = await import('../ui.js');
      const { badge, esc: e, fmtDate } = await import('../ui.js');
      const modal = openModal({
        title: `${studentData.student.fullName} — tokens`,
        subtitle: studentData.student.studentNo,
        size: 'wide',
        body: `<div class="table-wrap"><table class="data-table"><thead><tr><th>Token</th><th>Department</th><th>Status</th><th>Date</th></tr></thead><tbody>
          ${tokenData.tokens.slice(0, 30).map(t => `<tr><td class="cell-primary">${e(t.tokenNumber)}</td><td>${e(t.deptName)}</td><td>${badge(t.status)}</td><td>${fmtDate(t.createdAt)}</td></tr>`).join('') || '<tr><td colspan="4" class="text-center muted">No tokens issued</td></tr>'}
        </tbody></table></div>`,
        footer: '<button class="btn" data-close>Close</button>'
      });
    };

    root.querySelector('[data-create]').onclick = () => openForm(null);
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openForm(b.dataset.edit));
    root.querySelectorAll('[data-tokens]').forEach(b => b.onclick = () => showTokens(b.dataset.tokens));
    root.querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => {
      const ok = await confirmDialog({ title: 'Delete record?', message: 'Linked account and token history will be removed.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      try { await api.del(`/api/students/${b.dataset.delete}`, store.scope()); toast('Record deleted', '', 'success'); await refresh(); }
      catch (err) { toast('Cannot delete', err.message, 'error'); }
    });
    root.querySelector('#student-search').addEventListener('input', debounce(async e => {
      window._studentSearch = e.target.value.trim();
      await refresh();
      const input = document.getElementById('student-search');
      input?.focus(); input?.setSelectionRange(input.value.length, input.value.length);
    }, 350));
  }
};
