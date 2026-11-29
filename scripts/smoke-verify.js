#!/usr/bin/env node
/**
 * End-to-End Smoke Verification Script
 * Prints deterministic summary across all 3 enterprise scenarios + SHA-256 dossier digest.
 */

import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';
import { verifyChangeReadinessAction, exportAuditDossierAction } from '../src/index.js';

const store = createSandboxStore();

for (const key of store.listChangeKeys()) {
  const ev = await verifyChangeReadinessAction({ changeKey: key }, store);
  const dos = await exportAuditDossierAction({ changeKey: key, format: 'json' }, store);
  console.log(
    `[SMOKE] ${key} | verdict=${ev.verdict} | score=${ev.readinessScore}/100 | failed=${ev.counts.failed} (nonWaivable=${ev.counts.nonWaivableFailed}) | dossierValid=${dos.integrityValid} | sha256=${dos.dossier.integrity.digest.slice(0, 16)}...`
  );
}
