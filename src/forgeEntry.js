import { makeResolver } from '@forge/resolver';
import {
  fetchLiveForgeSnapshot,
  fetchLiveProjectIssues,
  fetchLiveConfluencePage
} from './adapters/forge-live.js';
import { createForgeService } from './forge-service.js';
import { handleProductEvent } from './triggers/product-events.js';
import {
  appendForgeAuditEntry,
  getForgeAuditChain,
  recordConfluenceLinkMap,
  lookupLinkedChangesForConfluencePage
} from './forge-storage-audit.js';

const live = createForgeService(fetchLiveForgeSnapshot);
const appAuthLive = createForgeService((key) => fetchLiveForgeSnapshot(key, null, { useAppAuth: true }));

function extractConfluenceIdsFromEvaluation(evaluation) {
  const nodes = evaluation?.lineageGraph?.nodes || [];
  return nodes
    .filter((n) => n && typeof n.id === 'string' && /^CONF-\d+$/i.test(n.id))
    .map((n) => n.id);
}

export const resolverHandler = makeResolver({
  evaluateChange: async ({ payload, context }) => {
    const result = await live.evaluate(payload);
    try {
      const confIds = extractConfluenceIdsFromEvaluation(result);
      await recordConfluenceLinkMap(result.changeKey, confIds);
      const concreteIssues = (result.checks || [])
        .flatMap((c) => c.issues || [])
        .filter((i) => i.code !== 'LIVE_COVERAGE_INCOMPLETE').length;
      const audit = await appendForgeAuditEntry({
        eventType: 'LIVE_EVALUATION',
        changeKey: result.changeKey,
        actor: context?.accountId || 'jira-user',
        actorRole: 'atlassian-user',
        outcome: result.verdict,
        details: {
          sourceMode: result.sourceMode,
          concreteFindings: concreteIssues,
          confluenceArtifacts: confIds.length
        }
      });
      return { ...result, auditChainSummary: audit.verification };
    } catch {
      return result;
    }
  },
  exportDossier: async ({ payload, context }) => {
    const jsonRes = await live.dossier({ ...payload, format: 'json' });
    const mdRes = await live.dossier({ ...payload, format: 'markdown' });
    try {
      await appendForgeAuditEntry({
        eventType: 'DOSSIER_EXPORT',
        changeKey: jsonRes.changeKey,
        actor: context?.accountId || 'jira-user',
        actorRole: 'atlassian-user',
        outcome: 'EXPORTED',
        details: {
          checksumSha256: jsonRes.dossier?.integrity?.sha256 || null
        }
      });
    } catch {
      // Non-blocking audit persistence
    }
    if (payload?.format === 'markdown') {
      return {
        ...mdRes,
        sha256: jsonRes.dossier?.integrity?.sha256 || null
      };
    }
    return {
      ...jsonRes,
      markdown: mdRes.markdown,
      sha256: jsonRes.dossier?.integrity?.sha256 || null
    };
  },
  listProjectIssues: async ({ payload }) => {
    const issues = await fetchLiveProjectIssues(payload?.projectKey || null);
    return { issues };
  },
  inspectConfluencePage: async ({ payload }) => {
    const page = await fetchLiveConfluencePage(payload?.contentId);
    const indexedKeys = await lookupLinkedChangesForConfluencePage(page.id);
    const linkedChangeKeys = [...new Set([...indexedKeys, ...(page.referencedIssueKeys || [])])];
    return { ...page, linkedChangeKeys };
  },
  getAuditChain: async ({ payload }) => {
    return getForgeAuditChain(payload?.changeKey || null);
  }
});

export const onProductEventTrigger = async (event) => {
  const eventType = event?.eventType || '';
  let enrichedEvent = event;
  if (eventType === 'avi:confluence:updated:page') {
    const pageId = event?.content?.id || event?.pageId;
    if (pageId && !event?.linkedChangeKeys?.length) {
      const linked = await lookupLinkedChangesForConfluencePage(pageId);
      enrichedEvent = { ...event, linkedChangeKeys: linked };
    }
  }

  try {
    const triggerRes = await handleProductEvent(enrichedEvent, {
      evaluateFn: (p) => appAuthLive.evaluate(p)
    });
    const keys = triggerRes.impactedChanges?.length
      ? triggerRes.impactedChanges
      : [event?.issue?.key || `CONF-${event?.content?.id || 'UNKNOWN'}`];
    for (const key of keys) {
      const ev = (triggerRes.evaluations || []).find((x) => x.changeKey === key);
      await appendForgeAuditEntry({
        eventType: `FORGE_TRIGGER:${eventType || 'UNKNOWN'}`,
        changeKey: key,
        actor: event?.atlassianId || 'atlassian-forge-trigger',
        actorRole: 'forge-product-event',
        outcome: ev?.verdict || 'RE_EVALUATED',
        details: {
          pageId: event?.content?.id || null,
          issueKey: event?.issue?.key || null,
          failedChecks: ev?.failedChecks ?? null
        }
      });
    }
    return triggerRes;
  } catch (err) {
    const fallbackKey = event?.issue?.key || `CONF-${event?.content?.id || 'EVENT'}`;
    await appendForgeAuditEntry({
      eventType: `FORGE_TRIGGER:${eventType || 'UNKNOWN'}`,
      changeKey: fallbackKey,
      actor: event?.atlassianId || 'atlassian-forge-trigger',
      actorRole: 'forge-product-event',
      outcome: 'FAIL_CLOSED_TRIGGER',
      details: { reason: String(err?.message || err).slice(0, 180) }
    });
    return { handled: true, eventType, failClosed: true, reason: String(err?.message || err) };
  }
};

export const verifyChangeReadinessAction = (payload) => live.evaluate(payload);
export const detectAdrContradictionsAction = (payload) => live.adr(payload);
export const inspectRollbackRunbookAction = (payload) => live.rollback(payload);
export const checkBlastRadiusCollisionsAction = (payload) => live.collisions(payload);
export const exportAuditDossierAction = (payload) => live.dossier(payload);
