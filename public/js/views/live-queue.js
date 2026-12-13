import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, toast, emptyState, minutesLabel } from '../ui.js';
import { refresh } from '../router.js';

function counterCard(c) {
  const token = c.current;
  const status = token?.status || 'idle';
  const actions = token ? `
    ${status === 'called' ? `<button class="btn btn-sm btn-success" data-action="start" data-id="${token.id}">${icon('play', 13)} Start</button>` : ''}
    <button class="btn btn-sm btn-primary" data-action="complete" data-id="${token.id}">${icon('check', 13)} Complete</button>
    <button class="btn btn-sm" data-action="skip" data-id="${token.id}">${icon('skip', 13)} Skip</button>
    <button class="btn btn-sm" data-action="recall" data-id="${token.id}">${icon('recall', 13)} Recall</button>` :
    '<span class="small muted">Ready for the next token</span>';
  return `<div class="counter-card ${status}">
    <div class="counter-card-head"><span class="counter-name">${esc(c.name)}</span><span class="counter-code">${esc(c.code)}</span></div>
    <div class="counter-token ${token ? '' : 'idle'}">${token ? esc(token.tokenNumber) : '—'}</div>
    <div class="counter-person">${token ? esc(token.studentName) : 'No active token'}</div>
    <div class="small muted mt-16">${esc(c.location || 'Service point')} · ${c.staff.length} staff assigned</div>
    <div class="counter-foot">${actions}</div>
  </div>`;
}

