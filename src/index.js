/**
 * ChangeProof Forge Entrypoint (`manifest.yml` function handlers)
 *
 * Exports:
 * - `resolverHandler`: Local & Forge resolver dispatcher (`jira:issuePanel`, `jira:projectPage`, `confluence:contentBylineItem`)
 *   NOTE: For live Forge Custom UI deployment, wrap or register these handlers with `@forge/resolver`
 *   once `@forge/resolver` is installed via `npm install @forge/api @forge/resolver @forge/bridge`.
 * - `verifyChangeReadinessAction`: Rovo Agent & `rovo:mcp` tool action
 * - `detectAdrContradictionsAction`: Rovo Agent & `rovo:mcp` tool action
 * - `inspectRollbackRunbookAction`: Rovo Agent & `rovo:mcp` tool action
 * - `checkBlastRadiusCollisionsAction`: Rovo Agent & `rovo:mcp` tool action
 * - `exportAuditDossierAction`: Rovo Agent & `rovo:mcp` tool action
 */

import {
  evaluateChangeReadiness,
  evaluateAdrContradictions,
  evaluateRollbackRunbook,
  evaluateBlastRadiusCollisions,
  validateWaiver
} from './core/evaluator.js';
import {
  generateAuditDossier,
  renderDossierMarkdown,
  verifyDossierIntegrity
} from './core/dossier.js';
import { runAdvisoryRovoSimulation } from './core/advisor.js';
import { createSandboxStore } from './adapters/simulated-sandbox.js';

const defaultSandbox = createSandboxStore();

// Forge supplies its invocation context as the second argument to action
// handlers; it is not our local test store. Only accept an actual store here.
function localStore(candidate) {
  return candidate && typeof candidate.getSnapshot === 'function' &&
    typeof candidate.getWaivers === 'function' ? candidate : defaultSandbox;
}

export function indicateIncompleteLiveCoverage(snapshot, result) {
  if (snapshot.sourceMode !== 'LIVE_FORGE_CLOUD') return result;
  return {
    ...result,
    status: 'FAIL',
    waivable: false,
    issues: [...result.issues, {
      code: 'LIVE_COVERAGE_INCOMPLETE', severity: 'BLOCKER', waivable: false,
      owner: 'Engineering',
      summary: 'Live evidence collection is incomplete; this check cannot establish a passing result.',
      remediation: 'Complete and verify the missing evidence integrations before relying on this result.'
    }]
  };
}

async function resolveSnapshotAndWaivers(changeKey, store = defaultSandbox, viewer = null) {
  // This entrypoint is the local simulator. Live Forge handlers use the
  // dedicated forge-entry module and never fall back to these fixtures.
  store = localStore(store);
  const snapshot = store.getSnapshot(changeKey);
  if (!snapshot) {
    throw new Error(`Change Request "${changeKey}" not found in sandbox. Available: ${store.listChangeKeys().join(', ')}`);
  }
  if (viewer) snapshot.viewer = viewer;
  return { snapshot, waivers: store.getWaivers(changeKey) };
}

export async function verifyChangeReadinessAction(payload, store = defaultSandbox) {
  const changeKey = payload?.changeKey || payload?.issueKey || 'CHG-402';
  const { snapshot, waivers } = await resolveSnapshotAndWaivers(changeKey, store, payload?.viewer || null);
  return evaluateChangeReadiness(snapshot, waivers);
}

export async function detectAdrContradictionsAction(payload, store = defaultSandbox) {
  const changeKey = payload?.changeKey || payload?.issueKey || 'CHG-402';
  const { snapshot } = await resolveSnapshotAndWaivers(changeKey, store, payload?.viewer || null);
  return {
    changeKey,
    sourceMode: snapshot.sourceMode,
    result: indicateIncompleteLiveCoverage(snapshot, evaluateAdrContradictions(snapshot))
  };
}

export async function inspectRollbackRunbookAction(payload, store = defaultSandbox) {
  const changeKey = payload?.changeKey || payload?.issueKey || 'CHG-402';
  const { snapshot } = await resolveSnapshotAndWaivers(changeKey, store, payload?.viewer || null);
  return {
    changeKey,
    sourceMode: snapshot.sourceMode,
    result: indicateIncompleteLiveCoverage(snapshot, evaluateRollbackRunbook(snapshot))
  };
}

export async function checkBlastRadiusCollisionsAction(payload, store = defaultSandbox) {
  const changeKey = payload?.changeKey || payload?.issueKey || 'CHG-402';
  const { snapshot } = await resolveSnapshotAndWaivers(changeKey, store, payload?.viewer || null);
  return {
    changeKey,
    sourceMode: snapshot.sourceMode,
    result: indicateIncompleteLiveCoverage(snapshot, evaluateBlastRadiusCollisions(snapshot))
  };
}

