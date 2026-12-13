'use strict';

class ApiError extends Error {
  constructor(status, message, code = 'error', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

class ValidationError extends ApiError {
  constructor(details) {
    super(422, 'Please correct the highlighted fields.', 'validation_error', details);
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validate(input = {}, rules = {}) {
  const clean = {};
  const errors = {};

  for (const [field, rule] of Object.entries(rules)) {
    let value = input[field];
    const missing = value === undefined || value === null || value === '';
    const required = rule.required !== false;

    if (missing) {
      if (required) errors[field] = rule.label ? `${rule.label} is required.` : 'This field is required.';
      else if (rule.default !== undefined) clean[field] = rule.default;
      continue;
    }

    switch (rule.type) {
      case 'integer': {
        const n = Number(value);
        if (!Number.isInteger(n)) errors[field] = `${rule.label || 'Value'} must be a whole number.`;
        else {
          if (rule.min !== undefined && n < rule.min) errors[field] = `Minimum value is ${rule.min}.`;
          if (rule.max !== undefined && n > rule.max) errors[field] = `Maximum value is ${rule.max}.`;
          clean[field] = n;
        }
        break;
      }
      case 'number': {
        const n = Number(value);
        if (!Number.isFinite(n)) errors[field] = `${rule.label || 'Value'} must be a number.`;
        else {
          if (rule.min !== undefined && n < rule.min) errors[field] = `Minimum value is ${rule.min}.`;
          if (rule.max !== undefined && n > rule.max) errors[field] = `Maximum value is ${rule.max}.`;
          clean[field] = n;
        }
        break;
      }
      case 'boolean':
        clean[field] = value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
        break;
      case 'email':
        value = String(value).trim();
        if (!EMAIL_RE.test(value)) errors[field] = 'Enter a valid email address.';
        else if (rule.domain && !value.toLowerCase().endsWith('@' + rule.domain.toLowerCase())) {
          errors[field] = `Use your @${rule.domain} email address.`;
        } else clean[field] = value.toLowerCase();
        break;
      case 'enum':
        value = String(value).trim();
        if (!rule.values.includes(value)) errors[field] = `Choose one of: ${rule.values.join(', ')}.`;
        else clean[field] = value;
        break;
      case 'array':
        if (!Array.isArray(value)) errors[field] = `${rule.label || 'Value'} must be a list.`;
        else clean[field] = value;
        break;
      default:
        value = String(value);
        if (rule.trim !== false) value = value.trim();
        if (rule.min !== undefined && value.length < rule.min) errors[field] = `At least ${rule.min} characters are required.`;
        if (rule.max !== undefined && value.length > rule.max) errors[field] = `Maximum ${rule.max} characters allowed.`;
        if (rule.pattern && !rule.pattern.test(value)) errors[field] = rule.message || 'Invalid format.';
        clean[field] = value;
    }
  }

  if (Object.keys(errors).length) throw new ValidationError(errors);
  return clean;
}

function parseId(value, label = 'ID') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, `Invalid ${label}.`, 'bad_request');
  return id;
}

function requireFields(body, fields) {
  const missing = fields.filter(f => body[f] === undefined || body[f] === null || body[f] === '');
  if (missing.length) throw new ValidationError(Object.fromEntries(missing.map(f => [f, 'This field is required.'])));
}

module.exports = { ApiError, ValidationError, validate, parseId, requireFields };
