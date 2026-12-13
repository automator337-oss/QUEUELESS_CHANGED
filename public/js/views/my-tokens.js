import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, toast, confirmDialog, emptyState, fmtDateTime, relativeTime } from '../ui.js';
import { navigate } from '../router.js';

function timeline(token) {
  const steps = [
    { label: 'Token issued', time: token.createdAt, done: true, current: token.status === 'waiting' },
    { label: 'Called to counter', time: token.calledAt, done: !!token.calledAt, current: token.status === 'called' },
    { label: 'Service started', time: token.startedAt, done: !!token.startedAt, current: token.status === 'serving' },
    { label: 'Completed', time: token.completedAt, done: token.status === 'completed', current: false }
  ];
  return `<div class="timeline">${steps.map(s => `<div class="tl-item">
    <span class="tl-dot ${s.current ? 'current' : s.done ? 'done' : ''}">${s.done ? icon('check', 11) : ''}</span>
    <div><strong>${esc(s.label)}</strong><span>${s.time ? esc(fmtDateTime(s.time)) : 'Pending'}</span></div>
  </div>`).join('')}</div>`;
}

export default {
  async render() {
    const { tokens, active } = await api.get('/api/tokens/my');
    const history = tokens.filter(t => !['waiting', 'called', 'serving'].includes(t.status)).slice(0, 12);
    return `<div class="page-head">
      <div><h1>My tokens</h1><p>Track your live queue position and review past visits.</p></div>
      <div class="page-actions"><button class="btn btn-primary" data-go="/generate-token">${icon('plus', 15)} New token</button></div>
    </div>
    <div id="active-root"></div>
    <div class="grid-main-side mt-20">
      <div class="card">
        <div class="card-head"><div><h3>Token history</h3><p>Your previous visits</p></div></div>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Token</th><th>Department</th><th>Status</th><th>Issued</th></tr></thead><tbody>
          ${history.map(t => `<tr><td class="cell-primary">${esc(t.tokenNumber)}</td><td>${esc(t.deptName)}</td><td>${badge(t.status)}</td><td class="small muted">${esc(relativeTime(t.createdAt))}</td></tr>`).join('')
            || '<tr><td colspan="4" class="text-center muted">No completed visits yet</td></tr>'}
        </tbody></table></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>How it works</h3><p>Your visit, step by step</p></div></div>
        <div class="card-body" id="timeline-root">${active ? timeline(active) : emptyState({ iconName: 'ticket', title: 'No active token', message: 'Generate a token to see live updates here.' })}</div>
      </div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');
    root.querySelectorAll('[data-go]').forEach(b => b.onclick = () => navigate(b.dataset.go));

    async function load() {
      try {
        const { tokens, active } = await api.get('/api/tokens/my');
        const activeRoot = document.getElementById('active-root');
        if (!activeRoot) return;
        if (!active) {
          activeRoot.innerHTML = `<div class="card">${emptyState({
            iconName: 'ticket', title: 'No active token', message: 'Choose a department and generate a digital token to join a queue.',
            actionLabel: 'Browse services'
          })}</div>`;
          activeRoot.querySelector('[data-empty-action]').onclick = () => navigate('/generate-token');
          document.getElementById('timeline-root').innerHTML = emptyState({ iconName: 'clock', title: 'Nothing to track', message: 'Your active token timeline will appear here.' });
          return;
        }
        const progress = active.status === 'waiting'
          ? Math.max(8, 100 - Math.min(95, active.position * 12))
          : active.status === 'called' ? 92 : active.status === 'serving' ? 100 : 100;
        activeRoot.innerHTML = `<div class="token-hero">
          <div class="th-label">${esc(active.deptName)} · ${esc(active.tokenNumber)}</div>
          <div class="th-number">${esc(active.tokenNumber)}</div>
          <div class="th-dept">${esc(active.visitReason || 'General service')} · Issued ${esc(active.issuedDate)}</div>
          <div class="th-pills">
            <div class="th-pill"><span>Status</span><strong>${esc(active.status)}</strong></div>
            <div class="th-pill"><span>Position</span><strong>${active.position || '—'}</strong></div>
            <div class="th-pill"><span>Est. wait</span><strong>${active.estimatedWaitMinutes} min</strong></div>
            <div class="th-pill"><span>Counter</span><strong>${esc(active.counterName || '—')}</strong></div>
          </div>
          <div style="margin-top:20px;position:relative;z-index:1">
            <div class="progress" style="background:rgba(255,255,255,.12)"><div class="progress-bar" style="width:${progress}%;background:#818cf8"></div></div>
          </div>
        </div>
        <div class="flex gap-8 mt-16">
          <button class="btn btn-danger" data-cancel-token="${active.id}">${icon('x', 14)} Cancel token</button>
          <button class="btn" data-refresh-token>${icon('refresh', 14)} Refresh</button>
        </div>`;
        activeRoot.querySelector('[data-refresh-token]').onclick = load;
        activeRoot.querySelector('[data-cancel-token]').onclick = async () => {
          const ok = await confirmDialog({ title: 'Cancel this token?', message: 'You will lose your place in the queue.', confirmLabel: 'Cancel token', danger: true });
          if (!ok) return;
          try {
            await api.post(`/api/tokens/${active.id}/cancel`, {});
            toast('Token cancelled', active.tokenNumber, 'success');
            await load();
          } catch (err) { toast('Cannot cancel', err.message, 'error'); }
        };
        const tl = document.getElementById('timeline-root');
        if (tl) tl.innerHTML = timeline(active);
      } catch (err) {
        toast('Refresh failed', err.message, 'error');
      }
    }

    const unsubscribe = store.on('live', payload => {
      if (payload?.token && payload.token.studentId === store.get('student')?.id) load();
    });
    const timer = setInterval(load, 9000);
    await load();
    return () => { clearInterval(timer); unsubscribe(); };
  }
};
