import { invoke } from '@forge/bridge';

const form = document.querySelector('#issue-form');
const keyInput = document.querySelector('#issue-key');
const state = document.querySelector('#state');
const output = document.querySelector('#output');
const contextBadge = document.querySelector('#context-badge');
const confluenceCard = document.querySelector('#confluence-card');
const projectQueue = document.querySelector('#project-queue');
const verdictHero = document.querySelector('#verdict-hero');
const evidenceStrip = document.querySelector('#evidence-strip');
const tabsNav = document.querySelector('#cp-tabs');
const tabChecks = document.querySelector('#tab-checks');
const tabDossier = document.querySelector('#tab-dossier');
const tabAudit = document.querySelector('#tab-audit');
const dossierBtn = document.querySelector('#dossier-btn');

let latestRequest = 0;
let activeChangeKey = '';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function show(el) {
  if (el && el.classList) el.classList.remove('cp-hidden');
}

function setActiveTab(name) {
  if (!tabsNav || !tabsNav.querySelectorAll) return;
  tabsNav.querySelectorAll('.cp-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === name);
  });
  [
    ['checks', tabChecks],
    ['dossier', tabDossier],
    ['audit', tabAudit]
  ].forEach(([key, pane]) => {
    if (!pane || !pane.classList) return;
    pane.classList.toggle('cp-hidden', key !== name);
  });
}

