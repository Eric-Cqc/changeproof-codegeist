/**
 * ChangeProof Interactive Frontend Controller
 *
 * Runs against the local workbench server (`GET/POST /api/*`). It is not wired
 * to Forge Custom UI's @forge/bridge invoke interface.
 */

let activeChangeKey = 'CHG-402';
let currentState = null;
let currentDossier = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function loadChangeQueue() {
  const { changes } = await apiJson('/api/changes');
  const listEl = document.getElementById('change-list');
  listEl.innerHTML = '';

  for (const ch of changes) {
    const btn = document.createElement('button');
    btn.className = `change-item ${ch.key === activeChangeKey ? 'active' : ''}`;
    btn.innerHTML = `
      <div class="change-item-top">
        <span class="mono-pill">${esc(ch.key)}</span>
        <span class="status-lozenge status-${esc(ch.verdict)}">${esc(ch.verdict.replace(/_/g, ' '))}</span>
      </div>
      <div class="change-item-title">${esc(ch.summary)}</div>
      <div class="muted">${esc(ch.serviceTier)} · ${esc(ch.targetServices.join(', '))} · ${ch.readinessScore}/100</div>
    `;
    btn.addEventListener('click', () => selectChange(ch.key));
    listEl.appendChild(btn);
  }
}

async function selectChange(changeKey) {
  activeChangeKey = changeKey;
  currentState = await apiJson(`/api/changes/${encodeURIComponent(changeKey)}`);
  const dossierRes = await apiJson(`/api/changes/${encodeURIComponent(changeKey)}/dossier?format=json`);
  currentDossier = dossierRes.dossier;

  await loadChangeQueue();
  renderAll();
}

function renderAll() {
  const ev = currentState.evaluation;
  const banner = document.getElementById('verdict-banner');
  banner.className = `verdict-card verdict-${ev.verdict}`;

  document.getElementById('cr-key').textContent = ev.changeKey;
  document.getElementById('cr-tier').textContent = ev.serviceTier;
  document.getElementById('cr-services').textContent = ev.targetServices.join(', ');
  document.getElementById('cr-summary').textContent = ev.summary;
  document.getElementById('cr-verdict-reason').textContent = ev.verdictReason;

  const pill = document.getElementById('verdict-pill');
  pill.className = `verdict-pill status-${ev.verdict}`;
  pill.textContent = ev.verdict.replace(/_/g, ' ');
  document.getElementById('readiness-score').textContent = `${ev.readinessScore}/100`;

  const blastCheck = ev.checks.find((c) => c.id === 'BLAST_RADIUS_INCIDENT_COLLISION');
  const filteredNoise = blastCheck?.metadata?.filteredNoisyCalendarOverlaps?.length || 0;

  document.getElementById('kpi-passed').textContent = ev.counts.passed;
  document.getElementById('kpi-failed').textContent = ev.counts.failed;
  document.getElementById('kpi-nonwaivable').textContent = ev.counts.nonWaivableFailed;
  document.getElementById('kpi-waived').textContent = ev.counts.waived;
  document.getElementById('kpi-noise').textContent = filteredNoise;

  renderChecks(ev);
  renderRemediation(ev);
  renderGraph(ev);
  renderDossier(currentDossier);
}