export default {
  async render() {
    const { departments } = await api.get('/api/departments', { ...store.scope(), active: 'active' });
    if (!departments.length) {
      return `<div class="page-head"><div><h1>Live queue</h1><p>Real-time counter operations.</p></div></div>
        <div class="card">${emptyState({ iconName: 'layers', title: 'No active departments', message: 'Create a department before managing a queue.' })}</div>`;
    }
    const fromHash = new URLSearchParams((location.hash.split('?')[1] || '')).get('dept');
    const deptId = Number(fromHash || window._liveDept || departments[0].id);
    window._liveDept = deptId;
    return `<div class="page-head">
      <div><h1>Live queue management</h1><p>Call, serve and track tokens in real time.</p></div>
      <div class="page-actions">
        <select class="select" id="live-dept" style="width:auto;min-width:210px">
          ${departments.map(d => `<option value="${d.id}" ${Number(d.id) === deptId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
        </select>
        <button class="btn btn-primary" data-action="call-next">${icon('bell', 15)} Call next token</button>
        <button class="btn btn-icon" data-refresh title="Refresh">${icon('refresh', 16)}</button>
      </div>
    </div>
    <div id="live-stats" class="stat-strip"></div>
    <div class="grid-main-side">
      <div class="card">
        <div class="card-head"><div><h3>Service counters</h3><p>Currently serving and available counters</p></div>
          <span class="live-pill"><span class="live-dot"></span>Live</span></div>
        <div class="card-body"><div class="counter-grid" id="live-counters"></div></div>
      </div>
      <div>
        <div class="card">
          <div class="card-head"><div><h3>Waiting queue</h3><p>Next tokens in line</p></div></div>
          <div class="card-body"><div class="waiting-list" id="live-waiting"></div></div>
        </div>
        <div class="card mt-20">
          <div class="card-head"><div><h3>Recently finished</h3><p>Completed, skipped and cancelled</p></div></div>
          <div class="card-body"><div class="stack" id="live-recent"></div></div>
        </div>
        <div class="card mt-20" id="live-unassigned-card" hidden>
          <div class="card-head"><div><h3>In progress</h3><p>Called tokens without a counter</p></div></div>
          <div class="card-body"><div class="stack" id="live-unassigned"></div></div>
        </div>
      </div>
    </div>`;
  },

  async mount(params) {
    const root = document.getElementById('view');
    if (!root.querySelector('#live-dept')) return;

    async function load() {
      try {
        const { queue } = await api.get('/api/queue', { deptId: window._liveDept });
        const s = queue.stats;
        document.getElementById('live-stats').innerHTML = `
          <div class="stat-box"><span>Waiting</span><strong style="color:var(--warning)">${s.waiting}</strong></div>
          <div class="stat-box"><span>Called</span><strong style="color:var(--primary)">${s.called}</strong></div>
          <div class="stat-box"><span>Serving</span><strong style="color:var(--info)">${s.serving}</strong></div>
          <div class="stat-box"><span>Completed</span><strong style="color:var(--success)">${s.completed}</strong></div>
          <div class="stat-box"><span>Avg. service</span><strong>${s.avgServiceMinutes || '—'}m</strong></div>
          <div class="stat-box"><span>Est. wait</span><strong>${s.estimatedWaitMinutes}m</strong></div>`;

        document.getElementById('live-counters').innerHTML = queue.counters.length
          ? queue.counters.map(counterCard).join('')
          : emptyState({ iconName: 'monitor', title: 'No counters configured', message: 'Add counters for this department to start calling tokens.' });

        document.getElementById('live-waiting').innerHTML = queue.waiting.length
          ? queue.waiting.map((t, i) => `<div class="waiting-row ${i === 0 ? 'next' : ''}">
              <span class="waiting-pos">${t.position}</span>
              <div class="waiting-info"><strong>${esc(t.tokenNumber)}</strong>
                <span>${esc(t.studentName)} · ${esc(t.visitReason || 'General service')}</span></div>
              <button class="btn btn-sm btn-primary" data-action="call-token" data-id="${t.id}">${icon('bell', 12)} Call</button>
            </div>`).join('')
          : emptyState({ iconName: 'checkcircle', title: 'Queue is clear', message: 'There are no waiting tokens right now.' });

        document.getElementById('live-recent').innerHTML = queue.recent.length
          ? queue.recent.map(t => `<div class="flex gap-10" style="padding:7px 0;border-bottom:1px solid var(--border)">
              <span class="badge badge-${esc(t.status)}">${esc(t.tokenNumber)}</span>
              <span class="small muted truncate">${esc(t.studentName)}</span>
              <span class="small muted" style="margin-left:auto">${esc(minutesLabel(t.estimatedWaitMinutes))}</span>
            </div>`).join('')
          : '<div class="small muted">No recent activity.</div>';

        const unassigned = (queue.active || []).filter(t => !t.counterId);
        const unassignedCard = document.getElementById('live-unassigned-card');
        if (unassignedCard) unassignedCard.hidden = unassigned.length === 0;
        const unassignedList = document.getElementById('live-unassigned');
        if (unassignedList) {
          unassignedList.innerHTML = unassigned.map(t => `<div class="waiting-row">
              <span class="waiting-pos">${esc(t.tokenNumber.split('-').pop())}</span>
              <div class="waiting-info"><strong>${esc(t.tokenNumber)} · ${esc(t.studentName)}</strong>
                <span>${esc(t.status)} · no counter attached</span></div>
              ${t.status === 'called' ? `<button class="btn btn-sm btn-success" data-action="start" data-id="${t.id}">${icon('play', 12)} Start</button>` : ''}
              <button class="btn btn-sm btn-primary" data-action="complete" data-id="${t.id}">${icon('check', 12)} Complete</button>
              <button class="btn btn-sm" data-action="recall" data-id="${t.id}">${icon('recall', 12)} Requeue</button>
            </div>`).join('');
        }
      } catch (err) {
        toast('Queue refresh failed', err.message, 'error');
      }
    }

    const act = async (action, id) => {
      try {
        if (action === 'call-next') {
          const r = await api.post('/api/queue/next', { deptId: Number(window._liveDept) });
          toast('Token called', `${r.token.tokenNumber} → ${r.token.counterName || 'counter'}`, 'success');
        } else {
          const endpoint = action === 'call-token' ? 'call' : action;
          const r = await api.post(`/api/tokens/${id}/${endpoint}`, {});
          toast(`Token ${endpoint}`, `${r.token.tokenNumber} updated.`, 'success');
        }
        await load();
      } catch (err) { toast('Action failed', err.message, 'error'); }
    };

    const onClick = async e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      await act(btn.dataset.action, btn.dataset.id);
    };
    root.addEventListener('click', onClick);
    root.querySelector('[data-refresh]')?.addEventListener('click', load);
    root.querySelector('#live-dept').onchange = e => { window._liveDept = Number(e.target.value); load(); };

    const unsubscribe = store.on('live', payload => {
      if (payload?.token && Number(payload.token.deptId) === Number(window._liveDept)) load();
    });
    const timer = setInterval(load, 10000);
    await load();

    if (params?.dept) { window._liveDept = Number(params.dept); await load(); }
    return () => { clearInterval(timer); unsubscribe(); root.removeEventListener('click', onClick); };
  }
};
