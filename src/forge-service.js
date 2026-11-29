/** Read-only Forge service. The caller's Atlassian permissions apply to each fetch. */
import { evaluateChangeReadiness, evaluateAdrContradictions, evaluateRollbackRunbook, evaluateBlastRadiusCollisions } from './core/evaluator.js';
import { generateAuditDossier, renderDossierMarkdown } from './core/dossier.js';
import { indicateIncompleteLiveCoverage } from './index.js';

export function createForgeService(fetchSnapshot) {
  async function load(payload) {
    const key = String(payload?.changeKey || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{0,31}-[1-9][0-9]{0,11}$/.test(key)) throw new Error('Enter a valid Jira issue key, such as CHG-123.');
    const snapshot = await fetchSnapshot(key);
    // Do not allow a failed or injected adapter to fall back to simulator or claim completeness.
    if (!snapshot || snapshot.sourceMode !== 'LIVE_FORGE_CLOUD' || snapshot.changeRequest?.key !== key) throw new Error('Live issue could not be verified.');
    return snapshot;
  }
  return {
    async evaluate(payload) { return evaluateChangeReadiness(await load(payload)); },
    async adr(payload) { const s = await load(payload); return { changeKey: s.changeRequest.key, sourceMode: s.sourceMode, result: indicateIncompleteLiveCoverage(s, evaluateAdrContradictions(s)) }; },
    async rollback(payload) { const s = await load(payload); return { changeKey: s.changeRequest.key, sourceMode: s.sourceMode, result: indicateIncompleteLiveCoverage(s, evaluateRollbackRunbook(s)) }; },
    async collisions(payload) { const s = await load(payload); return { changeKey: s.changeRequest.key, sourceMode: s.sourceMode, result: indicateIncompleteLiveCoverage(s, evaluateBlastRadiusCollisions(s)) }; },
    async dossier(payload) {
      const s = await load(payload); const dossier = generateAuditDossier(s, evaluateChangeReadiness(s), []);
      return payload?.format === 'markdown' ? { changeKey: s.changeRequest.key, format: 'markdown', isCryptographicSignature: false, markdown: renderDossierMarkdown(dossier) } : { changeKey: s.changeRequest.key, format: 'json', isCryptographicSignature: false, dossier };
    }
  };
}