function renderChecks(ev) {
  const container = document.getElementById('checks-container');
  container.innerHTML = '';

  for (const check of ev.checks) {
    const card = document.createElement('article');
    card.className = 'check-card';

    const controlTags = (check.controls || [])
      .map((c) => `<span class="control-tag">${esc(c)}</span>`)
      .join('');

    let waiverActionHtml = '';
    if (check.status === 'FAIL' && check.waivable) {
      waiverActionHtml = `<button class="btn btn-secondary btn-waive" data-waive-check="${esc(check.id)}" data-waive-title="${esc(check.title)}">Record Time-Bound Waiver</button>`;
    } else if (check.status === 'FAIL' && !check.waivable) {
      waiverActionHtml = `<span class="badge badge-fail">NON-WAIVABLE SECURITY / SOD GATE</span>`;
    }

    let bodyHtml = '';
    if (check.appliedWaiver) {
      const w = check.appliedWaiver;
      bodyHtml += `
        <div class="waiver-banner">
          <strong>Audited Waiver (${esc(w.id)}):</strong> Approved by ${esc(w.approver)} (${esc(w.approverRole)}),
          expires <code>${esc(w.expiresAt)}</code> — "${esc(w.justification)}"
        </div>
      `;
    }

    if (check.issues.length === 0) {
      bodyHtml += `<p class="muted" style="margin:4px 0 0">All deterministic invariants verified cleanly.</p>`;
    } else {
      for (const issue of check.issues) {
        const anchorHtml = issue.anchor
          ? `<div class="anchor-quote"><strong>${esc(issue.anchor.artifactId)}</strong> (${esc(issue.anchor.artifactType)} ${esc(issue.anchor.version)} · ${esc(issue.anchor.section)}): "${esc(issue.anchor.quote)}"</div>`
          : '';
        bodyHtml += `
          <div class="issue-item">
            <div>
              <span class="status-lozenge status-${issue.severity === 'BLOCKER' ? 'FAIL' : 'WARN'}">${esc(issue.severity)}</span>
              <strong>${esc(issue.code)}</strong> — ${esc(issue.summary)}
            </div>
            ${anchorHtml}
            <div class="muted" style="margin-top:6px"><strong>Remediation (${esc(issue.owner)}):</strong> ${esc(issue.remediation)}</div>
          </div>
        `;
      }
    }

    card.innerHTML = `
      <div class="check-header">
        <div class="check-title-wrap">
          <span class="status-lozenge status-${esc(check.status)}">${esc(check.status)}</span>
          <span class="check-title">${esc(check.title)}</span>
          ${controlTags}
        </div>
        <div>${waiverActionHtml}</div>
      </div>
      ${bodyHtml}
    `;
    container.appendChild(card);
  }

  container.querySelectorAll('[data-waive-check]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('waiver-check-id').value = btn.dataset.waiveCheck;
      document.getElementById('waiver-check-label').textContent = `Check: ${btn.dataset.waiveTitle} (${btn.dataset.waiveCheck})`;
      document.getElementById('waiver-modal').showModal();
    });
  });
}

function renderRemediation(ev) {
  const container = document.getElementById('remediation-container');
  const entries = Object.entries(ev.remediationByOwner || {});
  if (entries.length === 0) {
    container.innerHTML = `<div class="rem-col"><h4>All Clear</h4><p class="muted">No active blockers remaining on this local snapshot. Ready to export checksummed Audit Dossier.</p></div>`;
    return;
  }
  container.innerHTML = entries
    .map(
      ([owner, items]) => `
      <div class="rem-col">
        <h4>${esc(owner)} (${items.length})</h4>
        <ul>
          ${items.map((i) => `<li><strong>${esc(i.code)}:</strong> ${esc(i.remediation)}</li>`).join('')}
        </ul>
      </div>
    `
    )
    .join('');
}

