import { icon, initials } from './icons.js';

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function fmtDate(value, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!value) return '—';
  const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('T') ? '' : 'Z'));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });
}

export function fmtTime(value) {
  if (!value) return '—';
  const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('T') ? '' : 'Z'));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}

export function fmtDateTime(value) {
  if (!value) return '—';
  return `${fmtDate(value)} · ${fmtTime(value)}`;
}

export function relativeTime(value) {
  if (!value) return '—';
  const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('T') ? '' : 'Z'));
  const diff = Math.round((Date.now() - date.getTime()) / 1000);
  if (Number.isNaN(diff)) return String(value);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return fmtDate(value);
}

export function minutesLabel(minutes) {
  if (!minutes && minutes !== 0) return '—';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h${m ? ` ${m}m` : ''}`;
}

export function avatar(user, size = '') {
  const name = user?.fullName || user?.name || '?';
  const color = user?.avatarColor || '#6366f1';
  return `<span class="avatar ${size}" style="background:${esc(color)}" title="${esc(name)}">${esc(initials(name))}</span>`;
}

const STATUS_LABELS = {
  waiting: 'Waiting', called: 'Called', serving: 'Serving', completed: 'Completed',
  skipped: 'Skipped', cancelled: 'Cancelled', active: 'Active', inactive: 'Inactive',
  online: 'Online', walkin: 'Walk-in', admin: 'Staff issued'
};

export function badge(status, extraClass = '') {
  const key = String(status || '').toLowerCase();
  const label = STATUS_LABELS[key] || status || '—';
  return `<span class="badge badge-${esc(key)} ${extraClass}"><span class="dot"></span>${esc(label)}</span>`;
}

export function toast(title, message = '', type = 'success') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const icons = { success: 'checkcircle', error: 'alert', info: 'info', warning: 'alert' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="ti">${icon(icons[type] || 'info', 16)}</span>
    <div><strong>${esc(title)}</strong>${message ? `<p>${esc(message)}</p>` : ''}</div>
    <button class="toast-close" type="button">${icon('x', 14)}</button>`;
  stack.appendChild(el);
  const remove = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  };
  el.querySelector('.toast-close').onclick = remove;
  setTimeout(remove, 4600);
}

