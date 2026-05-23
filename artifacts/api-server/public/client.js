'use strict';

// --- State ---
let runsData = null;
let decisionsData = null;
let accuracyChart = null;
let autoRefreshTimer = null;

// --- Utilities ---
function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtPct(val) {
  if (val == null || isNaN(val)) return '—';
  return val.toFixed(1) + '%';
}

function fmtTs(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return ts;
  return d.toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', year: '2-digit',
    hour: '2-digit', minute: '2-digit'
  });
}

function fmtDuration(ms) {
  if (!ms || ms < 0) return '';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h > 0) return `${h}ч ${m}м`;
  return `${m}м`;
}

function shortRunId(runId) {
  if (!runId) return '—';
  const parts = runId.split('_');
  if (parts.length >= 3) {
    return parts.slice(0, 2).join('_').slice(0, 16);
  }
  return runId.slice(0, 16);
}

function shortKnowledgeVersion(kv) {
  if (!kv) return '—';
  if (kv.startsWith('manual_')) {
    const m = kv.match(/(\d{2}-\d{2})$/);
    if (m) return m[1];
    const parts = kv.split('_');
    if (parts.length >= 3) {
      const timePart = parts[parts.length - 1];
      return timePart ? timePart.slice(0, 5) : kv.slice(0, 12);
    }
  }
  if (/^v\d+/.test(kv)) return kv;
  if (kv.length <= 12) return kv;
  return kv.slice(0, 12) + '\u2026';
}

function getIcdColor(code) {
  if (!code) return 'bg-slate-100 text-slate-700';
  const c = code.trim().toLowerCase();
  if (c === 'flagged') return 'bg-amber-100 text-amber-800';
  const first = c[0];
  if (first === 'j') return 'bg-emerald-50 text-emerald-800';
  if (first === 'i') return 'bg-blue-50 text-blue-800';
  if (first === 'm') return 'bg-slate-100 text-slate-700';
  if (first === 'r') return 'bg-amber-50 text-amber-800';
  if (first === 'k') return 'bg-purple-50 text-purple-800';
  if (first === 'e') return 'bg-pink-50 text-pink-800';
  return 'bg-slate-100 text-slate-700';
}

function getSeverityColor(sev) {
  const s = (sev || '').toLowerCase();
  if (s === 'high') return 'bg-rose-100 text-rose-800';
  if (s === 'medium') return 'bg-amber-100 text-amber-800';
  return 'bg-slate-100 text-slate-700';
}

function boolPill(val) {
  const v = (val || '').toUpperCase();
  if (v === 'TRUE') return '<span class="px-2 py-0.5 rounded text-xs font-medium bg-emerald-50 text-emerald-700">TRUE</span>';
  if (v === 'FALSE') return '<span class="px-2 py-0.5 rounded text-xs font-medium bg-rose-50 text-rose-700">FALSE</span>';
  return '<span class="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-600">—</span>';
}

function deltaHtml(delta) {
  if (delta == null || isNaN(delta)) return '<span class="text-slate-400">—</span>';
  const sign = delta > 0 ? '+' : '';
  const cls = delta > 0 ? 'text-emerald-600' : delta < 0 ? 'text-rose-600' : 'text-slate-400';
  const arrow = delta > 0 ? '↑' : delta < 0 ? '↓' : '—';
  return `<span class="${cls}">${arrow} ${sign}${delta.toFixed(1)} пп</span>`;
}

// --- Toast ---
function showToast(msg, type = 'success') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  const bgCls = type === 'success' ? 'bg-emerald-600' : 'bg-rose-600';
  el.className = `${bgCls} text-white text-sm px-4 py-3 rounded-lg shadow-lg toast-enter pointer-events-auto`;
  el.style.cssText = 'max-width:360px;word-break:break-word;';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.remove('toast-enter');
    el.classList.add('toast-exit');
    setTimeout(() => el.remove(), 350);
  }, 4000);
}

// --- KPI card builder ---
function kpiCard({ label, value, sub, valueClass = '' }) {
  return `
    <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-md transition-shadow">
      <p class="text-xs uppercase tracking-wide text-slate-500 font-medium mb-2">${escapeHtml(label)}</p>
      <p class="text-4xl font-bold tracking-tight text-slate-900 ${valueClass}">${value}</p>
      ${sub ? `<p class="text-xs text-slate-400 mt-1.5">${sub}</p>` : ''}
    </div>`;
}

