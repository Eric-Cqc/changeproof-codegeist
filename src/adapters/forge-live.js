/**
 * Atlassian Forge Live Cloud Adapter (Partial Skeleton — UNTESTED Against Live Atlassian Cloud)
 *
 * TRANSPARENCY & INTEGRATION GAP NOTICE:
 * 1. This adapter has NOT been executed against a live Atlassian Cloud site (requires
 *    `@forge/cli`, `forge login`, `forge register`, `forge deploy`, and real OAuth scopes).
 * 2. Current live fetch coverage is PARTIAL:
 *    - Implemented (untested): Jira issue + remote links (`asUser().requestJira`),
 *      Confluence page body (`asUser().requestConfluence`), fail-closed handling on 401/403.
 *    - NOT YET IMPLEMENTED for live Cloud:
 *      * Bitbucket PR diffs, changed files, commit SHAs, and per-reviewer approvals
 *      * Structured ADR invariant extraction from Confluence storage XHTML
 *      * Live JSM active incidents, service dependency graph (Assets/Compass), and concurrent changes
 *      * Verified Teamwork Graph GraphQL query schema (must be validated in target site's TWG GraphQL explorer)
 *      * Persistent `@forge/kvs` waiver storage and `@forge/resolver` / `@forge/bridge` Custom UI wiring
 *
 * When invoked outside Forge Cloud, `isForgeRuntimeAvailable()` returns false and the
 * entrypoint routes to `simulated-sandbox.js` (`SIMULATED_ATLASSIAN_SANDBOX`).
 */

let cachedForgeApi = null;

async function loadForgeApi() {
  if (cachedForgeApi !== null) return cachedForgeApi;
  try {
    cachedForgeApi = await import('@forge/api');
    return cachedForgeApi;
  } catch {
    cachedForgeApi = false;
    return false;
  }
}

export async function isForgeRuntimeAvailable() {
  const mod = await loadForgeApi();
  return Boolean(mod && mod.default && typeof mod.default.asUser === 'function');
}

/**
 * Placeholder Teamwork Graph GraphQL template.
 * UNVERIFIED against live Atlassian Cloud schema — validate exact root fields
 * against `https://<your-site>.atlassian.net/gateway/api/graphql/twg` once deployed.
 */
export const TEAMWORK_GRAPH_CONTEXT_QUERY_TEMPLATE = `
  query ChangeProofLinkedContextTemplate($first: Int!) {
    atlassianUserAssignedJiraWorkItems(first: $first) {
      edges {
        node {
          id
          key
          title
          status { name }
        }
      }
    }
  }
`;

