import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, emptyState } from '../ui.js';

export default {
  async render() {
    return `<div class="page-head">
      <div><h1>Queue display board</h1><p>Live status across every department — ideal for screens in waiting areas.</p></div>
      <div class="page-actions"><span class="live-pill"><span class="live-dot"></span>Auto-updating</span></div>
    </div>
    <div id="board-root"></div>`;
  },

  async mount() {
    const root = document.getElementById('board-root');
    async function load() {
      try {
        const { boards } = await api.get('/api/queue/board', store.scope());
        root.innerHTML = boards.length ? `<div class="grid-2">${boards.map(b => `<div class="card">
          <div class="card-head"><div><h3>${esc(b.dept.name)}</h3><p>${esc(b.dept.code)} · ~${b.dept.avgServiceMinutes} min per service</p></div>
            <span class="badge badge-outline">${b.stats.waiting} waiting</span></div>
          <div class="card-body">
            <h4 class="section-title">Now serving</h4>
            <div class="counter-grid">${b.nowServing.length ? b.nowServing.map(t => `<div class="counter-card ${t.status}">
              <div class="counter-card-head"><span class="counter-name">${esc(t.counterName || 'Counter')}</span>${badge(t.status)}</div>
              <div class="counter-token">${esc(t.tokenNumber)}</div>
              <div class="counter-person">${esc(t.studentName)}</div>
            </div>`).join('') : '<div class="small muted">No active tokens</div>'}</div>
            <h4 class="section-title mt-20">Up next</h4>
            <div class="waiting-list">${b.waiting.length ? b.waiting.slice(0, 5).map((t, i) => `<div class="waiting-row ${i === 0 ? 'next' : ''}">
              <span class="waiting-pos">${t.position}</span><div class="waiting-info"><strong>${esc(t.tokenNumber)}</strong>
              <span>${esc(t.studentName)}</span></div><span class="small muted">~${t.estimatedWaitMinutes}m</span>
            </div>`).join('') : '<div class="small muted">Queue is clear</div>'}</div>
          </div>
        </div>`).join('')}</div>` : `<div class="card">${emptyState({ iconName: 'layers', title: 'No active departments', message: 'Boards will appear when departments are active.' })}</div>`;
      } catch (err) {
        root.innerHTML = `<div class="card">${emptyState({ iconName: 'alert', title: 'Could not load board', message: err.message })}</div>`;
      }
    }
    const unsubscribe = store.on('live', load);
    const timer = setInterval(load, 8000);
    await load();
    return () => { clearInterval(timer); unsubscribe(); };
  }
};
