import test from 'node:test';
import assert from 'node:assert/strict';
import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';
import { evaluateChangeReadiness } from '../src/core/evaluator.js';
import { verifyChangeReadinessAction, detectAdrContradictionsAction, inspectRollbackRunbookAction, checkBlastRadiusCollisionsAction, exportAuditDossierAction } from '../src/index.js';

test('partial live evidence cannot produce a ready verdict or a numerical readiness score', () => {
  const snapshot = createSandboxStore().getSnapshot('CHG-425');
  snapshot.sourceMode = 'LIVE_FORGE_CLOUD';
  snapshot.liveAdapterLimitations = ['PRs, approvals and incident data have not been retrieved'];
  snapshot.pullRequests = [];
  snapshot.recentIncidents = [];
  const result = evaluateChangeReadiness(snapshot);
  assert.equal(result.verdict, 'BLOCKED');
  assert.equal(result.readinessScore, null);
  const coverage = result.checks.find(c => c.id === 'LIVE_EVIDENCE_COVERAGE');
  assert.equal(coverage.status, 'FAIL');
  assert.equal(coverage.waivable, false);
  assert.equal(coverage.issues[0].code, 'LIVE_COVERAGE_INCOMPLETE');
});

test('Forge-style second context argument is not mistaken for a sandbox store', async () => {
  const context = { cloudId: 'example-cloud', accountId: 'example-user' };
  for (const action of [verifyChangeReadinessAction, detectAdrContradictionsAction, inspectRollbackRunbookAction, checkBlastRadiusCollisionsAction, exportAuditDossierAction]) {
    const result = await action({ changeKey: 'CHG-425' }, context);
    assert.equal(result.changeKey, 'CHG-425');
  }
});
