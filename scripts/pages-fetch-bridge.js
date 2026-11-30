/**
 * In-browser fetch bridge for the live static GitHub Pages Judge Sandbox.
 * Runs the EXACT real ChangeProof deterministic evaluator, RBAC waiver checks,
 * Forge product event triggers, SHA-256 hash-chained audit trail, dossier verifier,
 * and MCP JSON-RPC 2.0 protocol directly inside the browser.
 */
if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = {
    byteLength(val) {
      if (typeof val === 'string') return new TextEncoder().encode(val).length;
      return val?.byteLength ?? val?.length ?? 0;
    },
    from(val) {
      if (typeof val === 'string') return new TextEncoder().encode(val);
      return new Uint8Array(val || 0);
    }
  };
}

import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';
import {
  verifyChangeReadinessAction,
  exportAuditDossierAction,
  recordWaiverWithPolicyCheck
} from '../src/index.js';
import { verifyDossierIntegrity } from '../src/core/dossier.js';
import { createAuditTrail } from '../src/core/audit-log.js';
import { runAdvisoryRovoSimulation } from '../src/core/advisor.js';
import { handleProductEvent } from '../src/triggers/product-events.js';
import { handleMcpRequest } from '../mcp/protocol.js';

const NATIVE_MARKETPLACE_COMPARISON = [
  {
    capability: 'Cross-Product Semantic ADR Contradiction Gate',
    nativeJsm: 'No — JSM links Confluence pages without verifying PR file/config invariants against ADR decisions',
    marketplaceGrc: 'Binary ticket-link check only (e.g., Vanta/Drata check ticket existence, not PR-to-ADR semantics)',
    changeProof: 'Deterministic invariant engine flags PR violations of approved Confluence ADRs (non-waivable)'
  },
  {
    capability: 'Post-Approval Commit Drift & Strict Non-Waivable SoD',
    nativeJsm: 'Bitbucket has basic latest-commit build checks, but JSM CAB approvals are not SHA-bound to PR heads',
    marketplaceGrc: 'Post-hoc audit sampling after deployment',
    changeProof: 'Binds waivers & approvals to exact PR head SHAs; enforces non-waivable Separation of Duties (author != approver)'
  },
  {
    capability: 'Prompt-Injection Quarantine on Untrusted PR/Ticket Text',
    nativeJsm: 'Raw Rovo chat prompts consume PR/ticket text directly without deterministic quarantine',
    marketplaceGrc: 'Not covered',
    changeProof: 'PI-01..PI-04 deterministic sanitizer quarantines untrusted override directives before advisory synthesis'
  },
  {
    capability: 'Transitive Blast-Radius vs Calendar Noise Filtering',
    nativeJsm: 'JSM Change Calendar shows time overlaps across unrelated services (noisy false positives)',
    marketplaceGrc: 'Not covered',
    changeProof: 'Traverses service dependency graph to block overlapping P1 incidents while filtering unrelated calendar noise'
  },
  {
    capability: 'Hash-Chained Audit Trail & Canonical SHA-256 Dossier',
    nativeJsm: 'Mutable activity log without canonical cross-product evidence snapshot hash',
    marketplaceGrc: 'External screenshot/ticket archive without Confluence+PR+Waiver unified canonical checksum',
    changeProof: 'Tamper-evident hash-chained audit trail + canonical JSON/Markdown dossier with 1-byte tamper detection'
  }
];

const store = createSandboxStore();
const auditTrail = createAuditTrail();

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

