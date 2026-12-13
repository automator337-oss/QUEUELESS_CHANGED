import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, badge, emptyState, formModal, openModal, toast, colorStyle, debounce, fmtTime } from '../ui.js';
import { navigate } from '../router.js';

const REASONS = ['New admission', 'Fee payment', 'Exam registration', 'Document request', 'Technical support', 'Renewal', 'General enquiry'];

export default {
  async render() {
    const [{ departments }, { active }] = await Promise.all([
      api.get('/api/departments', { active: 'active' }),
      api.get('/api/tokens/my')
    ]);
    const search = window._genSearch || '';
    const filtered = departments.filter(d => `${d.name} ${d.code}`.toLowerCase().includes(search.toLowerCase()));

    return `<div class="page-head">
      <div><h1>Get a digital token</h1><p>Choose a service and receive your place in the queue instantly.</p></div>
      <div class="page-actions"><button class="btn" data-go="/my-tokens">${icon('ticket', 15)} My tokens</button></div>
    </div>
    ${active ? `<div class="card" style="border-color:#c7d2fe;background:var(--primary-soft);margin-bottom:18px">
      <div class="card-body flex" style="justify-content:space-between;gap:14px;flex-wrap:wrap">
        <div class="flex gap-12">${icon('alert', 20)}
          <div><strong style="font-size:13px">You already have an active token: ${esc(active.tokenNumber)}</strong>
          <div class="small muted">${esc(active.deptName)} · Position ${active.position} · Submitted ${esc(active.createdAt)}</div></div></div>
        <button class="btn btn-primary btn-sm" data-go="/my-tokens">Track it ${icon('arrow-right', 14)}</button>
      </div></div>` : ''}
    <div class="filter-bar">
      <div class="search-box" style="flex:1;max-width:380px">${icon('search', 16)}<input id="gen-search" placeholder="Search a department…" value="${esc(search)}"></div>
      <span class="badge">${filtered.length} services available</span>
    </div>
    ${filtered.length ? `<div class="dept-grid">${filtered.map(d => `<div class="dept-card" style="--dept-color:${esc(d.color)}">
      <div class="dept-card-top"><span class="dept-icon" style="${colorStyle(d.color)}">${icon(d.icon, 19)}</span>${badge('active')}</div>
      <h4>${esc(d.name)}</h4><div class="dept-code">${esc(d.code)} · ~${d.avgServiceMinutes} min per student</div>
      <p>${esc(d.description || 'Digital queue service')}</p>
      <div class="dept-metrics"><div class="dept-metric"><strong>${d.waiting}</strong><span>Waiting now</span></div>
        <div class="dept-metric"><strong>${d.today}</strong><span>Issued today</span></div></div>
      <button class="btn btn-primary btn-sm mt-16" style="width:100%" data-generate="${d.id}" ${active ? 'disabled title="Cancel your active token first"' : ''}>
        ${icon('ticket', 14)} Get token</button>
    </div>`).join('')}</div>` : `<div class="card">${emptyState({ iconName: 'search', title: 'No matching services', message: 'Try a different search term.' })}</div>`}`;
  },

  async mount() {
    const root = document.getElementById('view');
    root.querySelectorAll('[data-go]').forEach(b => b.onclick = () => navigate(b.dataset.go));
    root.querySelector('#gen-search')?.addEventListener('input', debounce(async e => {
      window._genSearch = e.target.value.trim();
      await import('../router.js').then(r => r.refresh());
      const input = document.getElementById('gen-search');
      input?.focus(); input?.setSelectionRange(input.value.length, input.value.length);
    }, 300));

    root.querySelectorAll('[data-generate]').forEach(btn => {
      btn.onclick = () => {
        const deptId = Number(btn.dataset.generate);
        const deptName = btn.closest('.dept-card').querySelector('h4').textContent;
        formModal({
          title: `Token for ${deptName}`,
          subtitle: 'Tell us what you need help with today.',
          submitLabel: 'Generate token',
          fields: [
            { name: 'visitReason', label: 'Reason for visit', type: 'select', required: true, placeholder: 'Select a reason', options: REASONS }
          ],
          onSubmit: async values => {
            const result = await api.post('/api/tokens', { deptId, visitReason: values.visitReason, source: 'online' });
            showToken(result.token, deptName);
          }
        });
      };
    });
  }
};

function showToken(token, deptName) {
  const modal = openModal({
    title: 'Your digital token',
    subtitle: 'Show this token at the counter when called.',
    size: 'narrow',
    body: `<div class="token-hero" style="text-align:center">
        <div class="th-label">${esc(deptName)}</div>
        <div class="th-number">${esc(token.tokenNumber)}</div>
        <div class="th-dept">${esc(token.deptName)}</div>
        <div class="th-pills" style="justify-content:center">
          <div class="th-pill"><span>Position</span><strong>#${token.position}</strong></div>
          <div class="th-pill"><span>Est. wait</span><strong>${token.estimatedWaitMinutes} min</strong></div>
        </div>
      </div>
      <p class="small muted text-center mt-16">We will notify you when your token is called. Keep this page open or check My Tokens.</p>`,
    footer: `<button class="btn" data-close>Close</button><button class="btn btn-primary" data-track>Track token ${icon('arrow-right', 14)}</button>`
  });
  modal.el.querySelector('[data-track]').onclick = () => { modal.close(); navigate('/my-tokens'); };
  toast('Token generated', `${token.tokenNumber} · Position ${token.position}`, 'success');
}