function renderGraph(ev) {
  const { nodes, edges } = ev.lineageGraph;
  const blastMeta = ev.checks.find((c) => c.id === 'BLAST_RADIUS_INCIDENT_COLLISION')?.metadata || {};
  document.getElementById('graph-meta').textContent =
    `${nodes.length} nodes · ${edges.length} edges · Filtered noise: ${(blastMeta.filteredNoisyCalendarOverlaps || []).join(', ') || 'none'}`;

  const columns = {
    CONFLUENCE_ADR: 0,
    CONFLUENCE_RUNBOOK: 0,
    JSM_CHANGE: 1,
    JIRA_ISSUE: 2,
    BITBUCKET_PR: 2,
    SERVICE: 3,
    JSM_INCIDENT: 4
  };
  const colors = {
    CONFLUENCE_ADR: '#0052cc',
    CONFLUENCE_RUNBOOK: '#00875a',
    JSM_CHANGE: '#403294',
    JIRA_ISSUE: '#2684ff',
    BITBUCKET_PR: '#0065ff',
    SERVICE: '#344563',
    JSM_INCIDENT: '#bf2600'
  };

  const colBuckets = [[], [], [], [], []];
  for (const n of nodes) {
    const col = columns[n.type] ?? 2;
    colBuckets[col].push(n);
  }

  const pos = new Map();
  const colW = 220;
  const rowH = 88;
  let maxRows = 1;
  colBuckets.forEach((bucket, cIdx) => {
    maxRows = Math.max(maxRows, bucket.length);
    bucket.forEach((node, rIdx) => {
      pos.set(node.id, { x: 24 + cIdx * colW, y: 28 + rIdx * rowH });
    });
  });

  const width = Math.max(980, 48 + colBuckets.length * colW);
  const height = Math.max(240, 56 + maxRows * rowH);

  const edgeSvg = edges
    .map((e) => {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) return '';
      const x1 = a.x + 175;
      const y1 = a.y + 28;
      const x2 = b.x;
      const y2 = b.y + 28;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 4;
      return `
        <path d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="#97a0af" stroke-width="1.6" />
        <text x="${mx}" y="${my}" text-anchor="middle" font-size="9.5" fill="#5e6c84">${esc(e.relation)}</text>
      `;
    })
    .join('');

  const nodeSvg = nodes
    .map((n) => {
      const p = pos.get(n.id);
      const stroke = colors[n.type] || '#344563';
      const shortLabel = n.label.length > 26 ? `${n.label.slice(0, 25)}…` : n.label;
      return `
        <g transform="translate(${p.x}, ${p.y})">
          <rect width="175" height="56" rx="8" fill="#ffffff" stroke="${stroke}" stroke-width="2" />
          <text x="10" y="18" font-size="9.5" font-weight="700" fill="${stroke}">${esc(n.type)}</text>
          <text x="10" y="38" font-size="11.5" font-weight="600" fill="#172b4d">${esc(shortLabel)}</text>
        </g>
      `;
    })
    .join('');

  document.getElementById('graph-canvas').innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Change Context Lineage Graph">
      ${edgeSvg}
      ${nodeSvg}
    </svg>
  `;
}

function renderDossier(dossier) {
  document.getElementById('dossier-digest').textContent = dossier.integrity.digest;
  const badge = document.getElementById('dossier-integrity-badge');
  badge.className = 'badge badge-ok';
  badge.textContent = 'CHECKSUM MATCH (NOT A SIGNATURE)';
  document.getElementById('tamper-result').textContent = '';

  const matrixEl = document.getElementById('control-matrix');
  matrixEl.innerHTML = dossier.controlMatrix
    .map(
      (c) =>
        `<span class="status-lozenge status-${esc(c.status)}">${esc(c.control)}: ${esc(c.status.replace(/_/g, ' '))}</span>`
    )
    .join('');

  document.getElementById('dossier-preview').textContent = JSON.stringify(dossier, null, 2);
}

async function askAdvisor(question) {
  const out = document.getElementById('advisor-output');
  out.textContent = 'Querying deterministic ChangeProof evidence anchors…';
  const res = await apiJson(`/api/changes/${encodeURIComponent(activeChangeKey)}/advisor`, {
    method: 'POST',
    body: JSON.stringify({ question })
  });
  const header = res.refused
    ? '[SECURITY REFUSAL · SIMULATED_ROVO_ADVISOR]'
    : '[GROUNDED RESPONSE · SIMULATED_ROVO_ADVISOR]';
  const next = (res.nextActions || []).map((a) => `  → ${a}`).join('\n');
  out.textContent = `${header}\n\n${res.answer}\n\nRecommended Next Actions:\n${next}`;
}

function bindEvents() {
  // Tabs
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // Sandbox mutations
  document.querySelectorAll('[data-mutate]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await apiJson(`/api/changes/${encodeURIComponent(activeChangeKey)}/mutate`, {
        method: 'POST',
        body: JSON.stringify({ action: btn.dataset.mutate })
      });
      await selectChange(activeChangeKey);
    });
  });

  // Advisor chips & form
  document.querySelectorAll('[data-ask]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('advisor-input').value = chip.dataset.ask;
      askAdvisor(chip.dataset.ask);
    });
  });

  document.getElementById('advisor-form').addEventListener('submit', (e) => {
    e.preventDefault();
    askAdvisor(document.getElementById('advisor-input').value);
  });

  // Waiver modal
  document.getElementById('waiver-cancel').addEventListener('click', () => {
    document.getElementById('waiver-modal').close();
  });

  document.getElementById('waiver-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiJson(`/api/changes/${encodeURIComponent(activeChangeKey)}/waivers`, {
        method: 'POST',
        body: JSON.stringify({
          checkId: document.getElementById('waiver-check-id').value,
          approver: document.getElementById('waiver-approver').value,
          approverRole: document.getElementById('waiver-role').value,
          expiresAt: document.getElementById('waiver-expires').value,
          justification: document.getElementById('waiver-justification').value
        })
      });
      document.getElementById('waiver-modal').close();
      await selectChange(activeChangeKey);
    } catch (err) {
      alert(err.message);
    }
  });

  // Tamper test
  document.getElementById('btn-tamper-test').addEventListener('click', async () => {
    const mutated = JSON.parse(JSON.stringify(currentDossier));
    mutated.verdict = 'READY_TO_SHIP';
    const res = await apiJson('/api/dossier/verify', {
      method: 'POST',
      body: JSON.stringify({ dossier: mutated })
    });
    const badge = document.getElementById('dossier-integrity-badge');
    badge.className = res.valid ? 'badge badge-ok' : 'badge badge-fail';
    badge.textContent = res.valid ? 'CHECKSUM MATCH (NOT A SIGNATURE)' : 'CHECKSUM MISMATCH';
    document.getElementById('tamper-result').textContent =
      `Digest check (mutated verdict -> READY_TO_SHIP without re-hashing): ${res.reason} Recomputed: ${res.recomputedDigest.slice(0, 20)}…`;
  });

  // Markdown preview
  document.getElementById('btn-export-md').addEventListener('click', async () => {
    const res = await apiJson(
      `/api/changes/${encodeURIComponent(activeChangeKey)}/dossier?format=markdown`
    );
    document.getElementById('dossier-preview').textContent = res.markdown;
  });

  // Download JSON
  document.getElementById('btn-download-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(currentDossier, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `changeproof-dossier-${activeChangeKey}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // Live MCP RPC buttons
  document.querySelectorAll('[data-mcp-method], [data-mcp-tool]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rpc = btn.dataset.mcpMethod
        ? { jsonrpc: '2.0', id: 1, method: btn.dataset.mcpMethod, params: {} }
        : {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: {
              name: btn.dataset.mcpTool,
              arguments: { changeKey: activeChangeKey }
            }
          };
      const out = document.getElementById('mcp-output');
      out.textContent = 'Calling POST /api/mcp…';
      const resp = await apiJson('/api/mcp', { method: 'POST', body: JSON.stringify(rpc) });
      out.textContent = JSON.stringify(resp, null, 2);
    });
  });

  // Forge Triggers, Hash-Chained Audit Log & JSM Differentiation
  async function loadAuditAndDiff() {
    try {
      const audit = await apiJson('/api/audit-log');
      const badge = document.getElementById('audit-chain-badge');
      const chainValid = Boolean(audit.chainIntegrity?.valid);
      const count = Array.isArray(audit.entries) ? audit.entries.length : 0;
      if (badge) {
        badge.className = chainValid ? 'badge badge-ok' : 'badge badge-fail';
        badge.textContent = chainValid
          ? `CHAIN VERIFIED (${count} entries)`
          : 'CHAIN TAMPER DETECTED';
      }
      const auditPre = document.getElementById('audit-log-output');
      if (auditPre) auditPre.textContent = JSON.stringify(audit, null, 2);
    } catch (err) {
      const auditPre = document.getElementById('audit-log-output');
      if (auditPre) auditPre.textContent = `Audit load error: ${err.message}`;
    }
    try {
      const diff = await apiJson('/api/differentiation');
      const box = document.getElementById('differentiation-box');
      const rows = diff.comparison || diff.matrix || [];
      if (box && Array.isArray(rows) && rows.length) {
        box.innerHTML = rows
          .map(
            (row) => `
            <div class="check-card" style="padding:10px 12px;">
              <div style="font-weight:700;font-size:13px;margin-bottom:4px;">${row.capability}</div>
              <div style="font-size:12px;color:#475569;"><strong>Native JSM / Bitbucket:</strong> ${row.nativeJsm || row.nativeAtlassian || 'Limited'}</div>
              <div style="font-size:12px;color:#475569;"><strong>Marketplace GRC:</strong> ${row.marketplaceGrc || row.marketplaceApps || 'Manual'}</div>
              <div style="font-size:12px;color:#047857;margin-top:2px;"><strong>ChangeProof:</strong> ${row.changeProof}</div>
            </div>`
          )
          .join('');
      }
    } catch {
      // ignore if offline
    }
  }

  document.querySelectorAll('[data-trigger-event]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const eventType = btn.dataset.triggerEvent;
      const out = document.getElementById('trigger-output');
      out.textContent = `Firing ${eventType} for ${activeChangeKey}…`;
      const resp = await apiJson('/api/triggers/simulate', {
        method: 'POST',
        body: JSON.stringify({ eventType, changeKey: activeChangeKey, actor: 'forge-event-dispatcher' })
      });
      out.textContent = JSON.stringify(resp, null, 2);
      await loadAuditAndDiff();
    });
  });

  const refreshBtn = document.getElementById('btn-refresh-audit');
  if (refreshBtn) refreshBtn.addEventListener('click', loadAuditAndDiff);
  loadAuditAndDiff();
}

bindEvents();
selectChange(activeChangeKey).then(() =>
  askAdvisor('Why is this Change Request blocked from CAB approval?')
);