function parseDeclaredServicesFromStorage(storageHtml = '') {
  const match = String(storageHtml).match(/Covered\s+Services\s*:\s*([^<\n]+)/i);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Assemble a partial ChangeContextSnapshot from live Atlassian Cloud APIs.
 * Fails closed on 401/403 responses from linked Confluence pages instead of silently dropping them.
 */
export async function fetchLiveForgeSnapshot(changeKey, injectedApi = null) {
  const forgeApi = injectedApi || await loadForgeApi();
  if (!forgeApi) {
    throw new Error(
      'LIVE_FORGE_UNAVAILABLE: @forge/api is not installed or not executing inside Atlassian Forge Cloud. Run in local sandbox mode or deploy via Forge CLI.'
    );
  }

  const api = forgeApi.default;
  const { route } = forgeApi;

  // 1. Fetch JSM / Jira Change Request as the calling user (respects Jira permissions)
  const issueRes = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${changeKey}?expand=renderedFields,changelog`, {
      headers: { Accept: 'application/json' }
    });

  if (!issueRes.ok) {
    throw new Error(`Jira API returned ${issueRes.status} for ${changeKey}`);
  }
  const issueData = await issueRes.json();

  // 2. Fetch remote links (Confluence ADRs / Runbooks / PR links)
  const linksRes = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${changeKey}/remotelink`, {
      headers: { Accept: 'application/json' }
    });
  if (!linksRes.ok) throw new Error(`Jira remote links API returned ${linksRes.status} for ${changeKey}`);
  const remoteLinks = await linksRes.json();
  if (!Array.isArray(remoteLinks)) throw new Error('Jira remote links response is invalid.');

  // 3. Query Teamwork Graph API as the calling user (unverified preview query; degrades cleanly)
  let teamworkGraphContext = null;
  if (typeof api.asUser().requestTeamworkGraph === 'function') {
    try {
      const twgRes = await api
        .asUser()
        .requestTeamworkGraph(TEAMWORK_GRAPH_CONTEXT_QUERY_TEMPLATE, { first: 10 });
      if (twgRes.ok) {
        teamworkGraphContext = await twgRes.json();
      }
    } catch {
      teamworkGraphContext = null;
    }
  }

  // 4. Fetch linked Confluence pages via REST v2 — FAIL CLOSED on 401/403!
  const confluencePages = [];
  const accessDeniedPages = [];
  for (const link of remoteLinks) {
    const url = link?.object?.url || '';
    const titleHint = link?.object?.title || '';
    const pageMatch = url.match(/\/pages\/(\d+)/);
    if (!pageMatch) continue;
    const pageId = pageMatch[1];
    const pageRes = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, {
        headers: { Accept: 'application/json' }
      });
    if (pageRes.status === 401 || pageRes.status === 403) {
      accessDeniedPages.push({ id: `CONF-${pageId}`, titleHint, accessDenied: true });
      continue;
    }
    if (pageRes.ok) {
      confluencePages.push(await pageRes.json());
    } else {
      throw new Error(`Confluence page API returned ${pageRes.status} for page ${pageId}`);
    }
  }

  const fields = issueData.fields || {};
  const labels = fields.labels || [];
  const targetServices = labels
    .filter((l) => l.startsWith('service:'))
    .map((l) => l.replace(/^service:/, ''));

  const adrs = [
    ...confluencePages
      .filter((p) => /adr|policy|rfc/i.test(p.title || ''))
      .map((p) => ({
        id: `CONF-${p.id}`,
        title: p.title,
        version: p.version?.number || 1,
        status: /superseded|draft/i.test(p.title || '') ? 'DRAFT' : 'APPROVED',
        updatedAt: p.version?.createdAt || new Date().toISOString(),
        invariants: []
      })),
    ...accessDeniedPages
      .filter((p) => !/rollback|runbook/i.test(p.titleHint))
      .map((p) => ({ id: p.id, accessDenied: true }))
  ];

  const deniedRunbook = accessDeniedPages.find((p) => /rollback|runbook/i.test(p.titleHint));
  const runbookPage = confluencePages.find((p) => /rollback|runbook/i.test(p.title || ''));
  const rollbackRunbook = deniedRunbook
    ? { id: deniedRunbook.id, accessDenied: true }
    : runbookPage
    ? {
        id: `CONF-${runbookPage.id}`,
        title: runbookPage.title,
        version: runbookPage.version?.number || 1,
        // A page edit timestamp is not proof of a rollback dry run.
        lastVerifiedAt: null,
        coveredServices: parseDeclaredServicesFromStorage(runbookPage.body?.storage?.value || ''),
        // A code macro or keyword is not proof of an executable procedure or probe.
        hasExecutableSteps: null,
        hasVerificationProbe: null
      }
    : null;

  return {
    sourceMode: 'LIVE_FORGE_CLOUD',
    referenceTime: new Date().toISOString(),
    teamworkGraphAttached: Boolean(teamworkGraphContext),
    liveAdapterLimitations: [
      'Live Bitbucket PR diffs, commit SHAs, and per-reviewer approvals are NOT yet fetched by forge-live.js.',
      'Live Confluence ADR machine-checkable invariants are NOT yet parsed from XHTML storage format.',
      'Live JSM Incidents, Assets/Compass service dependencies, and concurrent Change windows are NOT yet queried.'
    ],
    changeRequest: {
      key: issueData.key,
      summary: fields.summary || '',
      status: fields.status?.name || 'Unknown',
      serviceTier: labels.includes('tier-0')
        ? 'Tier-0'
        : labels.includes('tier-1')
        ? 'Tier-1'
        : 'Unknown',
      owner: fields.assignee?.emailAddress || fields.assignee?.displayName || 'unassigned',
      targetServices,
      canaryRolloutConfigured: labels.includes('canary-enabled'),
      // Creation/update times are not a planned change window.
      windowStart: null,
      windowEnd: null,
      updatedAt: fields.updated,
      description: typeof fields.description === 'string' ? fields.description : JSON.stringify(fields.description || ''),
      rollbackSummary: fields.customfield_rollback || '',
      comments: (fields.comment?.comments || []).map((c) => ({
        author: c.author?.displayName || 'unknown',
        createdAt: c.created,
        body: typeof c.body === 'string' ? c.body : JSON.stringify(c.body || '')
      }))
    },
    serviceDependencies: {},
    adrs,
    rollbackRunbook,
    jiraIssues: (fields.issuelinks || [])
      .map((l) => l.outwardIssue || l.inwardIssue)
      .filter(Boolean)
      .map((linked) => ({
        key: linked.key,
        summary: linked.fields?.summary || '',
        status: linked.fields?.status?.name || 'Unknown'
      })),
    pullRequests: [],
    recentIncidents: [],
    concurrentChanges: []
  };
}