function renderRichEvaluation(result) {
  if (!verdictHero || !evidenceStrip || !tabChecks) return;

  const nodes = result.lineageGraph?.nodes || [];
  const adrNodes = nodes.filter((n) => n.type === 'CONFLUENCE_ADR' || n.type === 'ADR' || (n.type === 'RESTRICTED_ARTIFACT' && String(n.label || '').includes('ADR')));
  const runbookNodes = nodes.filter((n) => n.type === 'CONFLUENCE_RUNBOOK' || n.type === 'RUNBOOK' || (n.type === 'RESTRICTED_ARTIFACT' && String(n.label || '').includes('RUNBOOK')));
  const linkedJiraNodes = nodes.filter((n) => n.type === 'JIRA_ISSUE');
  const services = Array.isArray(result.targetServices) ? result.targetServices : [];

  const concreteFindings = [];
  for (const check of result.checks || []) {
    for (const issue of check.issues || []) {
      if (issue.code === 'LIVE_COVERAGE_INCOMPLETE') continue;
      concreteFindings.push({ checkId: check.id, checkTitle: check.title, ...issue });
    }
  }

  verdictHero.innerHTML = `
    <div class="cp-hero">
      <div class="cp-hero-top">
        <div>
          <h2 class="cp-hero-title">${esc(result.changeKey)} — ${esc(result.summary || 'Live Jira Change Request')}</h2>
          <div class="cp-hero-meta">
            <span class="cp-pill cp-pill-neutral">Tier: ${esc(result.serviceTier || 'Unknown')}</span>
            ${services.length ? services.map((s) => `<span class="cp-pill cp-pill-blue">service:${esc(s)}</span>`).join('') : '<span class="cp-pill cp-pill-neutral">No service:* labels</span>'}
            <span class="cp-pill cp-pill-purple">Concrete Live Findings: ${concreteFindings.length}</span>
            ${result.auditChainSummary ? `<span class="cp-pill cp-pill-green">SHA-256 Chain: ${result.auditChainSummary.valid ? 'VALID' : 'BROKEN'} (${result.auditChainSummary.count})</span>` : ''}
          </div>
        </div>
        <span class="cp-verdict-badge">${esc(result.verdict)} (FAIL-CLOSED)</span>
      </div>
      <p class="cp-hero-reason">${esc(result.verdictReason || 'Live source coverage is incomplete; ChangeProof fails closed rather than rubber-stamping approval.')}</p>
    </div>
  `;
  show(verdictHero);

  evidenceStrip.innerHTML = `
    <div class="cp-evidence-grid">
      <div class="cp-ev-card">
        <div class="cp-ev-label">Live Jira Change</div>
        <div class="cp-ev-val">${esc(result.changeKey)}</div>
        <div class="cp-ev-sub">Fetched live via Forge <code>asUser().requestJira()</code></div>
      </div>
      <div class="cp-ev-card">
        <div class="cp-ev-label">Linked Confluence ADRs (${adrNodes.length})</div>
        <div class="cp-ev-val">${adrNodes.length ? adrNodes.map((n) => esc(`${n.id}: ${n.label}`)).join('<br>') : 'None linked'}</div>
        <div class="cp-ev-sub">Fetched live via Confluence REST v2</div>
      </div>
      <div class="cp-ev-card">
        <div class="cp-ev-label">Rollback Runbook (${runbookNodes.length})</div>
        <div class="cp-ev-val">${runbookNodes.length ? runbookNodes.map((n) => esc(`${n.id}: ${n.label}`)).join('<br>') : 'Missing runbook'}</div>
        <div class="cp-ev-sub">Checked live for Covered Services &amp; freshness</div>
      </div>
      <div class="cp-ev-card">
        <div class="cp-ev-label">Linked Jira Issues (${linkedJiraNodes.length})</div>
        <div class="cp-ev-val">${linkedJiraNodes.length ? linkedJiraNodes.map((n) => esc(`${n.id}: ${n.label}`)).join('<br>') : 'None linked'}</div>
        <div class="cp-ev-sub">Cross-issue blast-radius &amp; incident graph</div>
      </div>
    </div>
  `;
  show(evidenceStrip);
  show(tabsNav);

  const findingsHtml = concreteFindings.length
    ? `
      <div class="cp-alert-box">
        <h3>Concrete Cross-Product Findings Caught Live on Atlassian Cloud (${concreteFindings.length})</h3>
        ${concreteFindings
          .map(
            (f) => `
          <div class="cp-finding-item">
            <div class="cp-finding-head">
              <span class="cp-pill ${f.severity === 'BLOCKER' ? 'cp-pill-red' : 'cp-pill-amber'}">${esc(f.severity || 'FINDING')}</span>
              <span class="cp-pill cp-pill-neutral">${esc(f.code)}</span>
              ${f.waivable === false ? '<span class="cp-pill cp-pill-purple">NON-WAIVABLE</span>' : ''}
              <span class="cp-pill cp-pill-blue">Owner: ${esc(f.owner || 'Engineering')}</span>
            </div>
            <div class="cp-finding-summary">${esc(f.summary)}</div>
            ${f.anchor?.quote ? `<div class="cp-quote">Anchor [${esc(f.anchor.artifactId || f.checkId)} · ${esc(f.anchor.section || 'Evidence')}]: ${esc(f.anchor.quote)}</div>` : ''}
            ${f.remediation ? `<div class="cp-finding-rem"><strong>Remediation:</strong> ${esc(f.remediation)}</div>` : ''}
          </div>
        `
          )
          .join('')}
      </div>
    `
    : `<div class="cp-panel">No concrete cross-product violations were triggered on the linked Jira/Confluence fields; gate remains honestly <strong>BLOCKED (Fail-Closed)</strong> until external PR/incident sources are connected.</div>`;

  const checksHtml = `
    <div class="cp-checks-grid">
      ${(result.checks || [])
        .map((c) => {
          const specificIssues = (c.issues || []).filter((i) => i.code !== 'LIVE_COVERAGE_INCOMPLETE');
          const hasSpecific = specificIssues.length > 0;
          return `
            <div class="cp-check-card">
              <div class="cp-check-head">
                <span class="cp-check-title">${esc(c.title || c.id)}</span>
                <span class="cp-pill ${hasSpecific ? 'cp-pill-red' : 'cp-pill-amber'}">${hasSpecific ? `${specificIssues.length} FINDING(S)` : 'FAIL-CLOSED'}</span>
              </div>
              <ul class="cp-check-list">
                ${(hasSpecific ? specificIssues : (c.issues || []).slice(0, 1))
                  .map((i) => `<li><strong>${esc(i.code)}</strong>: ${esc(i.summary)}</li>`)
                  .join('')}
              </ul>
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  tabChecks.innerHTML = findingsHtml + checksHtml + '<div id="inline-live-proof"></div>';
  hydrateInlineLiveProof(result.changeKey);
}

