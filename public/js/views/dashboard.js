import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, fmtTime, relativeTime, avatar, activityIcon, emptyState, toast } from '../ui.js';
import { areaLineChart, barChart, donutChart } from '../charts.js';
import { navigate, refresh } from '../router.js';

function quickActions(role) {
  const actions = [];
  if (role === 'student') actions.push(['/generate-token', 'Get a token', 'ticket', 'primary']);
  if (['staff', 'receptionist', 'admin', 'super_admin'].includes(role)) actions.push(['/live-queue', 'Open live queue', 'activity', 'primary']);
  if (['admin', 'super_admin'].includes(role)) actions.push(['/departments', 'Manage departments', 'layers', '']);
  if (role === 'super_admin') actions.push(['/organizations', 'Organizations', 'building', '']);
  if (role === 'receptionist') actions.push(['/walk-in', 'Register walk-in', 'user-plus', '']);
  return `<div class="page-actions">
    ${actions.map(([path, label, ico, cls]) => `<button class="btn ${cls}" data-go="${path}">${icon(ico, 15)} ${esc(label)}</button>`).join('')}
    <button class="btn btn-icon" data-refresh title="Refresh data">${icon('refresh', 16)}</button>
  </div>`;
}

export default {
  async render() {
    const data = await api.get('/api/dashboard', store.scope());
    const user = store.get('user');
    const role = data.role;

    const kpis = data.kpis.map(k => `<div class="kpi-card tone-${esc(k.tone)}">
      <div class="kpi-top"><span class="kpi-icon">${icon(k.icon, 19)}</span></div>
      <div class="kpi-label">${esc(k.label)}</div>
      <div class="kpi-value">${esc(k.value)}</div>
      <div class="kpi-trend">${icon('trend-up', 12)} ${esc(k.trend)}</div>
    </div>`).join('');

    const live = data.liveQueues.map(q => `<div class="waiting-row" style="margin-bottom:8px">
      <span class="dept-icon" style="width:34px;height:34px;border-radius:9px;display:grid;place-items:center;background:${esc(q.dept.color)}18;color:${esc(q.dept.color)}">${icon('layers', 16)}</span>
      <div class="waiting-info"><strong>${esc(q.dept.name)}</strong>
        <span>${q.stats.waiting} waiting · ${q.stats.completed} completed today</span></div>
      ${q.current[0] ? `<span class="badge badge-serving">${esc(q.current[0].tokenNumber)}</span>` : '<span class="badge badge-inactive">Idle</span>'}
      <button class="btn btn-sm" data-go="/live-queue?dept=${q.dept.id}">View</button>
    </div>`).join('');

    const recent = data.recentTokens.slice(0, 5).map(t => `<tr>
      <td class="cell-primary">${esc(t.tokenNumber)}</td>
      <td><span class="flex gap-8">${avatar({ fullName: t.studentName, avatarColor: t.deptColor }, 'avatar-xs')}${esc(t.studentName)}</span></td>
      <td>${esc(t.deptName)}</td>
      <td>${badge(t.status)}</td>
      <td class="muted small">${esc(relativeTime(t.createdAt))}</td>
    </tr>`).join('');

    const activities = data.activities.slice(0, 5).map(a => `<div class="tl-item">
      <span class="tl-dot done">${icon(activityIcon(a.action), 11)}</span>
      <div><strong>${esc(a.action.replace('_', ' '))} · ${esc(a.entity)}</strong>
      <span>${esc(a.actor || a.details || 'System event')} · ${esc(relativeTime(a.created_at))}</span></div>
    </div>`).join('');

    const announcements = store.get('settings')?.announcements;
    return `<div class="page-head">
      <div><h1>Good ${greeting()}, ${esc(user.fullName.split(' ')[0])}</h1>
      <p>${esc(user.orgName)} · ${esc(user.role.replace('_', ' '))} workspace overview</p></div>
      ${quickActions(role)}
    </div>
    ${role === 'student' && data.context.activeToken ? `<div class="card" style="margin-bottom:18px;border-color:#c7d2fe;background:var(--primary-soft)">
      <div class="card-body flex" style="justify-content:space-between;gap:14px;flex-wrap:wrap">
        <div class="flex gap-12">${icon('ticket', 22)}<div><strong style="font-size:14px">Your active token: ${esc(data.context.activeToken.tokenNumber)}</strong>
        <div class="small muted">${esc(data.context.activeToken.deptName)} · Position ${data.context.activeToken.position} · About ${data.context.activeToken.estimatedWaitMinutes} min</div></div></div>
        <button class="btn btn-primary btn-sm" data-go="/my-tokens">Track token ${icon('arrow-right', 14)}</button>
      </div></div>` : ''}
    ${announcements ? `<div class="card" style="margin-bottom:18px;background:var(--warning-soft);border-color:#fde68a">
      <div class="card-body flex gap-12">${icon('info', 18)}<span class="small">${esc(announcements)}</span></div></div>` : ''}
    <div class="kpi-grid">${kpis}</div>
    <div class="grid-main-side">
      <div>
        <div class="card chart-card">
          <div class="card-head"><div><h3>Token volume</h3><p>Issued vs completed over the last 7 days</p></div>
            <span class="badge badge-outline">Last 7 days</span></div>
          <div class="card-body"><div id="volume-chart"></div></div>
        </div>
        <div class="card mt-20">
          <div class="card-head"><div><h3>Department activity</h3><p>Tokens issued today by service</p></div>
            <button class="btn btn-link" data-go="/reports">Full report ${icon('arrow-right', 13)}</button></div>
          <div class="card-body"><div id="dept-chart"></div></div>
        </div>
      </div>
      <div>
        <div class="card">
          <div class="card-head"><div><h3>Today's status</h3><p>Live breakdown</p></div></div>
          <div class="card-body"><div id="status-chart"></div></div>
        </div>
        <div class="card mt-20">
          <div class="card-head"><div><h3>Live queues</h3><p>${data.liveQueues.length} active services</p></div></div>
          <div class="card-body tight">${live || emptyState({ iconName: 'activity', title: 'No active queues', message: 'Queues will appear here when departments are open.' })}</div>
        </div>
      </div>
    </div>
    <div class="grid-main-side mt-20">
      <div class="card">
        <div class="card-head"><div><h3>Recent tokens</h3><p>Latest activity across the system</p></div>
          <button class="btn btn-link" data-go="/history">View all ${icon('arrow-right', 13)}</button></div>
        <div class="table-wrap"><table class="data-table"><thead><tr>
          <th>Token</th><th>Student</th><th>Department</th><th>Status</th><th>Issued</th>
        </tr></thead><tbody>${recent || '<tr><td colspan="5" class="text-center muted">No tokens yet</td></tr>'}</tbody></table></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Activity log</h3><p>Recent changes</p></div></div>
        <div class="card-body">${activities || emptyState({ iconName: 'list', title: 'No activity yet', message: 'Actions will be recorded here.' })}</div>
      </div>
    </div>`;
  },

  async mount() {
    const data = await api.get('/api/dashboard', store.scope());
    areaLineChart(document.getElementById('volume-chart'), {
      labels: data.charts.last7.map(d => d.label),
      series: [
        { label: 'Issued', color: '#4f46e5', data: data.charts.last7.map(d => d.total) },
        { label: 'Completed', color: '#10b981', data: data.charts.last7.map(d => d.completed) }
      ],
      height: 250
    });
    const deptEl = document.getElementById('dept-chart');
    if (deptEl) {
      barChart(deptEl, {
        horizontal: true,
        data: data.charts.byDept.slice(0, 7).map(d => ({ label: `${d.code} · ${d.name}`, value: d.total, color: d.color }))
      });
    }
    donutChart(document.getElementById('status-chart'), {
      data: data.charts.status.filter(s => s.value > 0).map(s => ({ label: s.label, value: s.value, color: s.color })),
      totalLabel: 'Today'
    });
    const root = document.getElementById('view');
    root.querySelectorAll('[data-go]').forEach(btn => btn.onclick = () => navigate(btn.dataset.go));
    root.querySelector('[data-refresh]')?.addEventListener('click', async () => { await refresh(); toast('Refreshed', 'Dashboard data is up to date.', 'success'); });
  }
};

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