// --- Status dot ---
function setStatus(state) {
  const dot = document.getElementById('status-dot');
  if (state === 'ok') { dot.className = 'w-2 h-2 rounded-full bg-emerald-500 inline-block shrink-0'; }
  else if (state === 'error') { dot.className = 'w-2 h-2 rounded-full bg-rose-500 inline-block shrink-0'; }
  else { dot.className = 'w-2 h-2 rounded-full bg-slate-300 inline-block shrink-0'; }
}

function updateRefreshTime() {
  const now = new Date();
  document.getElementById('last-refresh-label').textContent =
    'Обновлено в ' + now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// --- Fetch runs ---
async function fetchRuns() {
  document.getElementById('eval-error').classList.add('hidden');
  try {
    const resp = await fetch('/api/runs');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    runsData = await resp.json();
    renderEvalSection(runsData);
    setStatus('ok');
  } catch (e) {
    setStatus('error');
    document.getElementById('eval-error').classList.remove('hidden');
    document.getElementById('eval-error-msg').textContent = e.message;
  }
}

// --- Fetch decisions ---
async function fetchDecisions() {
  document.getElementById('decisions-error').classList.add('hidden');
  try {
    const resp = await fetch('/api/decisions');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    decisionsData = await resp.json();
    renderProductionSection(decisionsData);
  } catch (e) {
    setStatus('error');
    document.getElementById('decisions-error').classList.remove('hidden');
    document.getElementById('decisions-error-msg').textContent = e.message;
  }
}

// --- Render eval section ---
function renderEvalSection(data) {
  const { runs, group_detected, metric_primary_label, metric_secondary_label } = data;

  // Group badge
  if (group_detected) {
    const badge = document.getElementById('group-badge');
    badge.textContent = group_detected;
    badge.classList.remove('hidden');
  }

  // Column headers
  if (metric_primary_label) document.getElementById('col-primary').textContent = metric_primary_label;
  if (metric_secondary_label) document.getElementById('col-secondary').textContent = metric_secondary_label;

  // Empty state
  if (!runs || runs.length === 0) {
    document.getElementById('eval-empty').classList.remove('hidden');
    document.getElementById('eval-kpi-grid').innerHTML = '';
    document.getElementById('chart-skeleton').classList.add('hidden');
    document.getElementById('chart-empty').classList.remove('hidden');
    document.getElementById('runs-table-body').innerHTML =
      '<tr><td colspan="7" class="px-4 py-8 text-center text-sm text-slate-400">Нет данных</td></tr>';
    return;
  }
  document.getElementById('eval-empty').classList.add('hidden');

  const latest = runs[runs.length - 1];
  const prev = runs.length >= 2 ? runs[runs.length - 2] : null;
  const delta = (prev && latest.accuracy_primary != null && prev.accuracy_primary != null)
    ? latest.accuracy_primary - prev.accuracy_primary
    : null;

  // Time span
  const allTs = runs.map(r => r.timestamp).filter(Boolean).map(t => new Date(t).getTime()).filter(t => !isNaN(t));
  const spanMs = allTs.length >= 2 ? Math.max(...allTs) - Math.min(...allTs) : null;
  const spanStr = spanMs != null ? fmtDuration(spanMs) : '';

  // Avg secondary
  const secVals = runs.map(r => r.accuracy_secondary).filter(v => v != null);
  const avgSec = secVals.length > 0 ? secVals.reduce((a, b) => a + b, 0) / secVals.length : null;

  const kpis = [
    {
      label: metric_primary_label || 'Latest accuracy',
      value: latest.accuracy_primary != null ? `${latest.accuracy_primary.toFixed(1)}%` : '—',
      sub: `Последний прогон: ${shortRunId(latest.run_id)}`,
    },
    {
      label: 'Delta vs previous',
      value: delta != null ? `${delta > 0 ? '+' : ''}${delta.toFixed(1)} пп` : '—',
      sub: 'к предыдущему прогону',
      valueClass: delta == null ? '' : delta > 0 ? 'text-emerald-600' : delta < 0 ? 'text-rose-600' : 'text-slate-400',
    },
    {
      label: 'Total runs',
      value: String(runs.length),
      sub: spanStr ? `за ${spanStr}` : 'всего прогонов',
    },
    {
      label: metric_secondary_label || 'Avg secondary',
      value: avgSec != null ? `${avgSec.toFixed(1)}%` : '—',
      sub: 'среднее по всем прогонам',
    },
  ];

  document.getElementById('eval-kpi-grid').innerHTML = kpis.map(kpiCard).join('');

  // Chart
  renderChart(runs, metric_primary_label || 'Primary', metric_secondary_label || 'Secondary');

  // Table (last 5)
  const tableRuns = runs.slice(-5).reverse();
  const tbody = document.getElementById('runs-table-body');
  if (tableRuns.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="px-4 py-8 text-center text-sm text-slate-400">Нет данных</td></tr>';
    return;
  }

  document.getElementById('runs-count-label').textContent = `${runs.length} прогонов`;

  tbody.innerHTML = tableRuns.map((run, idx) => {
    const prevRun = tableRuns[idx + 1] || null;
    const d = (prevRun && run.accuracy_primary != null && prevRun.accuracy_primary != null)
      ? run.accuracy_primary - prevRun.accuracy_primary
      : null;
    const kvShort = shortKnowledgeVersion(run.knowledge_version);
    const kvFull = escapeHtml(run.knowledge_version);
    return `<tr class="hover:bg-slate-50 transition-colors">
      <td class="px-4 py-3 text-slate-700 whitespace-nowrap">${escapeHtml(fmtTs(run.timestamp))}</td>
      <td class="px-4 py-3 text-slate-500 font-mono text-xs whitespace-nowrap">${escapeHtml(shortRunId(run.run_id))}</td>
      <td class="px-4 py-3 text-right text-slate-700">${run.total_cases}</td>
      <td class="px-4 py-3 text-right font-medium ${run.accuracy_primary != null && run.accuracy_primary >= 80 ? 'text-emerald-700' : 'text-slate-700'}">${fmtPct(run.accuracy_primary)}</td>
      <td class="px-4 py-3 text-right text-slate-600">${fmtPct(run.accuracy_secondary)}</td>
      <td class="px-4 py-3 text-right">${deltaHtml(d)}</td>
      <td class="px-4 py-3">
        <span class="font-mono text-xs text-slate-600" title="${kvFull}">${escapeHtml(kvShort)}</span>
      </td>
    </tr>`;
  }).join('');
}

// --- Render chart ---
function renderChart(runs, primaryLabel, secondaryLabel) {
  document.getElementById('chart-skeleton').classList.add('hidden');

  if (!runs || runs.length === 0) {
    document.getElementById('chart-empty').classList.remove('hidden');
    document.getElementById('chart-container').classList.add('hidden');
    return;
  }

  document.getElementById('chart-empty').classList.add('hidden');
  document.getElementById('chart-container').classList.remove('hidden');

  const labels = runs.map(r => shortRunId(r.run_id) || fmtTs(r.timestamp));
  const primaryData = runs.map(r => r.accuracy_primary);
  const secondaryData = runs.map(r => r.accuracy_secondary);

  if (accuracyChart) {
    accuracyChart.destroy();
    accuracyChart = null;
  }

  const ctx = document.getElementById('accuracy-chart').getContext('2d');
  accuracyChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: primaryLabel,
          data: primaryData,
          borderColor: 'rgb(16, 185, 129)',
          backgroundColor: 'rgba(16, 185, 129, 0.08)',
          tension: 0.3,
          pointRadius: 4,
          pointHoverRadius: 6,
          fill: true,
        },
        {
          label: secondaryLabel,
          data: secondaryData,
          borderColor: 'rgb(59, 130, 246)',
          backgroundColor: 'rgba(59, 130, 246, 0.06)',
          tension: 0.3,
          pointRadius: 4,
          pointHoverRadius: 6,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', labels: { padding: 10, font: { family: 'Inter', size: 12 } } },
        tooltip: {
          callbacks: {
            afterBody(items) {
              const idx = items[0]?.dataIndex;
              if (idx == null || !runsData?.runs) return '';
              const run = runsData.runs[idx];
              if (!run) return '';
              const lines = [`Кейсов: ${run.total_cases}`];
              if (run.knowledge_version) lines.push(`KV: ${run.knowledge_version}`);
              return lines;
            },
          },
        },
      },
      scales: {
        y: {
          min: 0,
          max: 100,
          title: { display: true, text: '%', font: { family: 'Inter', size: 11 }, color: '#94a3b8' },
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: { font: { family: 'Inter', size: 11 }, color: '#94a3b8' },
        },
        x: {
          title: { display: true, text: 'Прогон', font: { family: 'Inter', size: 11 }, color: '#94a3b8' },
          grid: { display: false },
          ticks: { font: { family: 'Inter', size: 11 }, color: '#94a3b8', maxRotation: 30 },
        },
      },
    },
  });
}

