import test from 'node:test';
import assert from 'node:assert/strict';
import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';
import { evaluateChangeReadiness } from '../src/core/evaluator.js';

test('CHG-402 detects ADR contradiction, ghost rollback, post-approval commit drift, and P1 blast-radius collision while filtering noisy calendar overlaps', () => {
  const store = createSandboxStore();
  const snapshot = store.getSnapshot('CHG-402');
  const result = evaluateChangeReadiness(snapshot);

  assert.equal(result.verdict, 'BLOCKED');
  assert.ok(result.counts.failed >= 4, `Expected >=4 failed checks, got ${result.counts.failed}`);
  assert.ok(result.counts.nonWaivableFailed >= 2, 'Expected non-waivable security-engineer & post-approval commit drift');

  const adrCheck = result.checks.find((c) => c.id === 'ADR_POLICY_CONTRADICTION');
  assert.equal(adrCheck.status, 'FAIL');
  assert.equal(adrCheck.waivable, false);
  assert.ok(adrCheck.issues.some((i) => i.code === 'ADR_DIFF_CONTRADICTION' && i.anchor?.artifactId === 'ADR-014'));
  assert.ok(adrCheck.issues.some((i) => i.code === 'MISSING_REQUIRED_ROLE_SIGNOFF'));

  const rollbackCheck = result.checks.find((c) => c.id === 'GHOST_ROLLBACK_VERIFICATION');
  assert.equal(rollbackCheck.status, 'FAIL');
  assert.ok(rollbackCheck.issues.some((i) => i.code === 'GHOST_ROLLBACK_PLACEHOLDER'));
  assert.ok(rollbackCheck.issues.some((i) => i.code === 'STALE_ROLLBACK_RUNBOOK'));
  assert.ok(rollbackCheck.issues.some((i) => i.code === 'RUNBOOK_SERVICE_MISMATCH'));

  const linkageCheck = result.checks.find((c) => c.id === 'SEMANTIC_PR_JIRA_LINKAGE');
  assert.equal(linkageCheck.status, 'FAIL');
  assert.ok(linkageCheck.issues.some((i) => i.code === 'POST_APPROVAL_COMMIT_DRIFT'));

  const blastCheck = result.checks.find((c) => c.id === 'BLAST_RADIUS_INCIDENT_COLLISION');
  assert.equal(blastCheck.status, 'FAIL');
  assert.ok(blastCheck.issues.some((i) => i.code === 'ACTIVE_HIGH_SEV_INCIDENT' && i.anchor?.artifactId === 'INC-908'));
  assert.deepEqual(blastCheck.metadata.filteredNoisyCalendarOverlaps, ['CHG-405']);
});

test('CHG-425 clean baseline passes all 6 checks with 100/100 READY_TO_SHIP', () => {
  const store = createSandboxStore();
  const snapshot = store.getSnapshot('CHG-425');
  const result = evaluateChangeReadiness(snapshot);

  assert.equal(result.verdict, 'READY_TO_SHIP');
  assert.equal(result.readinessScore, 100);
  assert.equal(result.counts.failed, 0);
  assert.equal(result.counts.passed, 6);
});

test('CHG-419 transitions from BLOCKED to READY_WITH_WAIVERS only when valid non-expired waivers are recorded', () => {
  const store = createSandboxStore();
  const snapshot = store.getSnapshot('CHG-419');

  const initial = evaluateChangeReadiness(snapshot);
  assert.equal(initial.verdict, 'BLOCKED');
  assert.equal(initial.counts.nonWaivableFailed, 0);
  assert.equal(initial.counts.failed, 2); // ADR canary + stale rollback runbook

  // Expired waiver must be ignored
  const expiredWaiver = [
    {
      id: 'WVR-EXP',
      checkId: 'GHOST_ROLLBACK_VERIFICATION',
      approver: 'sarah.lin@acme-fintech.example',
      approverRole: 'CAB Chair',
      justification: 'Expired waiver',
      expiresAt: '2026-11-27T00:00:00Z'
    }
  ];
  const withExpired = evaluateChangeReadiness(snapshot, expiredWaiver);
  assert.equal(withExpired.verdict, 'BLOCKED');
  assert.equal(withExpired.counts.waived, 0);

  // Active time-bound waivers on both waivable checks
  store.addWaiver('CHG-419', {
    checkId: 'ADR_POLICY_CONTRADICTION',
    approver: 'sarah.lin@acme-fintech.example',
    approverRole: 'CAB Chair',
    justification: 'Config-only Redis TTL change monitored live by SRE.',
    boundHeadCommits: Object.fromEntries(snapshot.pullRequests.map((pr) => [pr.id, pr.headCommit])),
    expiresAt: '2026-12-02T10:00:00Z'
  });
  store.addWaiver('CHG-419', {
    checkId: 'GHOST_ROLLBACK_VERIFICATION',
    approver: 'sarah.lin@acme-fintech.example',
    approverRole: 'Principal SRE',
    justification: 'Helm rollback dry-run verified in staging; runbook update scheduled.',
    boundHeadCommits: Object.fromEntries(snapshot.pullRequests.map((pr) => [pr.id, pr.headCommit])),
    expiresAt: '2026-12-02T10:00:00Z'
  });

  const waivedResult = evaluateChangeReadiness(snapshot, store.getWaivers('CHG-419'));
  assert.equal(waivedResult.verdict, 'READY_WITH_WAIVERS');
  assert.equal(waivedResult.counts.failed, 0);
  assert.equal(waivedResult.counts.waived, 2);
});

test('Separation of Duties (author self-approving own PR) is strictly NON-WAIVABLE', () => {
  const store = createSandboxStore();
  const snapshot = store.getSnapshot('CHG-425');
  snapshot.pullRequests[0].approvals = [
    {
      reviewer: snapshot.pullRequests[0].author,
      role: 'security-engineer',
      state: 'APPROVED',
      approvedAt: '2026-11-27T16:15:00Z'
    }
  ];

  const attemptWaiver = [
    {
      id: 'WVR-ILLEGAL',
      checkId: 'CONTROL_ATTESTATION_SOD',
      approver: 'admin@example.com',
      approverRole: 'CAB Chair',
      justification: 'Try to bypass SoD',
      expiresAt: '2026-12-10T00:00:00Z'
    }
  ];

  const result = evaluateChangeReadiness(snapshot, attemptWaiver);
  assert.equal(result.verdict, 'BLOCKED');
  const sodCheck = result.checks.find((c) => c.id === 'CONTROL_ATTESTATION_SOD');
  assert.equal(sodCheck.status, 'FAIL');
  assert.equal(sodCheck.waivable, false);
  assert.equal(sodCheck.appliedWaiver, null);
});

test('Applying all remediations to CHG-402 transitions it cleanly to READY_TO_SHIP', () => {
  const store = createSandboxStore();
  store.applyScenarioMutation('CHG-402', 'FIX_ADR_AND_SECURITY_REVIEW');
  store.applyScenarioMutation('CHG-402', 'FIX_ROLLBACK_RUNBOOK');
  store.applyScenarioMutation('CHG-402', 'RESOLVE_ACTIVE_INCIDENT');

  const result = evaluateChangeReadiness(store.getSnapshot('CHG-402'));
  assert.equal(result.verdict, 'READY_TO_SHIP');
  assert.equal(result.readinessScore, 100);
  assert.equal(result.counts.failed, 0);
});