async function hydrateInlineLiveProof(changeKey) {
  const host = document.querySelector('#inline-live-proof');
  if (!host || typeof window === 'undefined') return;
  try {
    const [dossierRes, auditRes] = await Promise.all([
      invoke('exportDossier', { changeKey, format: 'json' }).catch(() => null),
      invoke('getAuditChain', { changeKey: null }).catch(() => null)
    ]);
    if (changeKey !== activeChangeKey) return;
    let html = '';
    if (dossierRes) {
      const sha = dossierRes.sha256 || dossierRes.dossier?.integrity?.sha256 || '';
      const md = (dossierRes.markdown || '').split('\n').slice(0, 18).join('\n');
      html += `
        <div class="cp-panel" style="margin-top:10px;">
          <div class="cp-digest-bar">
            <div>
              <div class="cp-ev-label">Live Canonical SHA-256 Audit Dossier (Computed in Forge Node 22)</div>
              <div class="cp-mono">${esc(sha)}</div>
            </div>
            <span class="cp-pill cp-pill-blue">UNKEYED SHA-256 DIGEST</span>
          </div>
          <pre class="cp-md-box" style="margin-top:8px;max-height:200px;">${esc(md)}</pre>
        </div>
      `;
    }
    if (auditRes) {
      const v = auditRes.verification || { valid: true, count: 0, headHash: '' };
      const rows = (auditRes.entries || []).slice(0, 6);
      html += `
        <div class="cp-panel" style="margin-top:10px;">
          <div class="cp-digest-bar">
            <div>
              <div class="cp-ev-label">Live Atlassian Forge KVS Hash-Chained Audit Trail (@forge/kvs)</div>
              <div class="cp-mono">Status: <strong>${v.valid ? 'CHAIN VALID' : 'BROKEN'}</strong> · Total Entries: ${v.count} · Head: ${esc((v.headHash || '').slice(0, 28))}…</div>
            </div>
            <span class="cp-pill cp-pill-green">${v.valid ? 'SHA-256 VERIFIED' : 'ALERT'}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
            ${rows.map((e) => `
              <div class="cp-audit-row ${String(e.eventType || '').startsWith('FORGE_TRIGGER') ? 'is-trigger' : ''}">
                <div class="cp-finding-head">
                  <span class="cp-pill ${String(e.eventType || '').startsWith('FORGE_TRIGGER') ? 'cp-pill-purple' : 'cp-pill-blue'}">#${esc(e.seq)} ${esc(e.eventType)}</span>
                  <span class="cp-pill cp-pill-neutral">${esc(e.changeKey)}</span>
                  <span class="cp-pill ${e.outcome === 'BLOCKED' ? 'cp-pill-red' : 'cp-pill-green'}">${esc(e.outcome)}</span>
                  <span class="cp-ev-sub">${esc(e.timestamp)}</span>
                </div>
                <div class="cp-mono">hash: ${esc((e.entryHash || '').slice(0, 32))}… ← prev: ${esc((e.prevHash || '').slice(0, 16))}…</div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }
    host.innerHTML = html;
  } catch {
    // Optional inline hydration
  }
}

async function runEvaluation(changeKey) {
  const cleanKey = String(changeKey || '').trim().toUpperCase();
  if (!cleanKey) return;
  activeChangeKey = cleanKey;
  if (keyInput) keyInput.value = cleanKey;

  const request = ++latestRequest;
  const button = form.querySelector('button');
  if (button) button.disabled = true;
  state.textContent = 'Checking evidence available to your account…';
  output.textContent = '';

  try {
    const result = await invoke('evaluateChange', { changeKey: cleanKey });
    if (request !== latestRequest) return;
    state.textContent = `${result.changeKey}: ${result.verdict}. Live coverage is incomplete; this is not approval.`;
    output.textContent = JSON.stringify({ checks: result.checks, verificationLimits: result.verificationLimits }, null, 2);
    renderRichEvaluation(result);
  } catch (err) {
    if (request !== latestRequest) return;
    state.textContent = 'Unable to evaluate. Confirm the issue key and your access, then try again.';
    output.textContent = String(err?.message || err);
  } finally {
    if (request === latestRequest && button) button.disabled = false;
  }
}

async function runDossierExport() {
  if (!activeChangeKey || !tabDossier) return;
  setActiveTab('dossier');
  tabDossier.innerHTML = '<div class="cp-panel">Computing canonical SHA-256 Audit Dossier in Atlassian Forge Node 22 runtime…</div>';
  try {
    const res = await invoke('exportDossier', { changeKey: activeChangeKey, format: 'json' });
    const digest = res.sha256 || res.dossier?.integrity?.sha256 || 'unavailable';
    const md = res.markdown || JSON.stringify(res.dossier, null, 2);
    tabDossier.innerHTML = `
      <div class="cp-digest-bar">
        <div>
          <div class="cp-ev-label">Canonical SHA-256 Content Checksum (Unkeyed Integrity Hash)</div>
          <div class="cp-mono" id="dossier-sha">${esc(digest)}</div>
        </div>
        <button type="button" id="copy-dossier-btn" class="cp-btn-primary cp-btn-sm">Copy Markdown Dossier</button>
      </div>
      <pre class="cp-md-box">${esc(md)}</pre>
    `;
    const copyBtn = document.querySelector('#copy-dossier-btn');
    if (copyBtn && navigator?.clipboard) {
      copyBtn.addEventListener('click', async () => {
        await navigator.clipboard.writeText(md);
        copyBtn.textContent = 'Copied!';
      });
    }
  } catch (err) {
    tabDossier.innerHTML = `<div class="cp-panel">Failed to export dossier: ${esc(err?.message || err)}</div>`;
  }
}