// --- Render production section ---
function renderProductionSection(data) {
  const { group_detected, recent_decisions, aggregates } = data;
  const agg = aggregates || {};

  // Group badge (use from decisions if not set yet)
  if (group_detected) {
    const badge = document.getElementById('group-badge');
    badge.textContent = group_detected;
    badge.classList.remove('hidden');
  }

  // KPI cards
  const isG1 = group_detected === 'G1';
  const isG2 = group_detected === 'G2';

  // Card 1: Total decisions
  const card1 = kpiCard({
    label: 'Total decisions',
    value: String(agg.total_decisions ?? '—'),
    sub: 'всего в production',
  });

  // Card 2: Avg confidence / quality
  let card2;
  if (isG1) {
    const confVal = agg.avg_confidence != null ? agg.avg_confidence.toFixed(2) : '—';
    const range = (agg.conf_min != null && agg.conf_max != null)
      ? `диапазон ${agg.conf_min.toFixed(2)}–${agg.conf_max.toFixed(2)}` : '';
    card2 = kpiCard({ label: 'Avg confidence', value: confVal, sub: range });
  } else if (isG2) {
    const qualVal = agg.avg_quality_score != null ? agg.avg_quality_score.toFixed(1) : '—';
    const range = (agg.conf_min != null && agg.conf_max != null)
      ? `диапазон ${agg.conf_min.toFixed(1)}–${agg.conf_max.toFixed(1)}` : '';
    card2 = kpiCard({ label: 'Avg quality score', value: qualVal, sub: range });
  } else {
    card2 = kpiCard({ label: 'Avg confidence', value: '—', sub: '' });
  }

  // Card 3: Most common label
  let card3;
  if (isG1 && agg.most_common_label) {
    const color = getIcdColor(agg.most_common_label);
    const pill = `<span class="px-3 py-1 rounded text-2xl font-bold ${color}">${escapeHtml(agg.most_common_label)}</span>`;
    const sub = agg.most_common_label_count != null
      ? `${agg.most_common_label_count} из ${agg.total_decisions ?? '?'} кейсов` : '';
    card3 = `<div class="rounded-xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-md transition-shadow">
      <p class="text-xs uppercase tracking-wide text-slate-500 font-medium mb-2">Most common ICD</p>
      <div class="mt-1">${pill}</div>
      ${sub ? `<p class="text-xs text-slate-400 mt-2">${escapeHtml(sub)}</p>` : ''}
    </div>`;
  } else if (isG2 && agg.most_common_label) {
    const color = getSeverityColor(agg.most_common_label);
    const pill = `<span class="px-3 py-1 rounded text-2xl font-bold ${color}">${escapeHtml(agg.most_common_label)}</span>`;
    const sub = agg.most_common_label_count != null
      ? `${agg.most_common_label_count} из ${agg.total_decisions ?? '?'} кейсов` : '';
    card3 = `<div class="rounded-xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-md transition-shadow">
      <p class="text-xs uppercase tracking-wide text-slate-500 font-medium mb-2">Top severity</p>
      <div class="mt-1">${pill}</div>
      ${sub ? `<p class="text-xs text-slate-400 mt-2">${escapeHtml(sub)}</p>` : ''}
    </div>`;
  } else {
    card3 = kpiCard({ label: 'Most common label', value: '—', sub: '' });
  }

  // Card 4: Escalations
  const escCount = agg.escalations_count ?? 0;
  const escValueClass = escCount > 0 ? 'text-rose-600' : '';
  const escSub = escCount > 0 ? 'требуют разбора' : 'нет открытых';
  const card4 = kpiCard({
    label: 'Escalations',
    value: String(escCount),
    sub: escSub,
    valueClass: escValueClass,
  });

  document.getElementById('decisions-kpi-grid').innerHTML = card1 + card2 + card3 + card4;

  // Empty state
  if (!recent_decisions || recent_decisions.length === 0) {
    document.getElementById('decisions-empty').classList.remove('hidden');
    document.getElementById('decisions-table-body').innerHTML =
      '<tr><td colspan="8" class="px-4 py-8 text-center text-sm text-slate-400">Нет данных</td></tr>';
    document.getElementById('decisions-thead').innerHTML =
      '<tr class="bg-slate-50"><th class="px-4 py-3 text-left text-xs text-slate-400">—</th></tr>';
    return;
  }
  document.getElementById('decisions-empty').classList.add('hidden');

  // Build table
  renderDecisionsTable(recent_decisions, group_detected);
}

