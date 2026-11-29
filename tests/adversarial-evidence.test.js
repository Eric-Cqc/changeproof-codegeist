import test from 'node:test';
import assert from 'node:assert/strict';
import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';
import { evaluateChangeReadiness } from '../src/core/evaluator.js';
const fresh = () => createSandboxStore().getSnapshot('CHG-425');
const codes = result => result.checks.flatMap(check => check.issues.map(issue => issue.code));

test('approval without commit binding or usable timestamps does not prove current review', () => {
  const s = fresh(); delete s.pullRequests[0].approvals[0].approvedAt;
  const result = evaluateChangeReadiness(s);
  assert.equal(result.verdict, 'BLOCKED');
  assert.ok(codes(result).includes('SOD_NO_INDEPENDENT_APPROVER'));
});
test('synthetic unreadable ADR or runbook is denied and blocked', () => {
  for (const kind of ['adr','runbook']) {
    const s = fresh(); if (kind === 'adr') s.adrs[0].accessDenied = true; else s.rollbackRunbook.accessDenied = true;
    const result=evaluateChangeReadiness(s);
    assert.equal(result.verdict,'BLOCKED'); assert.ok(codes(result).includes('EVIDENCE_ACCESS_DENIED'));
  }
});
test('old review and expanded service scope are caught with explicit facts', () => {
  const s = fresh(); s.pullRequests[0].lastCommitAt='2026-11-28T06:00:00Z';
  s.pullRequests[0].touchedServices.push('new-service');
  const result=evaluateChangeReadiness(s);
  assert.equal(result.verdict,'BLOCKED'); assert.ok(codes(result).includes('POST_APPROVAL_COMMIT_DRIFT'));
  assert.ok(codes(result).some(code => /SCOPE|SERVICE/.test(code)));
});
test('stale rollback and schema mismatch are identified with explicit fields', () => {
  const s=fresh(); s.rollbackRunbook.lastVerifiedAt='2020-01-01T00:00:00Z';
  s.rollbackRunbook.verifiedSchemaVersion='v1'; s.environmentState={schemaVersion:'v2'};
  const result=evaluateChangeReadiness(s);
  assert.equal(result.verdict,'BLOCKED'); assert.ok(codes(result).includes('STALE_ROLLBACK_RUNBOOK')); assert.ok(codes(result).includes('RUNBOOK_SCHEMA_VERSION_DRIFT'));
});