async function loadAuditChain() {
  if (!tabAudit) return;
  tabAudit.innerHTML = '<div class="cp-panel">Loading tamper-evident SHA-256 Audit Chain from Atlassian Forge Storage (@forge/kvs)…</div>';
  try {
    const res = await invoke('getAuditChain', { changeKey: null });
    const v = res.verification || { valid: true, count: 0, headHash: '' };
    const rows = res.entries || [];
    tabAudit.innerHTML = `
      <div class="cp-digest-bar">
        <div>
          <div class="cp-ev-label">Atlassian Forge KVS Hash-Chained Audit Trail</div>
          <div class="cp-mono">Status: <strong>${v.valid ? 'CHAIN VALID' : 'TAMPER DETECTED'}</strong> · Entries: ${v.count} · Head: ${esc((v.headHash || '').slice(0, 24))}…</div>
        </div>
        <button type="button" id="refresh-audit-btn" class="cp-btn-secondary cp-btn-sm">Refresh Live Audit Chain</button>
      </div>
      ${
        rows.length
          ? rows
              .map(
                (e) => `
          <div class="cp-audit-row ${String(e.eventType || '').startsWith('FORGE_TRIGGER') ? 'is-trigger' : ''}">
            <div class="cp-finding-head">
              <span class="cp-pill ${String(e.eventType || '').startsWith('FORGE_TRIGGER') ? 'cp-pill-purple' : 'cp-pill-blue'}">#${esc(e.seq)} ${esc(e.eventType)}</span>
              <span class="cp-pill cp-pill-neutral">${esc(e.changeKey)}</span>
              <span class="cp-pill ${e.outcome === 'BLOCKED' ? 'cp-pill-red' : 'cp-pill-green'}">${esc(e.outcome)}</span>
              <span class="cp-ev-sub">${esc(e.timestamp)}</span>
            </div>
            <div class="cp-mono">hash: ${esc((e.entryHash || '').slice(0, 32))}… ← prev: ${esc((e.prevHash || '').slice(0, 16))}…</div>
          </div>
        `
              )
              .join('')
          : '<div class="cp-panel">No audit events yet. Evaluate a Jira issue or edit a linked Jira/Confluence page to fire a Forge Product Event Trigger.</div>'
      }
    `;
    const refBtn = document.querySelector('#refresh-audit-btn');
    if (refBtn) refBtn.addEventListener('click', loadAuditChain);
  } catch (err) {
    tabAudit.innerHTML = `<div class="cp-panel">Unable to load audit chain: ${esc(err?.message || err)}</div>`;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  await runEvaluation(keyInput.value);
});

if (dossierBtn) {
  dossierBtn.addEventListener('click', async () => {
    if (!activeChangeKey && keyInput?.value?.trim()) {
      await runEvaluation(keyInput.value);
    }
    await runDossierExport();
  });
}

if (tabsNav && tabsNav.querySelectorAll) {
  tabsNav.querySelectorAll('.cp-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      setActiveTab(target);
      if (target === 'dossier' && activeChangeKey) runDossierExport();
      if (target === 'audit') loadAuditChain();
    });
  });
}