export function openModal({ title, subtitle = '', body = '', footer = '', size = '' } = {}) {
  const root = document.getElementById('modal-root');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true">
    <div class="modal-head"><div><h3>${esc(title)}</h3>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>
      <button class="icon-btn" type="button" data-close>${icon('x', 17)}</button></div>
    <div class="modal-body">${body}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
  </div>`;
  root.appendChild(backdrop);
  const modal = backdrop.querySelector('.modal');
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
  backdrop.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
  document.addEventListener('keydown', onKey);
  return { el: modal, backdrop, close };
}

export function confirmDialog({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', danger = false } = {}) {
  return new Promise(resolve => {
    const modal = openModal({
      title,
      body: `<p class="muted" style="margin:0;font-size:13px">${esc(message)}</p>`,
      footer: `<button class="btn" type="button" data-cancel>Cancel</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-confirm>${esc(confirmLabel)}</button>`,
      size: 'narrow'
    });
    modal.el.querySelector('[data-cancel]').onclick = () => { modal.close(); resolve(false); };
    modal.el.querySelector('[data-confirm]').onclick = () => { modal.close(); resolve(true); };
  });
}

function fieldHtml(field, values) {
  const value = values[field.name] ?? field.value ?? '';
  const required = field.required ? '<span class="req">*</span>' : '';
  const full = field.full ? ' full' : '';
  let control = '';

  if (field.type === 'textarea') {
    control = `<textarea class="textarea" name="${esc(field.name)}" rows="${field.rows || 3}" placeholder="${esc(field.placeholder || '')}" ${field.required ? 'required' : ''}>${esc(value)}</textarea>`;
  } else if (field.type === 'select') {
    const options = (field.options || []).map(o => typeof o === 'object' ? o : { value: o, label: o });
    control = `<select class="select" name="${esc(field.name)}" ${field.required ? 'required' : ''}>
      ${field.placeholder ? `<option value="">${esc(field.placeholder)}</option>` : ''}
      ${options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
    </select>`;
  } else if (field.type === 'checkbox') {
    return `<label class="checkline${full}" style="grid-column:${field.full ? '1 / -1' : 'auto'}">
      <input type="checkbox" name="${esc(field.name)}" ${value ? 'checked' : ''}> <span>${esc(field.label)}${required}</span>
    </label>`;
  } else if (field.type === 'static') {
    return `<div class="field${full}">${field.html || ''}</div>`;
  } else {
    const type = ['text', 'email', 'password', 'number', 'date', 'color', 'time'].includes(field.type) ? field.type : 'text';
    const extra = type === 'number' ? `min="${field.min ?? ''}" max="${field.max ?? ''}"` : '';
    control = `<input class="input" type="${type}" name="${esc(field.name)}" value="${esc(value)}"
      placeholder="${esc(field.placeholder || '')}" ${field.required ? 'required' : ''} ${extra} ${type === 'color' ? 'style="padding:3px;height:39px"' : ''}>`;
  }

  return `<div class="field${full}" data-field="${esc(field.name)}">
    ${field.type === 'checkbox' ? '' : `<label>${esc(field.label || '')}${required}</label>`}
    ${control}
    ${field.hint ? `<span class="hint">${esc(field.hint)}</span>` : ''}
    <span class="field-error" data-error hidden></span>
  </div>`;
}

export function formModal({ title, subtitle = '', fields = [], values = {}, submitLabel = 'Save', size = '', onSubmit, onOpen, extraFooter = '' }) {
  const body = `<form class="stack" novalidate>
    <div class="form-error-banner" data-form-error hidden></div>
    <div class="form-grid">${fields.map(f => fieldHtml(f, values)).join('')}</div>
  </form>`;
  const modal = openModal({
    title, subtitle, body, size,
    footer: `${extraFooter}<button class="btn" type="button" data-cancel>Cancel</button>
             <button class="btn btn-primary" type="submit" data-submit>${esc(submitLabel)}</button>`
  });
  const form = modal.el.querySelector('form');
  modal.el.querySelector('[data-cancel]').onclick = modal.close;
  modal.el.querySelector('[data-submit]').onclick = () => form.requestSubmit();

  const clearErrors = () => {
    modal.el.querySelectorAll('[data-error]').forEach(el => { el.hidden = true; el.textContent = ''; });
    modal.el.querySelectorAll('.invalid').forEach(el => el.classList.remove('invalid'));
    modal.el.querySelector('[data-form-error]').hidden = true;
  };

  const showError = err => {
    const details = err?.details;
    if (details && typeof details === 'object') {
      let first = null;
      for (const [name, message] of Object.entries(details)) {
        const holder = modal.el.querySelector(`[data-field="${CSS.escape(name)}"]`);
        if (holder) {
          const errorEl = holder.querySelector('[data-error]');
          errorEl.textContent = Array.isArray(message) ? message.join(', ') : message;
          errorEl.hidden = false;
          holder.querySelector('.input,.select,.textarea')?.classList.add('invalid');
          first = first || holder;
        }
      }
      if (first) first.querySelector('.input,.select,.textarea')?.focus();
      else {
        const banner = modal.el.querySelector('[data-form-error]');
        banner.textContent = err.message;
        banner.hidden = false;
      }
    } else {
      const banner = modal.el.querySelector('[data-form-error]');
      banner.textContent = err?.message || 'Something went wrong.';
      banner.hidden = false;
    }
  };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearErrors();
    const payload = {};
    for (const field of fields) {
      if (field.type === 'static') continue;
      const input = form.elements[field.name];
      if (!input) continue;
      if (field.type === 'checkbox') payload[field.name] = input.checked;
      else if (field.type === 'number') payload[field.name] = input.value === '' ? '' : Number(input.value);
      else payload[field.name] = typeof input.value === 'string' ? input.value.trim() : input.value;
    }
    const button = modal.el.querySelector('[data-submit]');
    button.disabled = true;
    button.textContent = 'Working…';
    try {
      const result = await onSubmit(payload, modal);
      modal.close();
      return result;
    } catch (err) {
      showError(err);
    } finally {
      button.disabled = false;
      button.textContent = submitLabel;
    }
  });

  onOpen?.(modal.el, modal);
  return modal;
}

export function emptyState({ iconName = 'inbox', title = 'Nothing here yet', message = '', actionLabel = '', onAction = null } = {}) {
  return `<div class="empty-state">
    <div class="es-icon">${icon(iconName, 24)}</div>
    <h4>${esc(title)}</h4>
    ${message ? `<p>${esc(message)}</p>` : ''}
    ${actionLabel ? `<button class="btn btn-primary btn-sm" data-empty-action>${esc(actionLabel)}</button>` : ''}
  </div>`;
}

export function bindEmptyAction(root, handler) {
  root.querySelector('[data-empty-action]')?.addEventListener('click', handler);
}

export function pagination({ page = 1, pageSize = 20, total = 0 }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const buttons = [];
  const add = (p, label = p, active = false, disabled = false) =>
    buttons.push(`<button type="button" data-page="${p}" class="${active ? 'active' : ''}" ${disabled ? 'disabled' : ''}>${label}</button>`);
  add(page - 1, icon('chevron-left', 13), false, page <= 1);
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  for (let p = start; p <= Math.min(pages, start + 4); p++) add(p, p, p === page);
  add(page + 1, icon('chevron-right', 13), false, page >= pages);
  return `<div>
    <span>Showing <strong>${from}–${to}</strong> of <strong>${total}</strong></span>
  </div><div class="pagination">${buttons.join('')}</div>`;
}

export function bindPagination(root, onPage) {
  root.querySelectorAll('[data-page]').forEach(btn => {
    btn.onclick = () => onPage(Number(btn.dataset.page));
  });
}

export function downloadCSV(filename, rows) {
  if (!rows.length) { toast('Nothing to export', 'No rows are available for export.', 'info'); return; }
  const headers = Object.keys(rows[0]);
  const csv = [headers.join(','), ...rows.map(row => headers.map(h => {
    const value = String(row[h] ?? '');
    return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  }).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function queryString(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, v);
  });
  return qs.toString();
}

export function debounce(fn, delay = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function colorStyle(color) {
  return `background:${esc(color || '#4f46e5')}1a;color:${esc(color || '#4f46e5')}`;
}

export function activityIcon(action) {
  const map = {
    create: 'plus', update: 'edit', delete: 'trash', toggle: 'refresh', call: 'bell',
    complete: 'check', skip: 'skip', cancel: 'x', recall: 'recall', assign: 'users',
    reset_password: 'lock', system: 'zap'
  };
  return map[action] || 'activity';
}
