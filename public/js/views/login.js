import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, toast } from '../ui.js';

const ROLES = [
  { value: 'student', label: 'Student' },
  { value: 'staff', label: 'Department staff' },
  { value: 'receptionist', label: 'Receptionist' },
  { value: 'admin', label: 'Administrator' }
];

let mode = 'login';
let organizations = [];

export async function renderLogin(container) {
  try {
    organizations = (await api.get('/api/public/organizations')).organizations || [];
  } catch { organizations = []; }
  paint(container);
}

function paint(container) {
  const register = mode === 'register';
  container.innerHTML = `<div class="login-page">
    <aside class="login-aside">
      <div class="login-brand"><span class="brand-mark">Q</span><span>QUEUELESS<small style="display:block;font-size:9px;letter-spacing:.16em;color:#6f7f99;text-transform:uppercase">Queue intelligence</small></span></div>
      <div class="login-hero">
        <h1>Waiting lines,<br><span>reimagined.</span></h1>
        <p>A smart digital queue platform that keeps students moving and service teams in sync — without the crowd at the counter.</p>
        <div class="login-features">
          <div class="login-feature"><span class="fi">${icon('ticket', 18)}</span><div><strong>Digital tokens in seconds</strong><span>Generate, track and manage queues from any device.</span></div></div>
          <div class="login-feature"><span class="fi">${icon('activity', 18)}</span><div><strong>Live queue visibility</strong><span>Real-time positions, wait estimates and counter status.</span></div></div>
          <div class="login-feature"><span class="fi">${icon('chart', 18)}</span><div><strong>Actionable analytics</strong><span>Understand demand and keep every department efficient.</span></div></div>
        </div>
      </div>
      <div class="login-footer-note">© ${new Date().getFullYear()} QUEUELESS · Salim Habib University</div>
    </aside>

    <main class="login-main">
      <div class="login-form-wrap">
        <h2>${register ? 'Create your account' : 'Welcome back'}</h2>
        <p class="sub">${register
          ? 'Tell us who you are, then sign in to your workspace.'
          : 'Sign in to your Salim Habib University QUEUELESS workspace.'}</p>
        <div class="login-error" id="login-error" hidden></div>
        <form class="login-form" id="login-form" novalidate>
          ${register ? `
            <div class="field" data-field="role"><label>I am a <span class="req">*</span></label>
              <select class="select" name="role" required>
                ${ROLES.map(r => `<option value="${r.value}">${esc(r.label)}</option>`).join('')}
              </select>
              <span class="hint">The first account on a fresh system becomes the Super Administrator.</span>
              <span class="field-error" data-error hidden></span></div>
            <div class="field" data-field="orgId"><label>Organization <span class="req">*</span></label>
              <select class="select" name="orgId" required>
                ${organizations.map(o => `<option value="${o.id}" ${o.type === 'university' ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
              </select>
              <span class="field-error" data-error hidden></span></div>
            <div class="field" data-field="fullName"><label>Full name <span class="req">*</span></label>
              <input class="input" name="fullName" placeholder="e.g. Ayesha Khan" required minlength="2">
              <span class="field-error" data-error hidden></span></div>
            <div class="field" data-field="idNumber"><label>ID number <span class="req">*</span></label>
              <input class="input" name="idNumber" placeholder="Student or employee ID" required>
              <span class="field-error" data-error hidden></span></div>
            <div class="field" id="student-fields" data-field="program"><label>Program</label>
              <input class="input" name="program" placeholder="e.g. BS Computer Science">
              <span class="field-error" data-error hidden></span></div>
            <div class="field" id="year-field" data-field="yearLevel"><label>Year level</label>
              <input class="input" name="yearLevel" placeholder="e.g. 1st">
              <span class="field-error" data-error hidden></span></div>
          ` : ''}
          <div class="field" data-field="email"><label>Email address <span class="req">*</span></label>
            <div class="input-icon-wrap">${icon('mail', 16)}
              <input class="input" name="email" type="email" placeholder="you@shu.edu.pk" autocomplete="username" required></div>
            <span class="field-error" data-error hidden></span></div>
          <div class="field" data-field="password"><label>Password <span class="req">*</span></label>
            <div class="input-icon-wrap">${icon('lock', 16)}
              <input class="input" name="password" type="password" placeholder="At least 8 characters" autocomplete="${register ? 'new-password' : 'current-password'}" required minlength="8"></div>
            <span class="field-error" data-error hidden></span></div>
          ${register ? `<div class="field" data-field="confirmPassword"><label>Confirm password <span class="req">*</span></label>
            <div class="input-icon-wrap">${icon('lock', 16)}
              <input class="input" name="confirmPassword" type="password" placeholder="Repeat your password" autocomplete="new-password" required minlength="8"></div>
            <span class="field-error" data-error hidden></span></div>` : ''}
          <button class="btn btn-primary" type="submit">${register ? 'Create account' : 'Sign in'} ${icon('arrow-right', 16)}</button>
        </form>

        <div class="login-toggle">${register ? 'Already registered?' : 'New to QUEUELESS?'}
          <button type="button" id="toggle-mode">${register ? 'Sign in instead' : 'Create your account'}</button></div>
      </div>
    </main>
  </div>`;

  const errorBox = container.querySelector('#login-error');
  const clearErrors = () => {
    errorBox.hidden = true;
    errorBox.textContent = '';
    container.querySelectorAll('[data-error]').forEach(el => {
      el.hidden = true;
      el.textContent = '';
    });
    container.querySelectorAll('.invalid').forEach(el => el.classList.remove('invalid'));
  };
  const showError = (message, details = null) => {
    clearErrors();
    errorBox.textContent = message;
    errorBox.hidden = false;
    if (!details || typeof details !== 'object') return;
    let firstInvalid = null;
    for (const [name, detail] of Object.entries(details)) {
      const holder = container.querySelector(`[data-field="${CSS.escape(name)}"]`);
      if (!holder) continue;
      const errorEl = holder.querySelector('[data-error]');
      if (errorEl) {
        errorEl.textContent = Array.isArray(detail) ? detail.join(', ') : String(detail);
        errorEl.hidden = false;
      }
      const control = holder.querySelector('.input, .select, .textarea');
      control?.classList.add('invalid');
      firstInvalid = firstInvalid || control;
    }
    firstInvalid?.focus();
  };

  if (register) {
    const roleSelect = container.querySelector('[name=role]');
    const toggleStudentFields = () => {
      const student = roleSelect.value === 'student';
      container.querySelector('#student-fields').hidden = !student;
      container.querySelector('#year-field').hidden = !student;
    };
    roleSelect.addEventListener('change', toggleStudentFields);
    toggleStudentFields();
  }

  container.querySelector('#toggle-mode').onclick = () => {
    mode = register ? 'login' : 'register';
    paint(container);
  };

  container.querySelector('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    clearErrors();
    const form = e.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    if (register) {
      payload.orgId = Number(payload.orgId);
      if (payload.password !== payload.confirmPassword) {
        showError('Passwords do not match.', { confirmPassword: 'Passwords do not match.' });
        return;
      }
      delete payload.confirmPassword;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.innerHTML = 'Please wait…';
    try {
      await api.post(register ? '/api/auth/register' : '/api/auth/login', payload);
      window.dispatchEvent(new CustomEvent('auth:login'));
      toast(register ? 'Account created' : 'Signed in',
        register ? 'Welcome to QUEUELESS.' : 'Welcome back!', 'success');
    } catch (err) {
      showError(err.message, err.details);
      button.disabled = false;
      button.innerHTML = `${register ? 'Create account' : 'Sign in'} ${icon('arrow-right', 16)}`;
    }
  });
}

export default { renderLogin };
