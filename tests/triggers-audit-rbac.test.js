import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as forgeEntry from '../src/forgeEntry.js';
import { createAuditTrail, verifyAuditChain } from '../src/core/audit-log.js';
import { handleProductEvent } from '../src/triggers/product-events.js';
import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';
import { verifyChangeReadinessAction } from '../src/index.js';
import { createWorkbenchServer } from '../server/workbench-server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Forge manifest declares product event triggers and exports onProductEventTrigger', async () => {
  const manifest = await fs.readFile(path.join(ROOT, 'manifest.yml'), 'utf8');
  assert.match(manifest, /trigger:/);
  assert.match(manifest, /avi:jira:updated:issue/);
  assert.match(manifest, /avi:confluence:updated:page/);
  assert.match(manifest, /handler:\s*forgeEntry\.onProductEventTrigger/);
  assert.equal(typeof forgeEntry.onProductEventTrigger, 'function');
});

test('hash-chained audit trail verifies cleanly and detects single-byte tamper or entry deletion', () => {
  const trail = createAuditTrail();
  trail.append({ eventType: 'EVAL', changeKey: 'CHG-402', outcome: 'BLOCKED', details: { score: 17 } });
  trail.append({ eventType: 'WAIVER_DENIED', changeKey: 'CHG-402', actor: 'alice', actorRole: 'Engineer', outcome: 'REJECTED_403' });
  assert.equal(trail.verify().valid, true);
  assert.equal(trail.verify().count, 2);

  // Tamper 1 field -> chain verification MUST fail
  const tampered = trail.list();
  tampered[0].outcome = 'READY_TO_SHIP';
  assert.equal(verifyAuditChain(tampered).valid, false);
  assert.equal(verifyAuditChain(tampered).brokenAt, 0);

  // Delete entry 0 -> sequence/prevHash MUST fail
  const deleted = trail.list().slice(1);
  assert.equal(verifyAuditChain(deleted).valid, false);
});

test('Forge avi:jira:updated:issue and avi:confluence:updated:page triggers re-evaluate impacted changes and write audit entries', async () => {
  const store = createSandboxStore();
  const auditTrail = createAuditTrail();

  const jiraRes = await handleProductEvent(
    { eventType: 'avi:jira:updated:issue', issue: { key: 'CHG-402' }, atlassianId: 'acct-sre-1' },
    { evaluateFn: (p) => verifyChangeReadinessAction(p, store), store, auditTrail }
  );
  assert.equal(jiraRes.handled, true);
  assert.deepEqual(jiraRes.impactedChanges, ['CHG-402']);
  assert.equal(jiraRes.evaluations[0].verdict, 'BLOCKED');

  // Confluence ADR edit automatically locates CHG-402 linked to ADR-14
  const snap402 = store.getSnapshot('CHG-402');
  const adrId = snap402.adrs[0].id;
  const confRes = await handleProductEvent(
    { eventType: 'avi:confluence:updated:page', content: { id: adrId }, atlassianId: 'acct-arch-2' },
    { evaluateFn: (p) => verifyChangeReadinessAction(p, store), store, auditTrail }
  );
  assert.equal(confRes.handled, true);
  assert.ok(confRes.impactedChanges.includes('CHG-402'));
  assert.equal(auditTrail.verify().valid, true);
  assert.equal(auditTrail.list('CHG-402').length, 2);
});

test('HTTP workbench exposes /api/triggers/simulate, tamper-evident /api/audit-log, and /api/differentiation', async () => {
  const { server } = createWorkbenchServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    // 1. Trigger Jira update event
    const trig = await fetch(`${baseUrl}/api/triggers/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'avi:jira:updated:issue', issue: { key: 'CHG-402' } })
    });
    assert.equal(trig.status, 200);
    const trigJson = await trig.json();
    assert.equal(trigJson.handled, true);
    assert.equal(trigJson.chainIntegrity.valid, true);

    // 2. Denied waiver is also recorded in hash-chained audit trail
    const denied = await fetch(`${baseUrl}/api/changes/CHG-402/waivers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ checkId: 'ADR_POLICY_CONTRADICTION', approver: 'bob@acme.example', approverRole: 'CAB Chair', justification: 'try' })
    });
    assert.equal(denied.status, 403);

    const logRes = await fetch(`${baseUrl}/api/audit-log?changeKey=CHG-402`);
    assert.equal(logRes.status, 200);
    const logData = await logRes.json();
    assert.equal(logData.chainIntegrity.valid, true);
    assert.equal(logData.entries.length, 2);
    assert.equal(logData.entries[1].eventType, 'WAIVER_DENIED');

    // 3. Differentiation matrix endpoint
    const diffRes = await fetch(`${baseUrl}/api/differentiation`);
    assert.equal(diffRes.status, 200);
    const diffData = await diffRes.json();
    assert.ok(diffData.comparison.length >= 5);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
