import { api } from '../api.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, toast, formModal, confirmDialog, fmtDate, fmtDateTime } from '../ui.js';
import { navigate } from '../router.js';

function roleLabel(role) {
  return ({ super_admin: 'Super Administrator', admin: 'Administrator', staff: 'Department Staff', receptionist: 'Receptionist', student: 'Student' })[role] || role;
}

export default {
  async render() {
    const user = store.get('user');
    const student = store.get('student');
    const settings = store.get('settings');
    const shortcuts = [];
    if (user.role === 'student') {
      shortcuts.push(['/generate-token', 'Get a token', 'ticket']);
      shortcuts.push(['/my-tokens', 'Track my tokens', 'clock']);
    }
    if (['staff', 'receptionist', 'admin', 'super_admin'].includes(user.role)) {
      shortcuts.push(['/live-queue', 'Live queue', 'activity']);
      shortcuts.push(['/queue-board', 'Display board', 'monitor']);
    }
    if (['admin', 'super_admin'].includes(user.role)) {
      shortcuts.push(['/reports', 'Analytics', 'chart']);
      shortcuts.push(['/settings', 'System settings', 'settings']);
    }
    if (user.role === 'receptionist') shortcuts.push(['/walk-in', 'Walk-in desk', 'user-plus']);

    return `<div class="page-head">
      <div><h1>My profile</h1><p>Account details, security and workspace shortcuts.</p></div>
      <div class="page-actions"><button class="btn" data-change-password>${icon('lock', 15)} Change password</button>
        <button class="btn" data-logout>${icon('log-out', 15)} Sign out</button></div>
    </div>

    <div class="grid-main-side">
      <div>
        <div class="card">
          <div class="profile-head">
            <span class="avatar" style="background:${esc(user.avatarColor)}">${esc(user.fullName.split(/\s+/).slice(0, 2).map(p => p[0]).join(''))}</span>
            <div style="min-width:0"><h3>${esc(user.fullName)}</h3>
              <p>${esc(user.email)} · ${esc(roleLabel(user.role))}</p></div>
          </div>
          <div class="card-body">
            <div class="form-grid">
              <div class="small"><span class="muted">Organization</span><br><strong class="bold">${esc(user.orgName)}</strong></div>
              <div class="small"><span class="muted">ID number</span><br><strong class="bold">${esc(user.idNumber || '—')}</strong></div>
              <div class="small"><span class="muted">Account status</span><br><strong class="bold" style="color:var(--success)">Active</strong></div>
              <div class="small"><span class="muted">Phone</span><br><strong class="bold">${esc(user.phone || '—')}</strong></div>
              <div class="small"><span class="muted">Member since</span><br><strong class="bold">${esc(fmtDate(user.createdAt))}</strong></div>
              <div class="small"><span class="muted">Last sign in</span><br><strong class="bold">${esc(user.lastLoginAt ? fmtDateTime(user.lastLoginAt) : '—')}</strong></div>
              <div class="small"><span class="muted">Account ID</span><br><strong class="bold">#${user.id}</strong></div>
            </div>
            ${student ? `<div class="stat-strip mt-20">
              <div class="stat-box"><span>Student no.</span><strong style="font-size:14px">${esc(student.studentNo)}</strong></div>
              <div class="stat-box"><span>Program</span><strong style="font-size:14px">${esc(student.program || '—')}</strong></div>
              <div class="stat-box"><span>Year level</span><strong style="font-size:14px">${esc(student.yearLevel || '—')}</strong></div>
            </div>` : ''}
          </div>
        </div>

        <div class="card mt-20">
          <div class="card-head"><div><h3>Workspace shortcuts</h3><p>Jump back into the tools you use most.</p></div></div>
          <div class="card-body dept-grid" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr))">
            ${shortcuts.map(([path, label, ico]) => `<button class="btn" style="height:auto;padding:16px;flex-direction:column;align-items:flex-start;gap:10px" data-go="${path}">
              ${icon(ico, 20)}<strong>${esc(label)}</strong></button>`).join('')}
          </div>
        </div>
      </div>

      <div>
        <div class="card">
          <div class="card-head"><div><h3>Security</h3><p>Keep your account protected.</p></div></div>
          <div class="card-body stack">
            <div class="flex gap-12">${icon('shield', 20)}<div><strong class="small">Password</strong>
              <div class="small muted">Use at least 8 characters with a mix of letters, numbers and symbols.</div></div></div>
            <button class="btn btn-primary" data-change-password>${icon('lock', 14)} Update password</button>
            <div class="flex gap-12 mt-16">${icon('monitor', 20)}<div><strong class="small">Session</strong>
              <div class="small muted">Your session is valid for 7 days and is stored securely in an HTTP-only cookie.</div></div></div>
          </div>
        </div>

        <div class="card mt-20">
          <div class="card-head"><div><h3>Service information</h3><p>Current operating configuration.</p></div></div>
          <div class="card-body stack small">
            <div class="flex" style="justify-content:space-between"><span class="muted">Working hours</span><strong>${esc(settings?.workingHoursStart || '—')} – ${esc(settings?.workingHoursEnd || '—')}</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Queue limit</span><strong>${settings?.maxQueueSize || '—'}</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Default service time</span><strong>${settings?.avgServiceMinutes || '—'} min</strong></div>
            <div class="flex" style="justify-content:space-between"><span class="muted">Support</span><strong>${esc(settings?.supportEmail || '—')}</strong></div>
            ${settings?.announcements ? `<div class="mt-16" style="padding:12px;background:var(--warning-soft);border-radius:9px">${icon('info', 15)}<span style="margin-left:8px">${esc(settings.announcements)}</span></div>` : ''}
          </div>
        </div>

        <div class="card mt-20">
          <div class="card-body flex gap-12">${icon('zap', 20)}<div>
            <strong class="small">QUEUELESS</strong>
            <div class="small muted">Smart queue management · Built for modern service organizations.</div>
          </div></div>
        </div>
      </div>
    </div>`;
  },

  async mount() {
    const root = document.getElementById('view');
    const changePassword = () => {
      formModal({
        title: 'Change password',
        subtitle: 'Choose a strong password you have not used before.',
        size: 'narrow',
        submitLabel: 'Update password',
        fields: [
          { name: 'currentPassword', label: 'Current password', type: 'password', required: true },
          { name: 'newPassword', label: 'New password', type: 'password', required: true, hint: 'At least 8 characters.' },
          { name: 'confirmPassword', label: 'Confirm new password', type: 'password', required: true }
        ],
        onSubmit: async values => {
          if (values.newPassword !== values.confirmPassword) throw new Error('New passwords do not match.');
          await api.post('/api/auth/change-password', {
            currentPassword: values.currentPassword,
            newPassword: values.newPassword
          });
          toast('Password updated', 'Your new password is active.', 'success');
        }
      });
    };

    root.querySelectorAll('[data-change-password]').forEach(b => b.onclick = changePassword);
    root.querySelectorAll('[data-go]').forEach(b => b.onclick = () => navigate(b.dataset.go));
    root.querySelector('[data-logout]').onclick = async () => {
      const ok = await confirmDialog({ title: 'Sign out?', message: 'You will need to sign in again to continue.', confirmLabel: 'Sign out' });
      if (ok) window.dispatchEvent(new CustomEvent('auth:logout'));
    };
  }
};
