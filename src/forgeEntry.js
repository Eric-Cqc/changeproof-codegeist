import { makeResolver } from '@forge/resolver';
import { fetchLiveForgeSnapshot } from './adapters/forge-live.js';
import { createForgeService } from './forge-service.js';
import { handleProductEvent } from './triggers/product-events.js';

const live = createForgeService(fetchLiveForgeSnapshot);
export const resolverHandler = makeResolver({
  evaluateChange: ({ payload }) => live.evaluate(payload),
  exportDossier: ({ payload }) => live.dossier(payload)
});
export const onProductEventTrigger = (event) => handleProductEvent(event, { evaluateFn: (p) => live.evaluate(p) });
export const verifyChangeReadinessAction = (payload) => live.evaluate(payload);
export const detectAdrContradictionsAction = (payload) => live.adr(payload);
export const inspectRollbackRunbookAction = (payload) => live.rollback(payload);
export const checkBlastRadiusCollisionsAction = (payload) => live.collisions(payload);
export const exportAuditDossierAction = (payload) => live.dossier(payload);
