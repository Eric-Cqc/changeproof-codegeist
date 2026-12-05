/**
 * Atlassian Forge Live Cloud Adapter
 *
 * Fetches live cross-product evidence directly from Atlassian Cloud APIs inside
 * Atlassian Forge (`@forge/api`):
 * - Jira issue fields, labels, comments, issue links, and remote links (`requestJira`)
 * - Linked Confluence ADR and Rollback Runbook pages (`requestConfluence`, fail-closed on 401/403)
 * - Project issue queue for Jira Project Page (`fetchLiveProjectIssues`)
 * - Live Confluence page inspection for Content Byline (`fetchLiveConfluencePage`)
 * - Optional Teamwork Graph query (`requestTeamworkGraph`, degrades cleanly)
 *
 * Fail-closed guarantee: until external Bitbucket PR diffs/approvals, structured ADR
 * invariants, and live JSM incident feeds are connected, live coverage remains honestly
 * flagged as incomplete so ChangeProof never rubber-stamps approval.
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

export function extractAdfPlainText(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(extractAdfPlainText).filter(Boolean).join('\n');
  if (typeof node === 'object') {
    const parts = [];
    if (typeof node.text === 'string') parts.push(node.text);
    if (Array.isArray(node.content)) {
      const sep = node.type === 'paragraph' || node.type === 'heading' ? '' : '\n';
      parts.push(node.content.map(extractAdfPlainText).filter(Boolean).join(sep));
    }
    return parts.filter(Boolean).join(' ').trim();
  }
  return String(node);
}

function parseDeclaredServicesFromStorage(storageHtml = '') {
  const plain = String(storageHtml).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const match = plain.match(/Covered\s+Services\s*:\s*([^;\n|]+)/i);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s.length <= 64);
}

function extractReferencedIssueKeys(text = '') {
  const matches = String(text).match(/\b[A-Z][A-Z0-9_]{1,15}-[1-9][0-9]{0,7}\b/g) || [];
  return [...new Set(matches)].slice(0, 10);
}

/**
 * Assemble a ChangeContextSnapshot from live Atlassian Cloud APIs.
 * Fails closed on 401/403 responses from linked Confluence pages instead of silently dropping them.
 */
