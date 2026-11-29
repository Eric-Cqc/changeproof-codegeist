import test from 'node:test';
import assert from 'node:assert/strict';
import { makeResolver } from '@forge/resolver';
import { createForgeService } from '../src/forge-service.js';
import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';

const makeSnapshot = (key) => {
  const snapshot = createSandboxStore().getSnapshot('CHG-425');
  snapshot.sourceMode = 'LIVE_FORGE_CLOUD';
  snapshot.changeRequest.key = key;
  snapshot.liveAdapterLimitations = ['Synthetic test adapter; no live evidence retrieved'];
  return snapshot;
};

test('Forge resolver envelope dispatches to read-only service and blocks incomplete live evidence', async () => {
  const seen = [];
  const service = createForgeService(async key => { seen.push(key); return makeSnapshot(key); });
  const resolver = makeResolver({ evaluateChange: ({payload}) => service.evaluate(payload), exportDossier: ({payload}) => service.dossier(payload) });
  const result = await resolver({ call: { functionKey: 'evaluateChange', payload: { changeKey: 'chg-425' } }, context: { accountId: 'fixture-user' } });
  assert.deepEqual(seen, ['CHG-425']);
  assert.equal(result.sourceMode, 'LIVE_FORGE_CLOUD');
  assert.equal(result.verdict, 'BLOCKED');
  assert.equal(result.readinessScore, null);
  const doc = await resolver({ call: { functionKey: 'exportDossier', payload: { changeKey: 'CHG-425' } }, context: {} });
  assert.equal(doc.isCryptographicSignature, false);
});

test('Forge service rejects invalid keys and never silently falls back to simulation', async () => {
  let calls = 0;
  const service = createForgeService(async () => { calls++; return createSandboxStore().getSnapshot('CHG-425'); });
  await assert.rejects(service.evaluate({changeKey: '../../private'}), /valid Jira issue key/);
  assert.equal(calls, 0);
  await assert.rejects(service.evaluate({changeKey: 'CHG-425'}), /could not be verified/);
  assert.equal(calls, 1);
});

test('missing evidence never appears as an individual live PASS', async () => {
  const service = createForgeService(async key => ({ sourceMode: 'LIVE_FORGE_CLOUD', changeRequest: { key }, liveAdapterLimitations: ['missing sources'] }));
  const result = await service.evaluate({ changeKey: 'CHG-425' });
  assert.equal(result.verdict, 'BLOCKED');
  assert.equal(result.readinessScore, null);
  assert.ok(result.checks.length > 0);
  assert.ok(result.checks.every(check => check.status === 'FAIL' && !check.waivable && check.issues.some(issue => issue.code === 'LIVE_COVERAGE_INCOMPLETE')));
});

test('resolver propagates access errors and has no create or waiver route', async () => {
  const service = createForgeService(async () => { throw new Error('Jira API returned 403'); });
  const resolver = makeResolver({ evaluateChange: ({ payload }) => service.evaluate(payload) });
  await assert.rejects(resolver({ call: { functionKey: 'evaluateChange', payload: { changeKey: 'CHG-425' } }, context: {} }), /403/);
  await assert.rejects(resolver({ call: { functionKey: 'recordWaiver', payload: { changeKey: 'CHG-425' } }, context: {} }));
});

test('repeated evaluations fetch again and do not reuse stale snapshot', async () => {
  let fetches = 0;
  const service = createForgeService(async key => {
    const snapshot = makeSnapshot(key);
    snapshot.changeRequest.summary = ++fetches === 1 ? 'Old' : 'Updated';
    return snapshot;
  });
  assert.equal((await service.evaluate({ changeKey: 'CHG-425' })).summary, 'Old');
  assert.equal((await service.evaluate({ changeKey: 'CHG-425' })).summary, 'Updated');
  assert.equal(fetches, 2);
});
