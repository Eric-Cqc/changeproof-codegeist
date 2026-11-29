/**
 * Atlassian Forge Product Event Trigger Handler for ChangeProof
 *
 * Supports authentic Forge trigger payloads:
 * - `avi:jira:updated:issue`      -> re-evaluates the updated Change Request
 * - `avi:confluence:updated:page` -> finds linked Change Requests referencing that ADR/Runbook page
 *                                    and re-evaluates all impacted Change Requests
 */

const SUPPORTED_EVENTS = new Set([
  'avi:jira:updated:issue',
  'avi:confluence:updated:page'
]);

export function findImpactedChangesForConfluencePage(pageId, store) {
  const impacted = [];
  for (const key of store.listChangeKeys()) {
    const snap = store.getSnapshot(key);
    if (!snap) continue;
    const adrMatch = (snap.adrs || []).some((a) => String(a.id) === String(pageId) || String(a.pageId) === String(pageId));
    const rbMatch = snap.rollbackRunbook && (String(snap.rollbackRunbook.id) === String(pageId) || String(snap.rollbackRunbook.pageId) === String(pageId));
    if (adrMatch || rbMatch) impacted.push(key);
  }
  return impacted;
}

export async function handleProductEvent(event, { evaluateFn, store = null, auditTrail = null }) {
  const eventType = event?.eventType || '';
  if (!SUPPORTED_EVENTS.has(eventType)) {
    return {
      handled: false,
      eventType,
      reason: `Unsupported Forge product event type: ${eventType || '(empty)'}`,
      evaluations: []
    };
  }

  let targetKeys = [];
  if (eventType === 'avi:jira:updated:issue') {
    const key = event?.issue?.key || event?.changeKey;
    if (key) targetKeys = [key];
  } else if (eventType === 'avi:confluence:updated:page') {
    const pageId = event?.content?.id || event?.pageId;
    if (event?.linkedChangeKeys?.length) {
      targetKeys = [...event.linkedChangeKeys];
    } else if (store && pageId) {
      targetKeys = findImpactedChangesForConfluencePage(pageId, store);
    }
  }

  const evaluations = [];
  for (const changeKey of targetKeys) {
    const evaluation = await evaluateFn({ changeKey });
    evaluations.push({
      changeKey,
      verdict: evaluation.verdict,
      readinessScore: evaluation.readinessScore,
      failedChecks: evaluation.counts?.failed ?? null,
      nonWaivableFailures: evaluation.counts?.nonWaivableFailures ?? null
    });
    if (auditTrail) {
      auditTrail.append({
        eventType: `FORGE_TRIGGER:${eventType}`,
        changeKey,
        actor: event?.atlassianId || event?.actor || 'forge-product-event',
        actorRole: 'forge-trigger',
        outcome: evaluation.verdict,
        details: {
          sourceMode: evaluation.sourceMode,
          readinessScore: evaluation.readinessScore,
          failedChecks: evaluation.counts?.failed ?? null,
          nonWaivableFailures: evaluation.counts?.nonWaivableFailures ?? null,
          pageId: event?.content?.id || event?.pageId || null
        }
      });
    }
  }

  return {
    handled: true,
    eventType,
    impactedChanges: targetKeys,
    evaluations
  };
}
