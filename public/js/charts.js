import { esc } from './ui.js';

let uid = 0;
const nextId = () => `qlchart${++uid}`;

function niceMax(value) {
  if (!value || value <= 0) return 10;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const scaled = value / pow;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return step * pow;
}

function tooltipNode(container) {
  let tip = container.querySelector('.chart-tooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'chart-tooltip';
    container.appendChild(tip);
  }
  return tip;
}

export function areaLineChart(container, options = {}) {
  const { series = [], labels = [], height = 250, suffixes = [] } = options;
  if (!container) return;
  const width = 800;
  const pad = { l: 38, r: 14, t: 16, b: 30 };
  const allValues = series.flatMap(s => s.data || []);
  const max = niceMax(Math.max(1, ...allValues));
  const count = Math.max(1, labels.length);
  const x = i => pad.l + (count === 1 ? (width - pad.l - pad.r) / 2 : i * (width - pad.l - pad.r) / (count - 1));
  const y = v => pad.t + (1 - v / max) * (height - pad.t - pad.b);
  const gradientId = nextId();

  const grids = Array.from({ length: 5 }, (_, i) => {
    const value = Math.round(max * i / 4);
    const gy = y(value);
    return `<line class="chart-grid" x1="${pad.l}" x2="${width - pad.r}" y1="${gy}" y2="${gy}"/>
            <text class="chart-axis" x="${pad.l - 9}" y="${gy + 3}" text-anchor="end">${value}</text>`;
  }).join('');

  const labelNodes = labels.map((label, i) =>
    `<text class="chart-axis" x="${x(i)}" y="${height - 8}" text-anchor="middle">${esc(label)}</text>`).join('');

  const areas = series.map((s, si) => {
    if (si > 0 || !s.data?.length) return '';
    const d = s.data.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' ');
    return `<path class="chart-area" d="${d} L${x(s.data.length - 1)},${height - pad.b} L${x(0)},${height - pad.b} Z" fill="url(#${gradientId})"/>`;
  }).join('');

  const lines = series.map((s, si) => {
    const d = (s.data || []).map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' ');
    return `<path class="chart-line ${si > 0 ? 'secondary' : ''}" d="${d}" style="stroke:${s.color || 'var(--primary)'}"/>`;
  }).join('');

  const dots = series.map((s, si) => (s.data || []).map((v, i) =>
    `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="white" stroke="${s.color || '#4f46e5'}" stroke-width="2" data-dot="${si}-${i}"/>`
  ).join('')).join('');

  const hoverRects = labels.map((_, i) => {
    const step = (width - pad.l - pad.r) / Math.max(1, count - 1);
    const left = Math.max(pad.l, x(i) - step / 2);
    return `<rect x="${left}" y="${pad.t}" width="${step}" height="${height - pad.t - pad.b}" fill="transparent" data-hover="${i}"/>`;
  }).join('');

  container.innerHTML = `<div class="chart-wrap"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
    <defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${series[0]?.color || '#4f46e5'}" stop-opacity=".22"/>
      <stop offset="100%" stop-color="${series[0]?.color || '#4f46e5'}" stop-opacity="0"/>
    </linearGradient></defs>
    ${grids}${labelNodes}${areas}${lines}${dots}
    <line class="chart-hover-line" x1="0" x2="0" y1="${pad.t}" y2="${height - pad.b}" data-hover-line style="display:none"/>
    ${hoverRects}
  </svg></div>
  <div class="chart-legend">${series.map(s => `<span class="item"><span class="swatch" style="background:${s.color || '#4f46e5'}"></span>${esc(s.label)}</span>`).join('')}</div>`;

  const tip = tooltipNode(container);
  const svg = container.querySelector('svg');
  const hline = svg.querySelector('[data-hover-line]');
  svg.querySelectorAll('[data-hover]').forEach(rect => {
    rect.addEventListener('mouseenter', () => {
      const i = Number(rect.dataset.hover);
      const html = `<strong>${esc(labels[i] || '')}</strong>` + series.map(s =>
        `<span>${esc(s.label)}: <b style="color:white">${esc(s.data?.[i] ?? 0)}${esc(s.suffix || '')}</b></span>`).join('<br>');
      tip.innerHTML = html;
      tip.style.left = `${(x(i) / width) * 100}%`;
      tip.style.top = `${(Math.min(...series.map(s => y(s.data?.[i] || 0))) / height) * 100}%`;
      tip.style.display = 'block';
      hline.style.display = 'block';
      hline.setAttribute('x1', x(i));
      hline.setAttribute('x2', x(i));
    });
    rect.addEventListener('mouseleave', () => { tip.style.display = 'none'; hline.style.display = 'none'; });
  });
}