async function bootstrapLiveForgeContext() {
  if (typeof window === 'undefined') return;
  try {
    const bridge = await import('@forge/bridge');
    const ctx = bridge.view && typeof bridge.view.getContext === 'function'
      ? await bridge.view.getContext()
      : null;
    if (!ctx) return;

    const ext = ctx.extension || {};
    const moduleKey = ctx.moduleKey || '';

    // 1. Jira Issue Panel — auto-evaluate the open Jira issue immediately!
    if (ext.issue?.key) {
      if (contextBadge) contextBadge.textContent = `Jira Issue Panel · ${ext.issue.key}`;
      await runEvaluation(ext.issue.key);
      return;
    }

    // 2. Confluence Content Byline — inspect the open Confluence ADR/Runbook page live!
    if (ext.content?.id && confluenceCard) {
      if (contextBadge) contextBadge.textContent = `Confluence Byline · CONF-${ext.content.id}`;
      show(confluenceCard);
      confluenceCard.innerHTML = '<div class="cp-status">Inspecting live Confluence governance artifact…</div>';
      try {
        const page = await invoke('inspectConfluencePage', { contentId: String(ext.content.id) });
        const linked = page.linkedChangeKeys || [];
        confluenceCard.innerHTML = `
          <div class="cp-hero-top">
            <div>
              <div class="cp-ev-label">Live Confluence Governance Artifact</div>
              <h2 class="cp-hero-title">${esc(page.pageKey)} — ${esc(page.title)}</h2>
              <div class="cp-hero-meta">
                <span class="cp-pill cp-pill-purple">${esc(page.role)}</span>
                <span class="cp-pill cp-pill-neutral">Version v${esc(page.version)}</span>
                ${(page.coveredServices || []).map((s) => `<span class="cp-pill cp-pill-green">Covered: ${esc(s)}</span>`).join('')}
              </div>
            </div>
          </div>
          <p class="cp-status">Linked Change Requests: ${
            linked.length
              ? linked.map((k) => `<button type="button" class="cp-btn-secondary cp-btn-sm cp-jump-key" data-key="${esc(k)}">Evaluate ${esc(k)}</button>`).join(' ')
              : 'Enter a Jira Change Key below to inspect cross-product readiness.'
          }</p>
        `;
        confluenceCard.querySelectorAll('.cp-jump-key').forEach((b) => {
          b.addEventListener('click', () => runEvaluation(b.dataset.key));
        });
        if (linked.length) {
          await runEvaluation(linked[0]);
        } else {
          state.textContent = `Loaded live Confluence ${page.role} (${page.pageKey} v${page.version}). Enter a Jira key to verify linkage.`;
        }
      } catch (err) {
        confluenceCard.innerHTML = `<div class="cp-status">Confluence inspect note: ${esc(err?.message || err)}</div>`;
      }
      return;
    }

    // 3. Jira Project Page — list live issues in the project for 1-click live review!
    if (projectQueue) {
      const projKey = ext.project?.key || null;
      if (contextBadge) contextBadge.textContent = projKey ? `Jira Project Page · ${projKey}` : 'ChangeProof Control Center';
      show(projectQueue);
      projectQueue.innerHTML = '<div class="cp-status">Loading live Jira Change Requests from this project…</div>';
      try {
        const res = await invoke('listProjectIssues', { projectKey: projKey });
        const issues = res.issues || [];
        projectQueue.innerHTML = `
          <div class="cp-hero-top">
            <div>
              <div class="cp-ev-label">Live Atlassian Jira Project Queue (${issues.length} issues)</div>
              <p class="cp-subtitle">Select any live Jira Change Request below to run real-time cross-product verification.</p>
            </div>
            <button type="button" id="queue-audit-btn" class="cp-btn-secondary cp-btn-sm">View Forge Audit Chain</button>
          </div>
          <table class="cp-queue-table">
            <thead><tr><th>Key</th><th>Summary</th><th>Status</th><th>Services</th><th>Action</th></tr></thead>
            <tbody>
              ${issues
                .map(
                  (it) => `
                <tr>
                  <td><strong>${esc(it.key)}</strong></td>
                  <td>${esc(it.summary)}</td>
                  <td><span class="cp-pill cp-pill-neutral">${esc(it.status)}</span></td>
                  <td>${it.targetServices.length ? it.targetServices.map((s) => `<span class="cp-pill cp-pill-blue">${esc(s)}</span>`).join(' ') : '—'}</td>
                  <td><button type="button" class="cp-btn-primary cp-btn-sm cp-eval-row" data-key="${esc(it.key)}">Inspect Live</button></td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `;
        projectQueue.querySelectorAll('.cp-eval-row').forEach((b) => {
          b.addEventListener('click', () => runEvaluation(b.dataset.key));
        });
        const qaBtn = document.querySelector('#queue-audit-btn');
        if (qaBtn) {
          qaBtn.addEventListener('click', () => {
            show(tabsNav);
            setActiveTab('audit');
            loadAuditChain();
          });
        }
        if (issues.length) {
          await runEvaluation(issues[0].key);
        }
      } catch (err) {
        projectQueue.innerHTML = `<div class="cp-status">Could not list project issues: ${esc(err?.message || err)}</div>`;
      }
    }
  } catch {
    // Non-Forge environment
  }
}

bootstrapLiveForgeContext();