let currentDecisions = [];
let currentGroup = null;

function renderDecisionsTable(rows, group) {
  currentDecisions = rows;
  currentGroup = group;

  const isG1 = group === 'G1';

  // Header
  const thead = document.getElementById('decisions-thead');
  if (isG1) {
    thead.innerHTML = `<tr class="bg-slate-50">
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium w-32">Время</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Case ID</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Пациент</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Top1 ICD</th>
      <th class="px-4 py-3 text-right text-xs uppercase tracking-wide text-slate-500 font-medium">Confidence</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Выдержка</th>
    </tr>`;
  } else {
    thead.innerHTML = `<tr class="bg-slate-50">
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium w-32">Время</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Case ID</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Пациент</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Visit type</th>
      <th class="px-4 py-3 text-right text-xs uppercase tracking-wide text-slate-500 font-medium">Recs</th>
      <th class="px-4 py-3 text-right text-xs uppercase tracking-wide text-slate-500 font-medium">Quality</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Severity</th>
      <th class="px-4 py-3 text-left text-xs uppercase tracking-wide text-slate-500 font-medium">Выдержка</th>
    </tr>`;
  }

  const tbody = document.getElementById('decisions-table-body');
  const filter = (document.getElementById('case-filter').value || '').toLowerCase();
  const filtered = filter
    ? rows.filter(r => (r.case_id || '').toLowerCase().includes(filter))
    : rows;

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="px-4 py-8 text-center text-sm text-slate-400">Нет совпадений</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(row => {
    const flagged = row.is_flagged;
    const flagReason = escapeHtml(row.escalation_reason || '');
    const rowBg = flagged ? 'bg-amber-50' : '';
    const flagIcon = flagged
      ? `<span title="${flagReason}" class="text-amber-500 mr-1 cursor-help">⚠</span>`
      : '';
    const borderLeft = flagged ? 'border-l-2 border-amber-400' : '';

    const excerpt = (row.input_excerpt || '').slice(0, 60) + (row.input_excerpt && row.input_excerpt.length > 60 ? '…' : '');

    if (isG1) {
      const icdCode = row.agent_top1_icd || '';
      const icdColor = getIcdColor(icdCode);
      const icdPill = icdCode
        ? `<span class="px-2 py-0.5 rounded text-xs font-medium ${icdColor}">${escapeHtml(icdCode)}</span>`
        : '<span class="text-slate-400">—</span>';
      const conf = row.agent_confidence ? parseFloat(row.agent_confidence).toFixed(2) : '—';
      const confCls = parseFloat(row.agent_confidence) >= 0.8 ? 'text-emerald-700 font-medium' : 'text-slate-700';
      const patient = [row.patient_age ? `${row.patient_age}л` : null, row.patient_sex]
        .filter(Boolean).join(' / ') || '—';
      return `<tr class="decision-row ${rowBg} hover:bg-amber-50 ${!flagged ? 'hover:bg-slate-50' : ''} ${borderLeft}">
        <td class="px-4 py-3 text-slate-500 text-xs whitespace-nowrap">${escapeHtml(fmtTs(row.timestamp))}</td>
        <td class="px-4 py-3 text-slate-700 text-xs font-mono whitespace-nowrap">${flagIcon}${escapeHtml(row.case_id || '—')}</td>
        <td class="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">${escapeHtml(patient)}</td>
        <td class="px-4 py-3">${icdPill}</td>
        <td class="px-4 py-3 text-right text-xs ${confCls}">${conf}</td>
        <td class="px-4 py-3 text-slate-500 text-xs max-w-xs truncate" title="${escapeHtml(row.input_excerpt || '')}">${escapeHtml(excerpt)}</td>
      </tr>`;
    } else {
      const sev = row.agent_top_severity || '';
      const sevColor = getSeverityColor(sev);
      const sevBadge = sev
        ? `<span class="px-2 py-0.5 rounded text-xs font-medium ${sevColor}">${escapeHtml(sev)}</span>`
        : '<span class="text-slate-400">—</span>';
      const quality = row.agent_quality_score || '—';
      const qualCls = parseFloat(row.agent_quality_score) >= 8 ? 'text-emerald-700 font-medium' : 'text-slate-700';
      const patient = [row.patient_age ? `${row.patient_age}л` : null, row.patient_sex]
        .filter(Boolean).join(' / ') || '—';
      return `<tr class="decision-row ${rowBg} ${!flagged ? 'hover:bg-slate-50' : 'hover:bg-amber-100'} ${borderLeft}">
        <td class="px-4 py-3 text-slate-500 text-xs whitespace-nowrap">${escapeHtml(fmtTs(row.timestamp))}</td>
        <td class="px-4 py-3 text-slate-700 text-xs font-mono whitespace-nowrap">${flagIcon}${escapeHtml(row.case_id || '—')}</td>
        <td class="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">${escapeHtml(patient)}</td>
        <td class="px-4 py-3 text-slate-600 text-xs">${escapeHtml(row.visit_type || '—')}</td>
        <td class="px-4 py-3 text-right text-slate-700 text-xs">${escapeHtml(row.agent_recommendations_count || '—')}</td>
        <td class="px-4 py-3 text-right text-xs ${qualCls}">${escapeHtml(quality)}</td>
        <td class="px-4 py-3">${sevBadge}</td>
        <td class="px-4 py-3 text-slate-500 text-xs max-w-xs truncate" title="${escapeHtml(row.input_excerpt || '')}">${escapeHtml(excerpt)}</td>
      </tr>`;
    }
  }).join('');
}