export async function exportAuditDossierAction(payload, store = defaultSandbox) {
  const changeKey = payload?.changeKey || payload?.issueKey || 'CHG-402';
  const format = (payload?.format || 'json').toLowerCase();
  const { snapshot, waivers } = await resolveSnapshotAndWaivers(changeKey, store, payload?.viewer || null);
  const evaluation = evaluateChangeReadiness(snapshot, waivers);
  const dossier = generateAuditDossier(snapshot, evaluation, waivers);
  const integrityCheck = verifyDossierIntegrity(dossier);

  if (format === 'markdown') {
    return {
      changeKey,
      format: 'markdown',
      digest: dossier.integrity.digest,
      isCryptographicSignature: false,
      integrityValid: integrityCheck.valid,
      markdown: renderDossierMarkdown(dossier)
    };
  }
  return {
    changeKey,
    format: 'json',
    isCryptographicSignature: false,
    integrityValid: integrityCheck.valid,
    dossier
  };
}

/**
 * Validate waiver eligibility (waivable check + authorized role + non-self-waiver + valid expiry)
 * before persisting into store.
 */
export async function recordWaiverWithPolicyCheck(changeKey, waiverPayload, store = defaultSandbox) {
  const { snapshot, waivers } = await resolveSnapshotAndWaivers(changeKey, store);
  if (snapshot.sourceMode === 'LIVE_FORGE_CLOUD') {
    const err = new Error('Live waiver storage and authorization are not implemented. No waiver was recorded.');
    err.statusCode = 501;
    throw err;
  }
  const evaluationBefore = evaluateChangeReadiness(snapshot, waivers);
  const targetCheck = evaluationBefore.checks.find((c) => c.id === waiverPayload?.checkId);

  if (!targetCheck) {
    const err = new Error(`Unknown checkId: ${waiverPayload?.checkId}`);
    err.statusCode = 400;
    throw err;
  }
  if (!targetCheck.waivable) {
    const err = new Error(
      `Check ${waiverPayload.checkId} is strictly NON-WAIVABLE under ChangeProof security/integrity/SoD policy.`
    );
    err.statusCode = 403;
    throw err;
  }

  const boundHeadCommits = {};
  for (const pr of snapshot.pullRequests || []) {
    if (pr.id && pr.headCommit) boundHeadCommits[pr.id] = pr.headCommit;
  }
  const candidate = {
    ...waiverPayload,
    createdAt: snapshot.referenceTime || new Date().toISOString(),
    expiresAt: waiverPayload.expiresAt || '2026-12-05T10:00:00Z',
    boundHeadCommits
  };
  const validation = validateWaiver(candidate, snapshot, snapshot.referenceTime || new Date().toISOString());
  if (!validation.valid) {
    const err = new Error(validation.reason);
    err.statusCode = validation.reason.includes('Separation of Duties') || validation.reason.includes('approverRole') ? 403 : 400;
    throw err;
  }

  const waiver = store.addWaiver(changeKey, {
    ...candidate,
    boundHeadCommits
  });
  const evaluation = await verifyChangeReadinessAction({ changeKey }, store);
  return { waiver, evaluation };
}

/**
 * Unified Resolver Handler (local dispatch; wrap with `@forge/resolver` when deploying to Forge Cloud).
 */
export async function resolverHandler(req, store = defaultSandbox) {
  const call = req?.call?.functionKey || req?.action || 'evaluateChange';
  const payload = req?.call?.payload || req?.payload || {};
  const changeKey = payload.changeKey || req?.context?.extension?.issue?.key || 'CHG-402';

  switch (call) {
    case 'listChanges':
      return {
        mode: store.mode,
        changes: store.listChangeSummaries()
      };
    case 'evaluateChange':
      return verifyChangeReadinessAction({ changeKey, viewer: payload.viewer || null }, store);
    case 'exportDossier':
      return exportAuditDossierAction({ changeKey, format: payload.format || 'json', viewer: payload.viewer || null }, store);
    case 'askAdvisor': {
      const evaluation = await verifyChangeReadinessAction({ changeKey, viewer: payload.viewer || null }, store);
      return runAdvisoryRovoSimulation(payload.question || 'Why is this change blocked?', evaluation);
    }
    case 'recordWaiver':
      return recordWaiverWithPolicyCheck(changeKey, payload, store);
    default:
      throw new Error(`Unknown resolver functionKey: ${call}`);
  }
}