async function handleApi(method, rawUrl, init = {}) {
  const url = new URL(rawUrl, window.location.origin);
  const pathname = url.pathname.replace(/^\/changeproof-codegeist/, '');
  const body = init.body ? JSON.parse(String(init.body)) : {};

  if (method === 'GET' && pathname === '/api/health') {
    return jsonResponse(200, { ok: true, app: 'ChangeProof', mode: store.mode, authenticated: false, changes: store.listChangeKeys() });
  }
  if (method === 'GET' && pathname === '/api/changes') {
    const summaries = [];
    for (const key of store.listChangeKeys()) {
      const evaluation = await verifyChangeReadinessAction({ changeKey: key }, store);
      summaries.push({
        key, summary: evaluation.summary, serviceTier: evaluation.serviceTier,
        targetServices: evaluation.targetServices, verdict: evaluation.verdict,
        readinessScore: evaluation.readinessScore, counts: evaluation.counts
      });
    }
    return jsonResponse(200, { mode: store.mode, changes: summaries });
  }
  const evalMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)$/);
  if (method === 'GET' && evalMatch) {
    const changeKey = evalMatch[1];
    const snapshot = store.getSnapshot(changeKey);
    if (!snapshot) return jsonResponse(404, { error: `Change Request ${changeKey} not found.` });
    const viewerEmail = url.searchParams.get('viewer');
    const viewer = viewerEmail ? { email: viewerEmail, roles: [] } : null;
    const evaluation = await verifyChangeReadinessAction({ changeKey, viewer }, store);
    return jsonResponse(200, { mode: store.mode, snapshot, waivers: store.getWaivers(changeKey), evaluation });
  }
  const dossierMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/dossier$/);
  if (method === 'GET' && dossierMatch) {
    const changeKey = dossierMatch[1];
    const format = url.searchParams.get('format') || 'json';
    const viewerEmail = url.searchParams.get('viewer');
    const viewer = viewerEmail ? { email: viewerEmail, roles: [] } : null;
    return jsonResponse(200, await exportAuditDossierAction({ changeKey, format, viewer }, store));
  }
  if (method === 'POST' && pathname === '/api/dossier/verify') {
    return jsonResponse(200, verifyDossierIntegrity(body.dossier, body.expectedDigest || null));
  }
  const waiverMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/waivers$/);
  if (method === 'POST' && waiverMatch) {
    const changeKey = waiverMatch[1];
    try {
      const result = await recordWaiverWithPolicyCheck(changeKey, body, store);
      auditTrail.append({
        eventType: 'WAIVER_RECORDED', changeKey, actor: body.approver || 'unknown',
        actorRole: body.approverRole || 'unknown', outcome: 'ACCEPTED',
        details: { checkId: body.checkId, verdictAfter: result.evaluation.verdict }
      });
      return jsonResponse(201, result);
    } catch (err) {
      const status = err.statusCode || 400;
      auditTrail.append({
        eventType: 'WAIVER_DENIED', changeKey, actor: body.approver || 'unknown',
        actorRole: body.approverRole || 'unknown', outcome: `REJECTED_${status}`,
        details: { checkId: body.checkId, reason: err.message }
      });
      return jsonResponse(status, { error: err.message });
    }
  }
  if (method === 'POST' && pathname === '/api/triggers/simulate') {
    const result = await handleProductEvent(body, {
      evaluateFn: (p) => verifyChangeReadinessAction(p, store),
      store,
      auditTrail
    });
    return jsonResponse(result.handled ? 200 : 400, { mode: store.mode, ...result, chainIntegrity: auditTrail.verify() });
  }
  if (method === 'GET' && pathname === '/api/audit-log') {
    const changeKey = url.searchParams.get('changeKey') || null;
    return jsonResponse(200, { mode: store.mode, chainIntegrity: auditTrail.verify(), entries: auditTrail.list(changeKey) });
  }
  if (method === 'GET' && pathname === '/api/differentiation') {
    return jsonResponse(200, { app: 'ChangeProof', comparison: NATIVE_MARKETPLACE_COMPARISON });
  }
  const mutateMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/mutate$/);
  if (method === 'POST' && mutateMatch) {
    const changeKey = mutateMatch[1];
    const snapshot = store.applyScenarioMutation(changeKey, body.action);
    const evaluation = await verifyChangeReadinessAction({ changeKey }, store);
    return jsonResponse(200, { action: body.action, snapshot, waivers: store.getWaivers(changeKey), evaluation });
  }
  const advisorMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/advisor$/);
  if (method === 'POST' && advisorMatch) {
    const changeKey = advisorMatch[1];
    const evaluation = await verifyChangeReadinessAction({ changeKey }, store);
    return jsonResponse(200, runAdvisoryRovoSimulation(body.question || '', evaluation));
  }
  if (method === 'POST' && pathname === '/api/mcp') {
    const rpcResponse = await handleMcpRequest(body, store);
    return jsonResponse(200, rpcResponse || { ok: true });
  }
  return jsonResponse(404, { error: `Unknown API route: ${pathname}` });
}

const origFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const urlStr = typeof input === 'string' ? input : input.url;
  if (urlStr.startsWith('/api/') || urlStr.includes('/api/')) {
    const method = (init.method || 'GET').toUpperCase();
    return handleApi(method, urlStr, init);
  }
  return origFetch(input, init);
};
window.__CHANGEPROOF_PAGES_BRIDGE__ = true;