// --- Filter ---
function filterDecisions(value) {
  if (!currentDecisions.length) return;
  renderDecisionsTable(currentDecisions, currentGroup);
}

// --- Manual refresh ---
async function manualRefresh() {
  const icon = document.getElementById('refresh-icon');
  icon.classList.add('spinning');
  await Promise.allSettled([fetchRuns(), fetchDecisions()]);
  updateRefreshTime();
  setTimeout(() => icon.classList.remove('spinning'), 800);
}

// --- Trigger eval ---
async function triggerEval() {
  const confirmed = confirm('Запустить новый eval прогон? Займёт ~1–2 минуты.');
  if (!confirmed) return;
  try {
    const resp = await fetch('/api/trigger-eval', { method: 'POST' });
    const data = await resp.json();
    if (data.status === 'triggered') {
      showToast('Eval запущен, новые данные через минуту', 'success');
      setTimeout(() => { fetchRuns(); fetchDecisions(); updateRefreshTime(); }, 60000);
    } else {
      showToast(`Ошибка: ${data.message || 'неизвестно'}`, 'error');
    }
  } catch (e) {
    showToast(`Ошибка запуска eval: ${e.message}`, 'error');
  }
}

// --- Auto-refresh ---
function scheduleAutoRefresh() {
  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  autoRefreshTimer = setInterval(() => {
    if (document.visibilityState !== 'hidden') {
      Promise.allSettled([fetchRuns(), fetchDecisions()]).then(updateRefreshTime);
    }
  }, 30000);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    Promise.allSettled([fetchRuns(), fetchDecisions()]).then(updateRefreshTime);
  }
});

// --- Init ---
Promise.allSettled([fetchRuns(), fetchDecisions()]).then(updateRefreshTime);
scheduleAutoRefresh();
