import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, badge, toast, emptyState, downloadCSV, fmtDate } from '../ui.js';
import { areaLineChart, barChart } from '../charts.js';
import { refresh } from '../router.js';

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function defaults() {
  const to = isoDate(new Date());
  const from = isoDate(new Date(Date.now() - 29 * 86400000));
  return {
    from: window._reportFrom || from,
    to: window._reportTo || to,
    deptId: window._reportDept || ''
  };
}

function scope(extra = {}) {
  const f = defaults();
  return store.scope({ from: f.from, to: f.to, deptId: f.deptId, ...extra });
}

function shortDate(value) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export default {
  async render() {
    const f = defaults();
    const [summaryData, trendData, hourlyData, deptData, staffData, deptList] = await Promise.all([
      api.get('/api/reports/summary', scope()),
      api.get('/api/reports/trend', scope()),
      api.get('/api/reports/hourly', scope()),
      api.get('/api/reports/departments', scope()),
      api.get('/api/reports/staff', scope()),
      api.get('/api/departments', { ...store.scope(), active: 'active' })
    ]);

    const s = summaryData.summary;
    const kpis = [
      { label: 'Tokens issued', value: s.total, iconName: 'ticket', tone: 'indigo', note: `${s.range?.from || f.from} → ${s.range?.to || f.to}` },
      { label: 'Completion rate', value: `${s.completionRate}%`, iconName: 'checkcircle', tone: 'teal', note: `${s.completed} completed` },
      { label: 'Avg. wait', value: `${s.avgWaitMinutes}m`, iconName: 'hourglass', tone: 'amber', note: 'Issue → call' },
      { label: 'Avg. service', value: `${s.avgServiceMinutes}m`, iconName: 'clock', tone: 'violet', note: 'Call → complete' },
      { label: 'Walk-ins', value: s.walkins, iconName: 'user-plus', tone: 'sky', note: `${s.priority} priority tokens` },
      { label: 'Skipped / cancelled', value: `${s.skipped} / ${s.cancelled}`, iconName: 'alert', tone: 'rose', note: `Skip rate ${s.skipRate}%` }
    ];

    const staffRows = staffData.staff.slice(0, 12).map(member => `<tr>
      <td><div class="flex gap-10"><span class="avatar avatar-sm" style="background:${esc(member.avatar_color || '#6366f1')}">${esc(member.full_name.split(/\s+/).slice(0, 2).map(p => p[0]).join(''))}</span>\n        <div><span class="cell-primary">${esc(member.full_name)}</span><div class="small muted">${esc(member.deptName)}</div></div></div></td>
      <td class="small">${esc(member.counterName)}</td>
      <td><strong>${member.served}</strong></td>
      <td><strong style="color:var(--success)">${member.completed}</strong></td>
      <td><strong style="color:var(--warning)">${member.skipped}</strong></td>
    </tr>`).join('');

    return `<div class="page-head">
      <div><h1>Reports & analytics</h1><p>Understand demand, throughput and staff performance across your services.</p></div>
      <div class="page-actions">
        <button class="btn" data-export>${icon('download', 15)} Export summary</button>
      </div>
    </div>

    <div class="filter-bar">
      <div class="field" style="gap:4px"><label class="tiny muted">From</label><input class="input" type="date" id="report-from" value="${esc(f.from)}"></div>
      <div class="field" style="gap:4px"><label class="tiny muted">To</label><input class="input" type="date" id="report-to" value="${esc(f.to)}"></div>
      <div class="field" style="gap:4px"><label class="tiny muted">Department</label>
        <select class="select" id="report-dept"><option value="">All departments</option>
          ${deptList.departments.map(d => `<option value="${d.id}" ${String(f.deptId) === String(d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
        </select></div>
      <button class="btn btn-primary" style="align-self:flex-end" data-apply>${icon('filter', 15)} Apply</button>
    </div>

    <div class="kpi-grid">${kpis.map(k => `<div class="kpi-card tone-${k.tone}">
      <div class="kpi-top"><span class="kpi-icon">${icon(k.iconName, 19)}</span></div>
      <div class="kpi-label">${esc(k.label)}</div><div class="kpi-value">${esc(k.value)}</div>
      <div class="kpi-trend">${esc(k.note)}</div>
    </div>`).join('')}</div>

    <div class="grid-main-side">
      <div class="card chart-card">
        <div class="card-head"><div><h3>Token volume over time</h3><p>Issued vs completed per day</p></div>
          <span class="badge badge-outline">${trendData.trend.length} days</span></div>
        <div class="card-body"><div id="report-trend"></div></div>
      </div>
      <div class="card chart-card">
        <div class="card-head"><div><h3>Peak hours</h3><p>When tokens are issued</p></div></div>
        <div class="card-body"><div id="report-hourly"></div></div>
      </div>
    </div>

    <div class="grid-main-side mt-20">
      <div class="card">
        <div class="card-head"><div><h3>Department performance</h3><p>Token volume and completion by service</p></div></div>
        <div class="table-wrap"><table class="data-table"><thead><tr>
          <th>Department</th><th>Issued</th><th>Completed</th><th>Waiting</th><th>Skipped</th><th>Completion</th>
        </tr></thead><tbody>
          ${deptData.departments.map(d => {
            const rate = d.total ? Math.round((d.completed / d.total) * 100) : 0;
            return `<tr><td><span class="flex gap-8"><span class="badge" style="background:${esc(d.color)}18;color:${esc(d.color)}">${esc(d.code)}</span>\n              <span class="cell-primary">${esc(d.name)}</span></span></td>
              <td><strong>${d.total}</strong></td><td><strong style="color:var(--success)">${d.completed}</strong></td>
              <td>${d.waiting}</td><td>${d.skipped}</td>
              <td style="min-width:130px"><div class="flex gap-8"><div class="progress" style="flex:1"><div class="progress-bar" style="width:${rate}%"></div></div><span class="small bold">${rate}%</span></div></td></tr>`;
          }).join('') || '<tr><td colspan="6" class="text-center muted">No department data</td></tr>'}
        </tbody></table></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Staff activity</h3><p>Tokens handled by assigned counters</p></div></div>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Counter</th><th>Handled</th><th>Done</th><th>Skipped</th></tr></thead><tbody>
          ${staffRows || '<tr><td colspan="5" class="text-center muted">No staff activity in this period</td></tr>'}
        </tbody></table></div>
      </div>
    </div>

    <div class="card mt-20">
      <div class="card-head"><div><h3>Queue distribution</h3><p>Share of issued tokens by department</p></div></div>
      <div class="card-body"><div id="report-dept-chart"></div></div>
    </div>

    <div class="card mt-20">
      <div class="card-body flex gap-12 small muted">
        ${icon('info', 16)}
        <span>Report window: <strong>${esc(fmtDate(f.from))}</strong> to <strong>${esc(fmtDate(f.to))}</strong>. All figures are calculated from persisted token records${f.deptId ? ' for the selected department' : ''}.</span>
      </div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');

    root.querySelector('[data-apply]').onclick = () => {
      window._reportFrom = root.querySelector('#report-from').value;
      window._reportTo = root.querySelector('#report-to').value;
      window._reportDept = root.querySelector('#report-dept').value;
      refresh();
    };

    root.querySelector('[data-export]').onclick = async () => {
      try {
        const [summary, trend, depts] = await Promise.all([
          api.get('/api/reports/summary', scope()),
          api.get('/api/reports/trend', scope()),
          api.get('/api/reports/departments', scope())
        ]);
        const rows = [
          { Metric: 'Tokens issued', Value: summary.summary.total },
          { Metric: 'Completed', Value: summary.summary.completed },
          { Metric: 'Completion rate', Value: `${summary.summary.completionRate}%` },
          { Metric: 'Average wait (min)', Value: summary.summary.avgWaitMinutes },
          { Metric: 'Average service (min)', Value: summary.summary.avgServiceMinutes },
          { Metric: 'Walk-ins', Value: summary.summary.walkins },
          { Metric: 'Skipped', Value: summary.summary.skipped },
          { Metric: 'Cancelled', Value: summary.summary.cancelled },
          ...trend.trend.map(t => ({ Metric: `Daily ${t.date}`, Value: t.total })),
          ...depts.departments.map(d => ({ Metric: `Department ${d.name}`, Value: d.total }))
        ];
        downloadCSV(`queueless-report-${defaults().from}-to-${defaults().to}.csv`, rows);
        toast('Report exported', 'CSV downloaded successfully.', 'success');
      } catch (err) { toast('Export failed', err.message, 'error'); }
    };

    try {
      const [trendData, hourlyData, deptData] = await Promise.all([
        api.get('/api/reports/trend', scope()),
        api.get('/api/reports/hourly', scope()),
        api.get('/api/reports/departments', scope())
      ]);

      areaLineChart(document.getElementById('report-trend'), {
        labels: trendData.trend.map(t => shortDate(t.date)),
        series: [
          { label: 'Issued', color: '#4f46e5', data: trendData.trend.map(t => t.total) },
          { label: 'Completed', color: '#10b981', data: trendData.trend.map(t => t.completed) }
        ],
        height: 260
      });

      barChart(document.getElementById('report-hourly'), {
        data: hourlyData.hourly.map(h => ({
          label: `${String(h.hour).padStart(2, '0')}:00`,
          value: h.count,
          color: h.count > 0 ? '#4f46e5' : '#cbd5e1'
        })),
        height: 260
      });

      barChart(document.getElementById('report-dept-chart'), {
        horizontal: true,
        data: deptData.departments.map(d => ({ label: d.name, value: d.total, color: d.color }))
      });
    } catch (err) {
      toast('Charts could not load', err.message, 'error');
    }
  }
};