export async function fetchLiveForgeSnapshot(changeKey, injectedApi = null, { useAppAuth = false } = {}) {
  const forgeApi = injectedApi || await loadForgeApi();
  if (!forgeApi) {
    throw new Error(
      'LIVE_FORGE_UNAVAILABLE: @forge/api is not installed or not executing inside Atlassian Forge Cloud. Run in local sandbox mode or deploy via Forge CLI.'
    );
  }

  const api = forgeApi.default;
  const { route } = forgeApi;
  const client = useAppAuth && typeof api.asApp === 'function' ? api.asApp() : api.asUser();

  // 1. Fetch JSM / Jira Change Request (respects Jira permissions)
  const issueRes = await client.requestJira(route`/rest/api/3/issue/${changeKey}?expand=renderedFields,changelog`, {
    headers: { Accept: 'application/json' }
  });

  if (!issueRes.ok) {
    throw new Error(`Jira API returned ${issueRes.status} for ${changeKey}`);
  }
  const issueData = await issueRes.json();

  // 2. Fetch remote links (Confluence ADRs / Runbooks / PR links)
  const linksRes = await client.requestJira(route`/rest/api/3/issue/${changeKey}/remotelink`, {
    headers: { Accept: 'application/json' }
  });
  if (!linksRes.ok) throw new Error(`Jira remote links API returned ${linksRes.status} for ${changeKey}`);
  const remoteLinks = await linksRes.json();
  if (!Array.isArray(remoteLinks)) throw new Error('Jira remote links response is invalid.');

  // 3. Query Teamwork Graph API as calling user (degrades cleanly if unavailable on site)
  let teamworkGraphContext = null;
  if (!useAppAuth && typeof client.requestTeamworkGraph === 'function') {
    try {
      const twgRes = await client.requestTeamworkGraph(TEAMWORK_GRAPH_CONTEXT_QUERY_TEMPLATE, { first: 10 });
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
  const seenPageIds = new Set();
  for (const link of remoteLinks) {
    const url = link?.object?.url || '';
    const titleHint = link?.object?.title || '';
    const pageMatch = url.match(/\/pages\/(\d+)/) || url.match(/[?&]pageId=(\d+)/);
    if (!pageMatch) continue;
    const pageId = pageMatch[1];
    if (seenPageIds.has(pageId)) continue;
    seenPageIds.add(pageId);
    const pageRes = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, {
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

  const descriptionText = extractAdfPlainText(fields.description);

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
      description: descriptionText,
      rollbackSummary: fields.customfield_rollback || '',
      comments: (fields.comment?.comments || []).map((c) => ({
        author: c.author?.displayName || 'unknown',
        createdAt: c.created,
        body: extractAdfPlainText(c.body)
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

/**
 * Fetch live Jira issues for the ChangeProof Control Center (`jira:projectPage`).
 */
export async function fetchLiveProjectIssues(projectKey = null, injectedApi = null) {
  const forgeApi = injectedApi || await loadForgeApi();
  if (!forgeApi) {
    throw new Error('LIVE_FORGE_UNAVAILABLE: @forge/api is unavailable outside Forge Cloud.');
  }
  const api = forgeApi.default;
  const { route } = forgeApi;
  const safeProj = projectKey && /^[A-Z][A-Z0-9_]{0,15}$/i.test(String(projectKey).trim())
    ? String(projectKey).trim().toUpperCase()
    : null;
  const jql = safeProj ? `project = ${safeProj} ORDER BY updated DESC` : 'ORDER BY updated DESC';
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=12&fields=summary,status,labels,updated,assignee,issuetype`, {
      headers: { Accept: 'application/json' }
    });
  if (!res.ok) {
    throw new Error(`Jira search API returned ${res.status}`);
  }
  const data = await res.json();
  const issues = Array.isArray(data?.issues) ? data.issues : [];
  return issues.map((it) => {
    const f = it.fields || {};
    const labels = Array.isArray(f.labels) ? f.labels : [];
    return {
      key: it.key,
      summary: f.summary || '',
      status: f.status?.name || 'Unknown',
      issueType: f.issuetype?.name || 'Issue',
      owner: f.assignee?.displayName || 'Unassigned',
      updatedAt: f.updated || null,
      labels,
      targetServices: labels.filter((l) => l.startsWith('service:')).map((l) => l.replace(/^service:/, ''))
    };
  });
}

/**
 * Inspect the live Confluence page hosting the ChangeProof Evidence Status byline (`confluence:contentBylineItem`).
 */
export async function fetchLiveConfluencePage(contentId, injectedApi = null) {
  const forgeApi = injectedApi || await loadForgeApi();
  if (!forgeApi) {
    throw new Error('LIVE_FORGE_UNAVAILABLE: @forge/api is unavailable outside Forge Cloud.');
  }
  const cleanId = String(contentId || '').trim();
  if (!/^\d+$/.test(cleanId)) {
    throw new Error('Valid numeric Confluence contentId is required.');
  }
  const api = forgeApi.default;
  const { route } = forgeApi;
  const res = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/pages/${cleanId}?body-format=storage`, {
      headers: { Accept: 'application/json' }
    });
  if (!res.ok) {
    throw new Error(`Confluence page API returned ${res.status} for page ${cleanId}`);
  }
  const page = await res.json();
  const title = page.title || '';
  const storageHtml = page.body?.storage?.value || '';
  const plainText = storageHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const role = /rollback|runbook/i.test(title)
    ? 'ROLLBACK_RUNBOOK'
    : /adr|policy|rfc/i.test(title)
    ? 'CONFLUENCE_ADR'
    : 'CONFLUENCE_PAGE';

  return {
    id: String(page.id || cleanId),
    pageKey: `CONF-${page.id || cleanId}`,
    title,
    version: page.version?.number || 1,
    updatedAt: page.version?.createdAt || null,
    role,
    coveredServices: parseDeclaredServicesFromStorage(storageHtml),
    referencedIssueKeys: extractReferencedIssueKeys(`${title} ${plainText}`),
    excerpt: plainText.slice(0, 260)
  };
}
