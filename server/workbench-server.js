/**
 * ChangeProof Local Interactive Workbench Server (Unauthenticated Local Sandbox)
 *
 * Serves:
 * - Static UI (`static/ui/*`) at `/`
 * - Local REST endpoints for deterministic verification, sandbox waivers,
 *   fixture mutations, rule-based advisory simulation, and canonical SHA-256
 *   checksummed dossier export
 * - Local MCP JSON-RPC 2.0 endpoint at `POST /api/mcp`
 *
 * SCOPE NOTICE:
 * This local server has NO Atlassian OAuth/SSO authentication and NO live
 * Cloud API connection. It exists solely for offline prototype verification.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UI_DIR = path.resolve(__dirname, '../static/ui');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

/**
 * Create a reusable HTTP server instance (callable from CLI and automated tests).
 */
export function createWorkbenchServer(customStore = null) {
  const store = customStore || createSandboxStore();
  const auditTrail = createAuditTrail();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      // Health check
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          app: 'ChangeProof',
          mode: store.mode,
          authenticated: false,
          changes: store.listChangeKeys()
        });
      }

      // List all simulated Change Requests with quick evaluated verdicts
      if (req.method === 'GET' && pathname === '/api/changes') {
        const summaries = [];
        for (const key of store.listChangeKeys()) {
          const evaluation = await verifyChangeReadinessAction({ changeKey: key }, store);
          summaries.push({
            key,
            summary: evaluation.summary,
            serviceTier: evaluation.serviceTier,
            targetServices: evaluation.targetServices,
            verdict: evaluation.verdict,
            readinessScore: evaluation.readinessScore,
            counts: evaluation.counts
          });
        }
        return sendJson(res, 200, {
          mode: store.mode,
          changes: summaries
        });
      }

      // Evaluate a specific Change Request + snapshot + waivers
      const evalMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)$/);
      if (req.method === 'GET' && evalMatch) {
        const changeKey = evalMatch[1];
        const snapshot = store.getSnapshot(changeKey);
        if (!snapshot) {
          return sendJson(res, 404, { error: `Change Request ${changeKey} not found.` });
        }
        const viewerEmail = url.searchParams.get('viewer');
        const viewer = viewerEmail ? { email: viewerEmail, roles: [] } : null;
        const evaluation = await verifyChangeReadinessAction({ changeKey, viewer }, store);
        return sendJson(res, 200, {
          mode: store.mode,
          snapshot,
          waivers: store.getWaivers(changeKey),
          evaluation
        });
      }

      // Export canonical SHA-256 checksummed Audit Dossier (json or markdown)
      const dossierMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/dossier$/);
      if (req.method === 'GET' && dossierMatch) {
        const changeKey = dossierMatch[1];
        const format = url.searchParams.get('format') || 'json';
        const viewerEmail = url.searchParams.get('viewer');
        const viewer = viewerEmail ? { email: viewerEmail, roles: [] } : null;
        const result = await exportAuditDossierAction({ changeKey, format, viewer }, store);
        return sendJson(res, 200, result);
      }

      // Verify dossier SHA-256 checksum consistency
      if (req.method === 'POST' && pathname === '/api/dossier/verify') {
        const body = await readJsonBody(req);
        const result = verifyDossierIntegrity(body.dossier, body.expectedDigest || null);
        return sendJson(res, 200, result);
      }

      // Record an unauthenticated local sandbox waiver (enforcing waivability, role, and non-self-waiver)
      const waiverMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/waivers$/);
      if (req.method === 'POST' && waiverMatch) {
        const changeKey = waiverMatch[1];
        const body = await readJsonBody(req);
        try {
          const result = await recordWaiverWithPolicyCheck(changeKey, body, store);
          auditTrail.append({
            eventType: 'WAIVER_RECORDED',
            changeKey,
            actor: body.approver || 'unknown',
            actorRole: body.approverRole || 'unknown',
            outcome: 'ACCEPTED',
            details: { checkId: body.checkId, verdictAfter: result.evaluation.verdict }
          });
          return sendJson(res, 201, result);
        } catch (err) {
          const status = err.statusCode || 400;
          auditTrail.append({
            eventType: 'WAIVER_DENIED',
            changeKey,
            actor: body.approver || 'unknown',
            actorRole: body.approverRole || 'unknown',
            outcome: `REJECTED_${status}`,
            details: { checkId: body.checkId, reason: err.message }
          });
          return sendJson(res, status, { error: err.message });
        }
      }

      // Simulate authentic Forge product event triggers (avi:jira:updated:issue / avi:confluence:updated:page)
      if (req.method === 'POST' && pathname === '/api/triggers/simulate') {
        const body = await readJsonBody(req);
        const result = await handleProductEvent(body, {
          evaluateFn: (p) => verifyChangeReadinessAction(p, store),
          store,
          auditTrail
        });
        return sendJson(res, result.handled ? 200 : 400, {
          mode: store.mode,
          ...result,
          chainIntegrity: auditTrail.verify()
        });
      }

      // Inspect tamper-evident hash-chained audit trail
      if (req.method === 'GET' && pathname === '/api/audit-log') {
        const changeKey = url.searchParams.get('changeKey') || null;
        return sendJson(res, 200, {
          mode: store.mode,
          chainIntegrity: auditTrail.verify(),
          entries: auditTrail.list(changeKey)
        });
      }

      // Structured differentiation vs Native JSM / Bitbucket / Marketplace GRC tools
      if (req.method === 'GET' && pathname === '/api/differentiation') {
        return sendJson(res, 200, {
          app: 'ChangeProof',
          comparison: NATIVE_MARKETPLACE_COMPARISON
        });
      }

      // Interactive sandbox mutation (fix ADR/runbook/incident, inject payload, reset)
      const mutateMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/mutate$/);
      if (req.method === 'POST' && mutateMatch) {
        const changeKey = mutateMatch[1];
        const body = await readJsonBody(req);
        const snapshot = store.applyScenarioMutation(changeKey, body.action);
        const evaluation = await verifyChangeReadinessAction({ changeKey }, store);
        return sendJson(res, 200, {
          action: body.action,
          snapshot,
          waivers: store.getWaivers(changeKey),
          evaluation
        });
      }

      // Simulated local rule-based advisor
      const advisorMatch = pathname.match(/^\/api\/changes\/([A-Z0-9-]+)\/advisor$/);
      if (req.method === 'POST' && advisorMatch) {
        const changeKey = advisorMatch[1];
        const body = await readJsonBody(req);
        const evaluation = await verifyChangeReadinessAction({ changeKey }, store);
        const reply = runAdvisoryRovoSimulation(body.question || '', evaluation);
        return sendJson(res, 200, reply);
      }

      // Local sandbox MCP JSON-RPC 2.0 endpoint
      if (req.method === 'POST' && pathname === '/api/mcp') {
        const body = await readJsonBody(req);
        const rpcResponse = await handleMcpRequest(body, store);
        return sendJson(res, 200, rpcResponse || { ok: true });
      }

      // Static UI files
      if (req.method === 'GET') {
        const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const safePath = path.resolve(UI_DIR, relPath);
        if (!safePath.startsWith(UI_DIR)) {
          return sendJson(res, 403, { error: 'Forbidden path.' });
        }
        try {
          const data = await fs.readFile(safePath);
          const ext = path.extname(safePath);
          res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
          return res.end(data);
        } catch {
          return sendJson(res, 404, { error: 'Not found.' });
        }
      }

      return sendJson(res, 405, { error: 'Method not allowed.' });
    } catch (err) {
      return sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  });

  return { server, store };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const { server } = createWorkbenchServer();
  server.listen(port, host, () => {
    console.log(`ChangeProof Local Sandbox Workbench running at http://${host}:${port}`);
    console.log('Mode: SIMULATED_ATLASSIAN_SANDBOX (unauthenticated local demo — no live Atlassian Cloud connection)');
  });
}
