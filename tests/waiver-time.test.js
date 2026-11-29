import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWaiver } from '../src/core/evaluator.js';

test('a waiver cannot be active without trustworthy ordered times', () => {
  const waiver = { checkId: 'test', approver: 'reviewer', approverRole: 'CAB Chair',
    justification: 'synthetic', createdAt: '2026-11-28T00:00:00Z', expiresAt: '2026-12-10T00:00:00Z' };
  const snapshot = { changeRequest: { owner: 'author' }, pullRequests: [] };
  const now = '2026-11-29T00:00:00Z';
  assert.equal(validateWaiver(waiver, snapshot, now).valid, true);
  assert.equal(validateWaiver(waiver, snapshot, 'invalid').valid, false);
  assert.equal(validateWaiver({ ...waiver, createdAt: 'invalid' }, snapshot, now).valid, false);
  assert.equal(validateWaiver({ ...waiver, createdAt: '2026-11-30T00:00:00Z' }, snapshot, now).valid, false);
  assert.equal(validateWaiver({ ...waiver, expiresAt: '2026-11-29T00:00:00Z' }, snapshot, now).valid, false);
});

test('waiver covers precisely the present PRs at their current heads', () => {
  const waiver = { checkId: 'test', approver: 'reviewer', approverRole: 'CAB Chair',
    justification: 'synthetic', createdAt: '2026-11-28T00:00:00Z', expiresAt: '2026-12-10T00:00:00Z',
    boundHeadCommits: { PR1: 'a' } };
  const snapshot = { changeRequest: { owner: 'author' }, pullRequests: [{ id: 'PR1', headCommit: 'a' }] };
  const now = '2026-11-29T00:00:00Z';
  assert.equal(validateWaiver(waiver, snapshot, now).valid, true);
  assert.equal(validateWaiver({ ...waiver, boundHeadCommits: {} }, snapshot, now).valid, false);
  assert.equal(validateWaiver(waiver, { ...snapshot, pullRequests: [{ id: 'PR1', headCommit: 'b' }] }, now).valid, false);
  assert.equal(validateWaiver(waiver, { ...snapshot, pullRequests: [...snapshot.pullRequests, { id: 'PR2', headCommit: 'c' }] }, now).valid, false);
  assert.equal(validateWaiver(waiver, { ...snapshot, pullRequests: [] }, now).valid, false);
});