export function barChart(container, options = {}) {
  const { data = [], height = 250, color = '#4f46e5', horizontal = false } = options;
  if (!container) return;

  if (horizontal) {
    const rowH = 30;
    const h = Math.max(120, data.length * rowH + 20);
    const max = niceMax(Math.max(1, ...data.map(d => d.value)));
    container.innerHTML = `<div class="chart-wrap"><svg viewBox="0 0 800 ${h}" preserveAspectRatio="none">
      ${data.map((d, i) => {
        const y = i * rowH + 8;
        const w = (d.value / max) * 590;
        return `<text class="chart-axis" x="0" y="${y + 14}" font-size="11">${esc(d.label)}</text>
          <rect x="120" y="${y}" width="${Math.max(2, w)}" height="18" rx="5" class="chart-bar" data-bar="${i}" fill="${d.color || color}"/>
          <text class="chart-axis" x="${Math.min(790, 130 + w)}" y="${y + 14}">${d.value}</text>`;
      }).join('')}
    </svg></div>`;
    const tip = tooltipNode(container);
    container.querySelectorAll('[data-bar]').forEach(rect => {
      rect.addEventListener('mouseenter', () => {
        const d = data[Number(rect.dataset.bar)];
        tip.innerHTML = `<strong>${esc(d.label)}</strong><span>${esc(d.value)} tokens</span>`;
        tip.style.left = '50%'; tip.style.top = `${(Number(rect.getAttribute('y')) / h) * 100}%`;
        tip.style.display = 'block';
      });
      rect.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
    });
    return;
  }

  const width = 800;
  const pad = { l: 38, r: 14, t: 16, b: 32 };
  const max = niceMax(Math.max(1, ...data.map(d => d.value)));
  const step = (width - pad.l - pad.r) / Math.max(1, data.length);
  const y = v => pad.t + (1 - v / max) * (height - pad.t - pad.b);
  const grids = Array.from({ length: 5 }, (_, i) => {
    const value = Math.round(max * i / 4);
    return `<line class="chart-grid" x1="${pad.l}" x2="${width - pad.r}" y1="${y(value)}" y2="${y(value)}"/>
            <text class="chart-axis" x="${pad.l - 9}" y="${y(value) + 3}" text-anchor="end">${value}</text>`;
  }).join('');
  const bars = data.map((d, i) => {
    const bh = Math.max(2, (height - pad.t - pad.b) - (y(d.value) - pad.t));
    const bx = pad.l + i * step + step * .2;
    return `<rect class="chart-bar" data-bar="${i}" x="${bx}" y="${y(d.value)}" width="${step * .6}" height="${bh}" rx="5" fill="${d.color || color}"/>
            <text class="chart-axis" x="${bx + step * .3}" y="${height - 9}" text-anchor="middle">${esc(d.label)}</text>`;
  }).join('');

  container.innerHTML = `<div class="chart-wrap"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${grids}${bars}</svg></div>`;
  const tip = tooltipNode(container);
  container.querySelectorAll('[data-bar]').forEach(rect => {
    rect.addEventListener('mouseenter', () => {
      const d = data[Number(rect.dataset.bar)];
      tip.innerHTML = `<strong>${esc(d.label)}</strong><span>${esc(d.value)} tokens</span>`;
      tip.style.left = `${(Number(rect.getAttribute('x')) / width) * 100}%`;
      tip.style.top = `${(Number(rect.getAttribute('y')) / height) * 100}%`;
      tip.style.display = 'block';
    });
    rect.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  });
}

export function donutChart(container, options = {}) {
  const { data = [], totalLabel = 'Total' } = options;
  if (!container) return;
  const total = data.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = data.map((d, i) => {
    const value = Number(d.value) || 0;
    const length = total ? (value / total) * circumference : 0;
    const seg = `<circle cx="80" cy="80" r="${radius}" fill="none" stroke="${d.color || '#94a3b8'}"
      stroke-width="18" stroke-dasharray="${length} ${circumference - length}"
      stroke-dashoffset="${-offset}" transform="rotate(-90 80 80)" data-seg="${i}" style="transition:stroke-width .15s"/>`;
    offset += length;
    return seg;
  }).join('');

  container.innerHTML = `<div class="donut-wrap">
    <svg width="160" height="160" viewBox="0 0 160 160" style="flex-shrink:0">
      <circle cx="80" cy="80" r="${radius}" fill="none" stroke="#f1f3f9" stroke-width="18"/>
      ${segments}
      <text x="80" y="76" text-anchor="middle" class="donut-center">${total}</text>
      <text x="80" y="94" text-anchor="middle" class="chart-axis">${esc(totalLabel)}</text>
    </svg>
    <div class="donut-legend">${data.map(d => `<div class="donut-legend-row" data-legend="${esc(d.label)}">
      <span class="swatch" style="background:${d.color || '#94a3b8'}"></span>${esc(d.label)}
      <span class="val">${d.value || 0}</span></div>`).join('')}</div>
  </div>`;
  const tip = tooltipNode(container);
  container.querySelectorAll('[data-seg]').forEach(seg => {
    seg.addEventListener('mouseenter', () => {
      const d = data[Number(seg.dataset.seg)];
      seg.setAttribute('stroke-width', '23');
      tip.innerHTML = `<strong>${esc(d.label)}</strong><span>${d.value || 0} tokens</span>`;
      tip.style.left = '50%'; tip.style.top = '20%'; tip.style.display = 'block';
    });
    seg.addEventListener('mouseleave', () => { seg.setAttribute('stroke-width', '18'); tip.style.display = 'none'; });
  });
}

export default { areaLineChart, barChart, donutChart };
