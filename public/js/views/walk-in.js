import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, avatar, badge, toast, formModal, openModal, emptyState } from '../ui.js';
import { navigate } from '../router.js';

let selected = null;
let students = [];
let departments = [];
let deptId = null;

export default {
  async render() {
    const [studentData, deptData] = await Promise.all([
      api.get('/api/students', { ...store.scope(), pageSize: 200 }),
      api.get('/api/departments', { ...store.scope(), active: 'active' })
    ]);
    students = studentData.students;
    departments = deptData.departments;
    deptId = window._walkinDept || departments[0]?.id || null;
    selected = null;

    return `<div class="page-head">
      <div><h1>Walk-in registration</h1><p>Register visitors and issue their queue tokens from the front desk.</p></div>
      <div class="page-actions"><button class="btn" data-go="/live-queue">${icon('activity', 15)} Open live queue</button></div>
    </div>
    <div class="grid-main-side">
      <div class="card">
        <div class="card-head"><div><h3>1 · Identify the visitor</h3><p>Search an existing student or register someone new.</p></div></div>
        <div class="card-body">
          <div class="search-box" style="max-width:none;margin-bottom:12px">${icon('search', 16)}<input id="walkin-search" placeholder="Search by name or student number…"></div>
          <div id="walkin-results" class="stack" style="max-height:280px;overflow:auto"></div>
          <button class="btn btn-ghost mt-16" data-new-visitor>${icon('user-plus', 15)} Register a new walk-in visitor</button>
          <div class="mt-16" id="walkin-selected"></div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Queue snapshot</h3><p>Live status for the selected service</p></div></div>
        <div class="card-body" id="walkin-queue"></div>
      </div>
    </div>
    <div class="card mt-20">
      <div class="card-head"><div><h3>2 · Issue a token</h3><p>Choose the service and confirm the visit reason.</p></div></div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field"><label>Department <span class="req">*</span></label>
            <select class="select" id="walkin-dept">${departments.map(d => `<option value="${d.id}" ${Number(d.id) === Number(deptId) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Reason for visit</label><select class="select" id="walkin-reason">
            <option>General enquiry</option><option>New admission</option><option>Fee payment</option>
            <option>Document request</option><option>Technical support</option><option>Exam registration</option></select></div>
        </div>
        <div class="flex gap-8 mt-20"><button class="btn btn-primary btn-lg" id="walkin-generate" disabled>${icon('ticket', 16)} Generate token</button>
          <span class="small muted" id="walkin-hint">Select a visitor first.</span></div>
      </div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');
    root.querySelectorAll('[data-go]').forEach(b => b.onclick = () => navigate(b.dataset.go));

    const results = root.querySelector('#walkin-results');
    const renderResults = (term = '') => {
      const filtered = students.filter(s => `${s.fullName} ${s.studentNo}`.toLowerCase().includes(term.toLowerCase())).slice(0, 8);
      results.innerHTML = filtered.length ? filtered.map(s => `<button class="waiting-row" data-student="${s.id}" style="width:100%;text-align:left;cursor:pointer">
        ${avatar(s, 'avatar-sm')}<div class="waiting-info"><strong>${esc(s.fullName)}</strong><span>${esc(s.studentNo)} · ${esc(s.program)}</span></div>
        ${s.tokens.waiting ? badge('waiting') : ''}
      </button>`).join('') : emptyState({ iconName: 'search', title: 'No matching visitors', message: 'Try another search or register a new visitor.' });
      results.querySelectorAll('[data-student]').forEach(b => b.onclick = () => {
        selected = students.find(s => String(s.id) === b.dataset.student);
        renderSelected();
      });
    };

    const renderSelected = () => {
      const holder = root.querySelector('#walkin-selected');
      const button = root.querySelector('#walkin-generate');
      const hint = root.querySelector('#walkin-hint');
      if (!selected) { holder.innerHTML = ''; button.disabled = true; hint.textContent = 'Select a visitor first.'; return; }
      holder.innerHTML = `<div class="waiting-row next">${avatar(selected)}<div class="waiting-info">
        <strong>${esc(selected.fullName)}</strong><span>${esc(selected.studentNo)} · ${esc(selected.email || 'Walk-in visitor')}</span></div>
        <button class="btn btn-sm" data-clear>Change</button></div>`;
      holder.querySelector('[data-clear]').onclick = () => { selected = null; renderSelected(); renderResults(); };
      button.disabled = false;
      hint.textContent = `Token will be issued to ${selected.fullName}.`;
    };

    const loadQueue = async () => {
      if (!deptId) return;
      try {
        const { queue } = await api.get('/api/queue', { deptId });
        root.querySelector('#walkin-queue').innerHTML = `<div class="stat-strip" style="grid-template-columns:repeat(2,1fr)">
          <div class="stat-box"><span>Waiting</span><strong>${queue.stats.waiting}</strong></div>
          <div class="stat-box"><span>Est. wait</span><strong>${queue.stats.estimatedWaitMinutes}m</strong></div></div>
          <h4 class="section-title">Next in line</h4>
          ${queue.waiting.length ? queue.waiting.slice(0, 4).map(t => `<div class="waiting-row"><span class="waiting-pos">${t.position}</span>
            <div class="waiting-info"><strong>${esc(t.tokenNumber)}</strong><span>${esc(t.studentName)}</span></div></div>`).join('') : '<div class="small muted">Queue is clear.</div>'}`;
      } catch { /* ignore */ }
    };

    root.querySelector('#walkin-search').addEventListener('input', e => renderResults(e.target.value));
    renderResults();
    renderSelected();
    await loadQueue();

    root.querySelector('#walkin-dept').onchange = e => { window._walkinDept = Number(e.target.value); deptId = Number(e.target.value); loadQueue(); };
    root.querySelector('[data-new-visitor]').onclick = () => {
      formModal({
        title: 'Register walk-in visitor',
        submitLabel: 'Register & select',
        values: { program: 'Walk-in visitor', yearLevel: 'N/A', ...(store.get('user').role === 'super_admin' ? { orgId: store.get('activeOrgId') } : {}) },
        fields: [
          ...(store.get('user').role === 'super_admin' ? [{ name: 'orgId', label: 'Organization ID', type: 'number', required: true, min: 1 }] : []),
          { name: 'fullName', label: 'Full name', required: true },
          { name: 'studentNo', label: 'Visitor number', required: true, placeholder: 'e.g. WALK-0012' },
          { name: 'phone', label: 'Phone' },
          { name: 'program', label: 'Program' },
          { name: 'yearLevel', label: 'Year level' }
        ],
        onSubmit: async values => {
          const r = await api.post('/api/students', values);
          students.unshift(r.student);
          selected = r.student;
          renderResults(); renderSelected();
          toast('Visitor registered', r.student.fullName, 'success');
        }
      });
    };

    root.querySelector('#walkin-generate').onclick = async () => {
      if (!selected || !deptId) return;
      try {
        const reason = root.querySelector('#walkin-reason').value;
        const result = await api.post('/api/tokens', {
          deptId, studentId: selected.id, visitReason: reason, source: 'walkin'
        });
        const token = result.token;
        const modal = openModal({
          title: 'Token issued',
          subtitle: 'Visitor can proceed to the waiting area.',
          size: 'narrow',
          body: `<div class="token-hero" style="text-align:center"><div class="th-label">${esc(token.deptName)}</div>
            <div class="th-number">${esc(token.tokenNumber)}</div><div class="th-dept">${esc(token.studentName)}</div>
            <div class="th-pills" style="justify-content:center"><div class="th-pill"><span>Position</span><strong>#${token.position}</strong></div>
            <div class="th-pill"><span>Est. wait</span><strong>${token.estimatedWaitMinutes} min</strong></div></div></div>`,
          footer: `<button class="btn" data-close>Close</button><button class="btn btn-primary" data-live>Open live queue</button>`
        });
        modal.el.querySelector('[data-live]').onclick = () => { modal.close(); navigate('/live-queue'); };
        selected = null;
        renderSelected(); renderResults();
        await loadQueue();
        toast('Token generated', `${token.tokenNumber} · ${token.studentName}`, 'success');
      } catch (err) { toast('Cannot generate token', err.message, 'error'); }
    };

    const timer = setInterval(loadQueue, 10000);
    return () => clearInterval(timer);
  }
};
