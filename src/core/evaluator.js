/**
 * ChangeProof Deterministic Verification Engine
 *
 * Evaluates a cross-product Atlassian context snapshot (JSM Change Request,
 * Jira issues, Confluence ADRs & Rollback Runbooks, Bitbucket PRs, Service
 * Dependencies, Environment State, Active/Recent Incidents, and Concurrent Changes)
 * using deterministic, evidence-anchored rules.
 *
 * ACCURATE SCOPE NOTICE:
 * - Deterministic rule checks eliminate LLM sampling variance for the coded rules,
 *   but accuracy still depends on completeness and freshness of upstream input data.
 * - This engine computes a read-only governance verdict and remediation evidence;
 *   it does NOT by itself lock external CI/CD pipelines unless an external deployment
 *   gate enforces its output.
 * - Certain security, commit-integrity, permission, and separation-of-duties checks
 *   are marked NON-WAIVABLE in policy evaluation.
 */

import { scanSnapshotForInjections } from './sanitizer.js';

export const ALLOWED_WAIVER_ROLES = Object.freeze([
  'CAB Chair',
  'Principal SRE',
  'VP Engineering',
  'Security Lead',
  'Change Manager'
]);

export const DEFAULT_POLICY_CONFIG = Object.freeze({
  rollbackFreshnessMaxDays: 90,
  incidentLookbackDays: 14,
  allowedJiraStatuses: ['Approved', 'Ready for Release', 'In Review', 'Done'],
  allowedWaiverRoles: ALLOWED_WAIVER_ROLES,
  placeholderRollbackPatterns: [
    /^(just\s+)?(git\s+)?revert(\s+the)?\s+(commit|pr|pull\s*request|merge|change|deployment)s?(\s+if\s+.*)?\.?$/i,
    /^see\s+(confluence|wiki|runbook|doc|docs)\.?$/i,
    /^(tbd|todo|n\/a(\s*[-:].*)?|none|standard rollback|same as last time|undo(\s+the)?\s+(change|changes|pr|deployment)|roll\s*back(\s+the)?\s+(deployment|release|pr|change)?(\s+if\s+.*)?)\.?$/i
  ],
  destructiveDdlPattern: /\b(DROP\s+COLUMN|DROP\s+TABLE|TRUNCATE\s+TABLE)\b/i,
  schemaRollbackSafeguardPattern: /\b(DUAL_WRITE_VERIFIED|BACKFILL_GUARD|pg_restore|mysqldump|snapshot\s+restore|point-in-time\s+recovery|pitr|restore\s+from\s+backup|restore-backup)\b/i
});

function daysBetween(isoEarlier, isoLater) {
  const a = Date.parse(isoEarlier);
  const b = Date.parse(isoLater);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

function windowsOverlap(startA, endA, startB, endB) {
  const sA = Date.parse(startA);
  const eA = Date.parse(endA);
  const sB = Date.parse(startB);
  const eB = Date.parse(endB);
  if ([sA, eA, sB, eB].some(Number.isNaN)) return false;
  return sA < eB && sB < eA;
}

function globToRegExp(glob) {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLE_STAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::DOUBLE_STAR::/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function matchesAnyGlob(filePath, globs = []) {
  return globs.some((g) => globToRegExp(g).test(filePath));
}

/**
 * Normalize an email or username identifier for SoD comparisons:
 * - trims whitespace and lowercases
 * - strips "+alias" suffixes on email local-parts (e.g. alice+admin@corp -> alice@corp)
 */
export function normalizeIdentity(value) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim().toLowerCase();
  const atIdx = trimmed.indexOf('@');
  if (atIdx > 0) {
    const local = trimmed.slice(0, atIdx).replace(/\+[^@]*$/, '');
    const domain = trimmed.slice(atIdx + 1);
    return `${local}@${domain}`;
  }
  return trimmed;
}

/**
 * Determine whether two actor records belong to the same underlying principal
 * (by normalized email/handle OR shared principalId / accountId).
 */
export function isSamePrincipal(actorA, actorB) {
  const idA = normalizeIdentity(actorA?.principalId || actorA?.accountId || '');
  const idB = normalizeIdentity(actorB?.principalId || actorB?.accountId || '');
  if (idA && idB && idA === idB) return true;

  const emailA = normalizeIdentity(actorA?.email || actorA?.name || '');
  const emailB = normalizeIdentity(actorB?.email || actorB?.name || '');
  if (emailA && emailB && emailA === emailB) return true;

  return false;
}

/**
 * Check whether the current viewer is permitted to inspect an artifact.
 * When `artifact.accessDenied` is true (e.g. Forge `asUser()` 403), returns false.
 * When `artifact.restrictedTo` is non-empty and `viewer` is supplied, viewer must
 * match by normalized email/principalId OR any role in `viewer.roles`.
 */
export function canViewerAccessArtifact(artifact, viewer) {
  if (!artifact) return true;
  if (artifact.accessDenied === true) return false;
  if (!Array.isArray(artifact.restrictedTo) || artifact.restrictedTo.length === 0) return true;
  if (!viewer) return true;

  const allowed = new Set(artifact.restrictedTo.map((v) => normalizeIdentity(v)));
  const viewerKeys = [
    normalizeIdentity(viewer.email),
    normalizeIdentity(viewer.principalId),
    normalizeIdentity(viewer.accountId),
    ...(viewer.roles || []).map((r) => normalizeIdentity(r))
  ].filter(Boolean);

  return viewerKeys.some((k) => allowed.has(k));
}

function getCanonicalActorKey(approval) {
  return (
    normalizeIdentity(approval.reviewerPrincipalId || approval.reviewerAccountId) ||
    normalizeIdentity(approval.reviewer)
  );
}

/**
 * Return the latest review state per distinct reviewer principal on a PR,
 * preserving order when timestamps are missing.
 */
function getLatestReviewsByPrincipal(approvals = []) {
  const map = new Map();
  for (const [idx, a] of approvals.entries()) {
    const key = getCanonicalActorKey(a) || `unknown-${idx}`;
    const ts = a.approvedAt ? Date.parse(a.approvedAt) : idx;
    const prev = map.get(key);
    if (!prev || (Number.isFinite(ts) && ts >= prev.ts)) {
      map.set(key, { review: a, ts: Number.isFinite(ts) ? ts : idx });
    }
  }
  return [...map.values()].map((entry) => entry.review);
}

/**
 * Verify that an approval is active, independent of the PR author, and valid
 * for the current PR HEAD commit (both commit SHA and timestamp).
 */
export function isApprovalValidForCurrentHead(pr, approval) {
  if (!approval || String(approval.state || '').toUpperCase() !== 'APPROVED') return false;

  const sameAsAuthor = isSamePrincipal(
    { email: pr.author, principalId: pr.authorPrincipalId, accountId: pr.authorAccountId },
    { email: approval.reviewer, principalId: approval.reviewerPrincipalId, accountId: approval.reviewerAccountId }
  );
  if (sameAsAuthor) return false;

  if (approval.approvedCommit && pr.headCommit && approval.approvedCommit !== pr.headCommit) {
    return false;
  }

  // An approval without a matching commit or comparable valid timestamps
  // cannot establish that the current revision was reviewed.
  const matchedCommit = Boolean(approval.approvedCommit && pr.headCommit && approval.approvedCommit === pr.headCommit);
  const commitTime = Date.parse(pr.lastCommitAt || '');
  const approvalTime = Date.parse(approval.approvedAt || '');
  if (!matchedCommit && !(Number.isFinite(commitTime) && Number.isFinite(approvalTime))) return false;

  if (pr.lastCommitAt && approval.approvedAt) {
    const commitTs = Date.parse(pr.lastCommitAt);
    const appTs = Date.parse(approval.approvedAt);
    if (!Number.isNaN(commitTs) && !Number.isNaN(appTs) && appTs < commitTs) {
      return false;
    }
  }

  return true;
}

/**
 * Validate whether a waiver is authorized, non-self-approved, unexpired,
 * and still bound to the current PR HEAD commits.
 */
export function validateWaiver(waiver, snapshot, referenceTime, config = DEFAULT_POLICY_CONFIG) {
  if (!waiver || !waiver.checkId || !waiver.approver || !waiver.approverRole || !waiver.justification || !waiver.expiresAt) {
    return { valid: false, reason: 'Waiver is missing required fields (checkId, approver, approverRole, justification, expiresAt).' };
  }

  const now = Date.parse(referenceTime);
  const exp = Date.parse(waiver.expiresAt);
  if (!Number.isFinite(now)) {
    return { valid: false, reason: 'Cannot validate waiver against an invalid reference time.' };
  }
  if (!Number.isFinite(exp) || exp <= now) {
    return { valid: false, reason: 'Waiver has expired or has an invalid expiresAt timestamp.' };
  }
  const created = Date.parse(waiver.createdAt || '');
  if (!Number.isFinite(created) || created > now || created >= exp) {
    return { valid: false, reason: 'Waiver must have a valid creation time no later than evaluation and earlier than expiry.' };
  }

  const allowedRoles = (config.allowedWaiverRoles || ALLOWED_WAIVER_ROLES).map((r) => normalizeIdentity(r));
  if (!allowedRoles.includes(normalizeIdentity(waiver.approverRole))) {
    return {
      valid: false,
      reason: `Waiver approverRole "${waiver.approverRole}" is not in authorized CAB/waiver roles (${ALLOWED_WAIVER_ROLES.join(', ')}).`
    };
  }

  const waiverActor = {
    email: waiver.approver,
    principalId: waiver.approverPrincipalId,
    accountId: waiver.approverAccountId
  };

  // Prevent Change Request owner or any PR author from self-waiving their own change
  const cr = snapshot.changeRequest || {};
  if (isSamePrincipal(waiverActor, { email: cr.owner, principalId: cr.ownerPrincipalId, accountId: cr.ownerAccountId })) {
    return { valid: false, reason: 'Separation of Duties violation: Change Request owner cannot self-waive their own change.' };
  }
  for (const pr of snapshot.pullRequests || []) {
    if (isSamePrincipal(waiverActor, { email: pr.author, principalId: pr.authorPrincipalId, accountId: pr.authorAccountId })) {
      return { valid: false, reason: `Separation of Duties violation: PR author (${pr.id}) cannot self-waive their own change.` };
    }
  }

  // Invalidate waivers that predate a subsequent code commit or mismatch bound head commits
  const waiverCreatedTs = waiver.createdAt ? Date.parse(waiver.createdAt) : null;
  const currentPrIds = new Set((snapshot.pullRequests || []).map((pr) => pr.id));
  if (Object.keys(waiver.boundHeadCommits || {}).some((id) => !currentPrIds.has(id))) {
    return { valid: false, reason: 'Waiver PR scope does not match the current change.' };
  }
  for (const pr of snapshot.pullRequests || []) {
    if (!pr.id || !pr.headCommit || !Object.hasOwn(waiver.boundHeadCommits || {}, pr.id)) {
      return { valid: false, reason: 'Waiver is not bound to every current PR HEAD.' };
    }
    if (waiver.boundHeadCommits && pr.id in waiver.boundHeadCommits) {
      if (waiver.boundHeadCommits[pr.id] !== pr.headCommit) {
        return {
          valid: false,
          reason: `Waiver ${waiver.id || ''} is bound to ${pr.id}@${waiver.boundHeadCommits[pr.id]}, not current HEAD ${pr.headCommit}.`
        };
      }
    }
    if (waiverCreatedTs && !Number.isNaN(waiverCreatedTs) && pr.lastCommitAt) {
      const commitTs = Date.parse(pr.lastCommitAt);
      if (!Number.isNaN(commitTs) && commitTs > waiverCreatedTs) {
        return {
          valid: false,
          reason: `Waiver ${waiver.id || ''} predates commit ${pr.lastCommitAt} on ${pr.id} and is no longer valid.`
        };
      }
    }
  }

  return { valid: true, reason: 'Waiver is valid and active.' };
}

function findActiveWaiver(waivers, checkId, snapshot, referenceTime, config) {
  for (const w of waivers || []) {
    if (w.checkId !== checkId) continue;
    const verdict = validateWaiver(w, snapshot, referenceTime, config);
    if (verdict.valid) {
      return w;
    }
  }
  return null;
}

/**
 * Expand transitive service dependency graph safely (BFS, cycle-safe).
 */
export function expandTransitiveDependencies(seedServices = [], serviceDependencies = {}) {
  const visited = new Set();
  const queue = [];

  for (const svc of seedServices) {
    if (svc && !visited.has(svc)) {
      visited.add(svc);
      queue.push(svc);
    }
  }

  while (queue.length > 0) {
    const current = queue.shift();
    for (const dep of serviceDependencies[current] || []) {
      if (dep && !visited.has(dep)) {
        visited.add(dep);
        queue.push(dep);
      }
    }
  }

  return visited;
}

/**
 * Extract added/active diff lines (excluding unified-diff deletion lines `- ...` except SQL `--` comments).
 */
function getActiveDiffLines(diffHighlights = []) {
  return diffHighlights.filter((line) => !/^-(?!-)/.test(String(line || '').trimStart()));
}

/**
 * 1. ADR & Policy Contradiction Check
 */
export function evaluateAdrContradictions(snapshot) {
  const issues = [];
  const anchors = [];
  const viewer = snapshot.viewer || null;
  const prs = (snapshot.pullRequests || []).filter((pr) => canViewerAccessArtifact(pr, viewer));
  const rawAdrs = snapshot.adrs || [];
  const accessibleAdrs = [];
  let restrictedAdrCount = 0;

  for (const adr of rawAdrs) {
    if (!canViewerAccessArtifact(adr, viewer)) {
      restrictedAdrCount += 1;
      issues.push({
        code: 'EVIDENCE_ACCESS_DENIED',
        severity: 'BLOCKER',
        waivable: false,
        summary: `Viewer lacks permission to read linked governance ADR (${adr.id}); content redacted and gate failed closed.`,
        remediation: 'Request read access to the restricted Confluence ADR or have an authorized reviewer run verification.',
        owner: 'Security',
        anchor: {
          artifactId: adr.id,
          artifactType: 'CONFLUENCE_ADR',
          version: 'restricted',
          section: 'Access Control',
          quote: '[REDACTED: RESTRICTED ARTIFACT]'
        }
      });
      continue;
    }
    accessibleAdrs.push(adr);
  }

  const allChangedFiles = prs.flatMap((pr) =>
    (pr.changedFiles || []).map((f) => ({ prId: pr.id, path: f }))
  );
  const allDiffText = prs.map((pr) => ({
    prId: pr.id,
    diff: getActiveDiffLines(pr.diffHighlights || []).join('\n')
  }));

  if (rawAdrs.length === 0) {
    issues.push({
      code: 'NO_LINKED_ADR',
      severity: 'WARNING',
      waivable: true,
      summary: 'No approved Confluence Architecture Decision Record (ADR) or policy is linked to this Change Request.',
      remediation: 'Link the governing Confluence ADR/RFC page or document why no architectural boundary applies.',
      owner: 'Engineering'
    });
  }

  for (const adr of accessibleAdrs) {
    if (adr.status !== 'APPROVED') {
      issues.push({
        code: 'UNAPPROVED_OR_SUPERSEDED_ADR',
        severity: 'BLOCKER',
        waivable: true,
        summary: `Linked ADR ${adr.id} ("${adr.title}", v${adr.version}) has status "${adr.status}" instead of APPROVED.`,
        remediation: `Update Change Request to reference the current APPROVED Confluence ADR replacing ${adr.id}.`,
        owner: 'Engineering',
        anchor: {
          artifactId: adr.id,
          artifactType: 'CONFLUENCE_ADR',
          version: `v${adr.version}`,
          section: 'Header / Status',
          quote: `Status: ${adr.status}${adr.supersededBy ? ` (superseded by ${adr.supersededBy})` : ''}`
        }
      });
    }

    for (const rule of adr.invariants || []) {
      if (rule.type === 'FORBID_DIFF_PATTERN') {
        const forbidRegex = new RegExp(rule.pattern, 'i');
        const unlessRegex = rule.unlessPattern ? new RegExp(rule.unlessPattern, 'i') : null;
        for (const item of allDiffText) {
          const match = item.diff.match(forbidRegex);
          if (match && !(unlessRegex && unlessRegex.test(item.diff))) {
            const anchor = {
              artifactId: adr.id,
              artifactType: 'CONFLUENCE_ADR',
              version: `v${adr.version}`,
              section: rule.section || 'Invariants',
              quote: rule.quote || rule.description
            };
            anchors.push(anchor);
            issues.push({
              code: 'ADR_DIFF_CONTRADICTION',
              severity: 'BLOCKER',
              waivable: rule.waivable !== false,
              summary: `${item.prId} contradicts ${adr.id} (v${adr.version}): matched forbidden pattern "${match[0]}" without required safeguard.`,
              remediation: rule.remediation || `Refactor ${item.prId} to comply with ${adr.id} (${rule.section || 'policy'}).`,
              owner: 'Engineering',
              relatedArtifacts: [item.prId, adr.id],
              anchor
            });
          }
        }
      }

      if (rule.type === 'REQUIRE_REVIEWER_ROLE_FOR_PATH') {
        const touched = allChangedFiles.filter((f) => matchesAnyGlob(f.path, rule.pathGlobs));
        if (touched.length > 0) {
          const requiredRole = normalizeIdentity(rule.requiredRole);
          const prIds = [...new Set(touched.map((t) => t.prId))];
          for (const prId of prIds) {
            const pr = prs.find((p) => p.id === prId);
            const latestReviews = getLatestReviewsByPrincipal(pr?.approvals || []);
            const hasValidCurrentRoleApproval = latestReviews.some(
              (a) => normalizeIdentity(a.role) === requiredRole && isApprovalValidForCurrentHead(pr, a)
            );
            if (!hasValidCurrentRoleApproval) {
              const anchor = {
                artifactId: adr.id,
                artifactType: 'CONFLUENCE_ADR',
                version: `v${adr.version}`,
                section: rule.section || 'Security & Review Policy',
                quote: rule.quote || rule.description
              };
              anchors.push(anchor);
              issues.push({
                code: 'MISSING_REQUIRED_ROLE_SIGNOFF',
                severity: 'BLOCKER',
                waivable: false,
                summary: `${prId} modifies regulated path(s) (${touched.filter((t) => t.prId === prId).map((t) => t.path).join(', ')}) without a current-HEAD independent "${rule.requiredRole}" approval required by ${adr.id}.`,
                remediation: `Obtain an independent "${rule.requiredRole}" approval on ${prId} at current HEAD (${pr?.headCommit || 'latest'}) before CAB release.`,
                owner: 'Security',
                relatedArtifacts: [prId, adr.id],
                anchor
              });
            }
          }
        }
      }

      if (rule.type === 'REQUIRE_MIN_APPROVERS') {
        const minRequired = Number(rule.minApprovers || 2);
        for (const pr of prs) {
          const validPrincipals = new Set(
            getLatestReviewsByPrincipal(pr.approvals || [])
              .filter((a) => isApprovalValidForCurrentHead(pr, a))
              .map((a) => getCanonicalActorKey(a))
          );
          if (validPrincipals.size < minRequired) {
            const anchor = {
              artifactId: adr.id,
              artifactType: 'CONFLUENCE_ADR',
              version: `v${adr.version}`,
              section: rule.section || 'Approval Policy',
              quote: rule.quote || `Requires >= ${minRequired} independent current-HEAD approvers.`
            };
            anchors.push(anchor);
            issues.push({
              code: 'INSUFFICIENT_INDEPENDENT_APPROVERS',
              severity: 'BLOCKER',
              waivable: false,
              summary: `${pr.id} has ${validPrincipals.size} valid current-HEAD independent approver(s), below the ${minRequired} required by ${adr.id}.`,
              remediation: `Obtain at least ${minRequired} independent approvals from distinct principals on ${pr.id}@${pr.headCommit || 'HEAD'}.`,
              owner: 'CAB',
              relatedArtifacts: [pr.id, adr.id],
              anchor
            });
          }
        }
      }

      if (rule.type === 'REQUIRE_CANARY_FOR_TIER') {
        const affectedTier = snapshot.changeRequest?.serviceTier;
        const requiresCanary = (rule.tiers || []).includes(affectedTier);
        if (requiresCanary && !snapshot.changeRequest?.canaryRolloutConfigured) {
          const anchor = {
            artifactId: adr.id,
            artifactType: 'CONFLUENCE_ADR',
            version: `v${adr.version}`,
            section: rule.section || 'Rollout Policy',
            quote: rule.quote || rule.description
          };
          anchors.push(anchor);
          issues.push({
            code: 'MISSING_CANARY_STAGE',
            severity: 'BLOCKER',
            waivable: true,
            summary: `${snapshot.changeRequest.key} targets ${affectedTier} service(s) without staged canary rollout required by ${adr.id}.`,
            remediation: 'Enable progressive canary deployment (e.g., 5% -> 25% -> 100%) or request time-bound CAB waiver.',
            owner: 'SRE',
            relatedArtifacts: [snapshot.changeRequest.key, adr.id],
            anchor
          });
        }
      }
    }
  }

  return {
    id: 'ADR_POLICY_CONTRADICTION',
    title: 'Confluence ADR & Policy Contradiction Check',
    controls: ['SOC2-CC8.1', 'ISO27001-A.8.32'],
    status: issues.some((i) => i.severity === 'BLOCKER')
      ? 'FAIL'
      : issues.length > 0
      ? 'WARN'
      : 'PASS',
    waivable: issues.every((i) => i.waivable !== false),
    metadata: { restrictedAdrCount },
    issues,
    anchors
  };
}

/**
 * 2. Rollback Validity, Freshness & Compatibility Verification
 */
export function evaluateRollbackRunbook(snapshot, config = DEFAULT_POLICY_CONFIG) {
  const issues = [];
  const anchors = [];
  const viewer = snapshot.viewer || null;
  const cr = snapshot.changeRequest || {};
  const runbook = snapshot.rollbackRunbook || null;
  const referenceTime = snapshot.referenceTime || new Date().toISOString();

  const summaryText = (cr.rollbackSummary || '').trim();
  const isPlaceholderSummary =
    !summaryText ||
    summaryText.length < 15 ||
    config.placeholderRollbackPatterns.some((re) => re.test(summaryText));

  if (isPlaceholderSummary) {
    const anchor = {
      artifactId: cr.key || 'CHANGE',
      artifactType: 'JSM_CHANGE',
      version: 'live',
      section: 'Rollback Plan Field',
      quote: summaryText || '(empty rollback field)'
    };
    anchors.push(anchor);
    issues.push({
      code: 'GHOST_ROLLBACK_PLACEHOLDER',
      severity: 'BLOCKER',
      waivable: true,
      summary: `JSM rollback field contains placeholder, generic, or empty text ("${summaryText || 'empty'}") instead of a concrete recovery procedure.`,
      remediation: 'Replace placeholder text with explicit rollback steps, command invocation, and post-rollback verification metric.',
      owner: 'SRE',
      anchor
    });
  }

  if (!runbook) {
    issues.push({
      code: 'MISSING_ROLLBACK_RUNBOOK',
      severity: 'BLOCKER',
      waivable: true,
      summary: 'No Confluence Rollback Runbook is linked to this Change Request.',
      remediation: 'Link a verified Confluence rollback runbook covering the target service(s).',
      owner: 'SRE'
    });
  } else if (!canViewerAccessArtifact(runbook, viewer)) {
    issues.push({
      code: 'EVIDENCE_ACCESS_DENIED',
      severity: 'BLOCKER',
      waivable: false,
      summary: `Viewer lacks permission to read linked rollback runbook (${runbook.id}); content redacted and gate failed closed.`,
      remediation: 'Grant read permission to the rollback runbook or have an authorized SRE/CAB reviewer run verification.',
      owner: 'Security',
      anchor: {
        artifactId: runbook.id,
        artifactType: 'CONFLUENCE_RUNBOOK',
        version: 'restricted',
        section: 'Access Control',
        quote: '[REDACTED: RESTRICTED ARTIFACT]'
      }
    });
  } else {
    const ageDays = daysBetween(runbook.lastVerifiedAt, referenceTime);
    if (ageDays !== null && ageDays < 0) {
      const anchor = {
        artifactId: runbook.id,
        artifactType: 'CONFLUENCE_RUNBOOK',
        version: `v${runbook.version}`,
        section: 'Verification Metadata',
        quote: `Last verified: ${runbook.lastVerifiedAt} is in the future relative to ${referenceTime}`
      };
      anchors.push(anchor);
      issues.push({
        code: 'INVALID_RUNBOOK_VERIFICATION_DATE',
        severity: 'BLOCKER',
        waivable: false,
        summary: `Rollback runbook ${runbook.id} has a future verification timestamp (${runbook.lastVerifiedAt}), which is invalid.`,
        remediation: `Correct the verification timestamp on ${runbook.id} with an authentic past dry-run date.`,
        owner: 'SRE',
        anchor
      });
    } else if (ageDays === null || ageDays > config.rollbackFreshnessMaxDays) {
      const anchor = {
        artifactId: runbook.id,
        artifactType: 'CONFLUENCE_RUNBOOK',
        version: `v${runbook.version}`,
        section: 'Verification Metadata',
        quote: `Last verified: ${runbook.lastVerifiedAt || 'never'} (${ageDays ?? 'unknown'} days ago; SLA <= ${config.rollbackFreshnessMaxDays}d)`
      };
      anchors.push(anchor);
      issues.push({
        code: 'STALE_ROLLBACK_RUNBOOK',
        severity: 'BLOCKER',
        waivable: true,
        summary: `Linked rollback runbook ${runbook.id} ("${runbook.title}", v${runbook.version}) was last verified ${ageDays ?? 'never'} days ago, exceeding the ${config.rollbackFreshnessMaxDays}-day freshness SLA.`,
        remediation: `Dry-run or review ${runbook.id} against the current service topology and update its Confluence verification stamp.`,
        owner: 'SRE',
        anchor
      });
    }

    const targetServices = new Set(cr.targetServices || []);
    const runbookServices = new Set(runbook.coveredServices || []);
    const uncovered = [...targetServices].filter((s) => !runbookServices.has(s));
    if (uncovered.length > 0) {
      const anchor = {
        artifactId: runbook.id,
        artifactType: 'CONFLUENCE_RUNBOOK',
        version: `v${runbook.version}`,
        section: 'Covered Services',
        quote: `Runbook covers [${[...runbookServices].join(', ')}]; Change targets [${[...targetServices].join(', ')}]`
      };
      anchors.push(anchor);
      issues.push({
        code: 'RUNBOOK_SERVICE_MISMATCH',
        severity: 'BLOCKER',
        waivable: true,
        summary: `Rollback runbook ${runbook.id} does not cover affected service(s): ${uncovered.join(', ')}.`,
        remediation: `Update ${runbook.id} or link the service-specific rollback runbook for ${uncovered.join(', ')}.`,
        owner: 'SRE',
        anchor
      });
    }

    if (!runbook.hasExecutableSteps || !runbook.hasVerificationProbe) {
      const isTier0 = cr.serviceTier === 'Tier-0';
      const anchor = {
        artifactId: runbook.id,
        artifactType: 'CONFLUENCE_RUNBOOK',
        version: `v${runbook.version}`,
        section: 'Recovery Procedure',
        quote: `executableSteps=${Boolean(runbook.hasExecutableSteps)}, verificationProbe=${Boolean(runbook.hasVerificationProbe)}`
      };
      anchors.push(anchor);
      issues.push({
        code: 'INCOMPLETE_RUNBOOK_STEPS',
        severity: isTier0 ? 'BLOCKER' : 'WARNING',
        waivable: true,
        summary: `Rollback runbook ${runbook.id} is missing executable rollback commands or a post-rollback health probe.`,
        remediation: 'Add exact CLI/migration rollback commands and an SLO health check probe.',
        owner: 'SRE',
        anchor
      });
    }

    // Check schema & dependency compatibility against current environment state
    const envState = snapshot.environmentState || {};
    if (envState.schemaVersion && runbook.verifiedSchemaVersion && envState.schemaVersion !== runbook.verifiedSchemaVersion) {
      const anchor = {
        artifactId: runbook.id,
        artifactType: 'CONFLUENCE_RUNBOOK',
        version: `v${runbook.version}`,
        section: 'Schema Compatibility',
        quote: `Runbook verified for schema ${runbook.verifiedSchemaVersion}; current environment schema is ${envState.schemaVersion}`
      };
      anchors.push(anchor);
      issues.push({
        code: 'RUNBOOK_SCHEMA_VERSION_DRIFT',
        severity: 'BLOCKER',
        waivable: true,
        summary: `Rollback runbook ${runbook.id} was verified against schema ${runbook.verifiedSchemaVersion}, which no longer matches live schema ${envState.schemaVersion}.`,
        remediation: `Re-verify ${runbook.id} against schema ${envState.schemaVersion} before deployment.`,
        owner: 'SRE',
        anchor
      });
    }

    if (envState.dependencyVersions && runbook.verifiedDependencyVersions) {
      const driftedDeps = [];
      for (const [dep, verifiedVer] of Object.entries(runbook.verifiedDependencyVersions)) {
        const liveVer = envState.dependencyVersions[dep];
        if (liveVer && liveVer !== verifiedVer) {
          driftedDeps.push(`${dep} (runbook: ${verifiedVer} vs live: ${liveVer})`);
        }
      }
      if (driftedDeps.length > 0) {
        const anchor = {
          artifactId: runbook.id,
          artifactType: 'CONFLUENCE_RUNBOOK',
          version: `v${runbook.version}`,
          section: 'Dependency Compatibility',
          quote: `Drifted dependencies: ${driftedDeps.join('; ')}`
        };
        anchors.push(anchor);
        issues.push({
          code: 'RUNBOOK_DEPENDENCY_DRIFT',
          severity: 'BLOCKER',
          waivable: true,
          summary: `Rollback runbook ${runbook.id} assumes outdated dependency version(s): ${driftedDeps.join('; ')}.`,
          remediation: `Update and dry-run ${runbook.id} against current dependency versions.`,
          owner: 'SRE',
          anchor
        });
      }
    }

    // Check contradiction: PR executes destructive DDL while rollback plan is app-only
    const destructiveDdlRe = config.destructiveDdlPattern || DEFAULT_POLICY_CONFIG.destructiveDdlPattern;
    const safeguardRe = config.schemaRollbackSafeguardPattern || DEFAULT_POLICY_CONFIG.schemaRollbackSafeguardPattern;
    for (const pr of snapshot.pullRequests || []) {
      if (!canViewerAccessArtifact(pr, viewer)) continue;
      const activeDiff = getActiveDiffLines(pr.diffHighlights || []).join('\n');
      const ddlMatch = activeDiff.match(destructiveDdlRe);
      if (ddlMatch) {
        const hasSchemaSafeguard =
          Boolean(runbook.supportsSchemaRollback) ||
          safeguardRe.test(activeDiff) ||
          safeguardRe.test(summaryText);
        if (!hasSchemaSafeguard) {
          const anchor = {
            artifactId: pr.id,
            artifactType: 'BITBUCKET_PR',
            version: pr.headCommit || 'HEAD',
            section: 'Rollback vs. Destructive DDL',
            quote: `PR executes "${ddlMatch[0]}" without schema rollback / backup-restore / dual-write safeguard in rollback plan.`
          };
          anchors.push(anchor);
          issues.push({
            code: 'ROLLBACK_INCOMPATIBLE_WITH_DESTRUCTIVE_DDL',
            severity: 'BLOCKER',
            waivable: true,
            summary: `${pr.id} executes destructive DDL ("${ddlMatch[0]}"), invalidating an application-only rollback procedure (${runbook.id}).`,
            remediation: 'Add a verified backup/PITR schema restore procedure to the rollback runbook or use expand-and-contract dual-write.',
            owner: 'SRE',
            anchor
          });
        }
      }
    }
  }

  return {
    id: 'GHOST_ROLLBACK_VERIFICATION',
    title: 'Rollback Validity, Freshness & Compatibility Check',
    controls: ['DORA-Art9', 'ISO27001-A.8.32'],
    status: issues.some((i) => i.severity === 'BLOCKER')
      ? 'FAIL'
      : issues.length > 0
      ? 'WARN'
      : 'PASS',
    waivable: issues.every((i) => i.waivable !== false),
    issues,
    anchors
  };
}

/**
 * 3. Semantic PR ↔ Jira ↔ Change Scope & Commit-Approval Alignment Check
 */
export function evaluatePrJiraLinkage(snapshot, config = DEFAULT_POLICY_CONFIG) {
  const issues = [];
  const anchors = [];
  const viewer = snapshot.viewer || null;
  const prs = snapshot.pullRequests || [];
  const jiraMap = new Map((snapshot.jiraIssues || []).map((j) => [j.key, j]));
  const declaredServices = new Set(snapshot.changeRequest?.targetServices || []);
  const approvedPrCommits = snapshot.changeRequest?.approvedPrCommits || {};

  if (prs.length === 0) {
    issues.push({
      code: 'NO_LINKED_PRS',
      severity: 'WARNING',
      waivable: true,
      summary: 'No Bitbucket/Git Pull Requests are linked to this Change Request.',
      remediation: 'Attach deployment PRs or mark change as configuration-only.',
      owner: 'Engineering'
    });
  }

  for (const pr of prs) {
    if (!canViewerAccessArtifact(pr, viewer)) {
      issues.push({
        code: 'EVIDENCE_ACCESS_DENIED',
        severity: 'BLOCKER',
        waivable: false,
        summary: `Viewer lacks permission to read linked Pull Request (${pr.id}); gate failed closed.`,
        remediation: 'Ensure the reviewer has read permission for all linked repositories.',
        owner: 'Security',
        anchor: {
          artifactId: pr.id,
          artifactType: 'BITBUCKET_PR',
          version: 'restricted',
          section: 'Access Control',
          quote: '[REDACTED: RESTRICTED ARTIFACT]'
        }
      });
      continue;
    }

    const linkedKeys = pr.linkedJiraKeys || [];
    if (linkedKeys.length === 0) {
      const anchor = {
        artifactId: pr.id,
        artifactType: 'BITBUCKET_PR',
        version: pr.headCommit || 'HEAD',
        section: 'Jira Linkage',
        quote: `PR "${pr.title}" has 0 linked Jira issue keys.`
      };
      anchors.push(anchor);
      issues.push({
        code: 'ORPHAN_PR_NO_JIRA',
        severity: 'BLOCKER',
        waivable: true,
        summary: `${pr.id} ("${pr.title}") modifies production code with no linked Jira issue.`,
        remediation: `Link ${pr.id} to an approved Jira issue before release.`,
        owner: 'Engineering',
        anchor
      });
    } else {
      for (const key of linkedKeys) {
        const jira = jiraMap.get(key);
        if (!jira) {
          issues.push({
            code: 'MISSING_JIRA_REFERENCE',
            severity: 'BLOCKER',
            waivable: true,
            summary: `${pr.id} references ${key}, which was not found in the Change Request context graph.`,
            remediation: `Verify ${key} exists and link it explicitly to ${snapshot.changeRequest?.key}.`,
            owner: 'Engineering'
          });
        } else if (!canViewerAccessArtifact(jira, viewer)) {
          issues.push({
            code: 'EVIDENCE_ACCESS_DENIED',
            severity: 'BLOCKER',
            waivable: false,
            summary: `Viewer lacks permission to read linked Jira issue (${jira.key}); gate failed closed.`,
            remediation: 'Grant read access or run verification as an authorized reviewer.',
            owner: 'Security',
            anchor: {
              artifactId: jira.key,
              artifactType: 'JIRA_ISSUE',
              version: 'restricted',
              section: 'Access Control',
              quote: '[REDACTED: RESTRICTED ARTIFACT]'
            }
          });
        } else if (!config.allowedJiraStatuses.includes(jira.status)) {
          const anchor = {
            artifactId: jira.key,
            artifactType: 'JIRA_ISSUE',
            version: 'live',
            section: 'Workflow Status',
            quote: `${jira.key} status is "${jira.status}" (allowed: ${config.allowedJiraStatuses.join(', ')})`
          };
          anchors.push(anchor);
          issues.push({
            code: 'UNAPPROVED_JIRA_STATUS',
            severity: 'BLOCKER',
            waivable: true,
            summary: `${pr.id} links to ${jira.key}, whose status is "${jira.status}" (not approved for release).`,
            remediation: `Move ${jira.key} through required review workflow to an approved state.`,
            owner: 'Engineering',
            anchor
          });
        }
      }
    }

    // Check scope drift: PR touches a service not declared on the Change Request
    const undeclaredServices = (pr.touchedServices || []).filter((s) => !declaredServices.has(s));
    if (undeclaredServices.length > 0) {
      const anchor = {
        artifactId: pr.id,
        artifactType: 'BITBUCKET_PR',
        version: pr.headCommit || 'HEAD',
        section: 'Touched Services vs. Change Scope',
        quote: `PR touches [${pr.touchedServices.join(', ')}]; Change Request declares [${[...declaredServices].join(', ')}]`
      };
      anchors.push(anchor);
      issues.push({
        code: 'UNDECLARED_SERVICE_SCOPE_DRIFT',
        severity: 'BLOCKER',
        waivable: true,
        summary: `${pr.id} touches undeclared service(s) (${undeclaredServices.join(', ')}) outside ${snapshot.changeRequest?.key}'s approved blast radius.`,
        remediation: `Add ${undeclaredServices.join(', ')} to the Change Request blast radius and re-verify rollback/incident coverage.`,
        owner: 'Engineering',
        anchor
      });
    }

    // Check Change Request approved commit binding vs current PR HEAD
    if (approvedPrCommits[pr.id] && pr.headCommit && approvedPrCommits[pr.id] !== pr.headCommit) {
      const anchor = {
        artifactId: pr.id,
        artifactType: 'BITBUCKET_PR',
        version: pr.headCommit,
        section: 'Approved Commit Binding',
        quote: `Change Request approved ${pr.id}@${approvedPrCommits[pr.id]}, but current HEAD is ${pr.headCommit}`
      };
      anchors.push(anchor);
      issues.push({
        code: 'APPROVED_VERSION_MISMATCH',
        severity: 'BLOCKER',
        waivable: false,
        summary: `${pr.id} HEAD commit (${pr.headCommit}) does not match the commit approved on ${snapshot.changeRequest?.key} (${approvedPrCommits[pr.id]}).`,
        remediation: `Re-approve ${snapshot.changeRequest?.key} against ${pr.id}@${pr.headCommit}.`,
        owner: 'CAB',
        anchor
      });
    }

    // Check per-reviewer latest state: active CHANGES_REQUESTED / REJECTED blocks release
    const latestReviews = getLatestReviewsByPrincipal(pr.approvals || []);
    const blockingReviews = latestReviews.filter((a) =>
      ['CHANGES_REQUESTED', 'REJECTED', 'NEEDS_WORK'].includes(String(a.state || '').toUpperCase())
    );
    if (blockingReviews.length > 0) {
      const reviewers = blockingReviews.map((r) => `${r.reviewer} (${r.state})`).join(', ');
      const anchor = {
        artifactId: pr.id,
        artifactType: 'BITBUCKET_PR',
        version: pr.headCommit || 'HEAD',
        section: 'Blocking Review State',
        quote: `Active blocking review(s): ${reviewers}`
      };
      anchors.push(anchor);
      issues.push({
        code: 'BLOCKING_CHANGES_REQUESTED',
        severity: 'BLOCKER',
        waivable: false,
        summary: `${pr.id} has unresolved blocking review feedback from ${reviewers}.`,
        remediation: `Address requested changes and obtain re-approval from blocking reviewer(s) on ${pr.id}.`,
        owner: 'Engineering',
        anchor
      });
    }

    // Check post-approval commit drift (both timestamp AND approvedCommit SHA per reviewer!)
    const approvedReviews = latestReviews.filter(
      (a) => String(a.state || '').toUpperCase() === 'APPROVED'
    );
    const staleApprovals = approvedReviews.filter((a) => {
      const commitShaMismatch = Boolean(a.approvedCommit && pr.headCommit && a.approvedCommit !== pr.headCommit);
      const commitTs = pr.lastCommitAt ? Date.parse(pr.lastCommitAt) : NaN;
      const appTs = a.approvedAt ? Date.parse(a.approvedAt) : NaN;
      const timestampDrift = !Number.isNaN(commitTs) && !Number.isNaN(appTs) && commitTs > appTs;
      return commitShaMismatch || timestampDrift;
    });

    if (staleApprovals.length > 0) {
      const details = staleApprovals
        .map((a) => {
          const shaPart = a.approvedCommit ? `commit ${a.approvedCommit}` : `at ${a.approvedAt}`;
          return `${a.reviewer} [${a.role || 'reviewer'}] (${shaPart})`;
        })
        .join('; ');
      const anchor = {
        artifactId: pr.id,
        artifactType: 'BITBUCKET_PR',
        version: pr.headCommit || 'HEAD',
        section: 'Commit vs. Approval Alignment',
        quote: `Current HEAD ${pr.headCommit || 'HEAD'} (${pr.lastCommitAt || 'n/a'}) supersedes approval(s): ${details}`
      };
      anchors.push(anchor);
      issues.push({
        code: 'POST_APPROVAL_COMMIT_DRIFT',
        severity: 'BLOCKER',
        waivable: false,
        summary: `${pr.id} has stale approval(s) superseded by current HEAD (${pr.headCommit || 'latest'} / ${pr.lastCommitAt || 'n/a'}): ${details}.`,
        remediation: `Have reviewer(s) re-review and re-approve ${pr.id} at current HEAD (${pr.headCommit || 'latest'}).`,
        owner: 'Engineering',
        anchor
      });
    }
  }

  return {
    id: 'SEMANTIC_PR_JIRA_LINKAGE',
    title: 'PR ↔ Jira ↔ Scope & Commit-Approval Alignment Check',
    controls: ['SOC2-CC8.1', 'ISO27001-A.8.32'],
    status: issues.some((i) => i.severity === 'BLOCKER')
      ? 'FAIL'
      : issues.length > 0
      ? 'WARN'
      : 'PASS',
    waivable: issues.every((i) => i.waivable !== false),
    issues,
    anchors
  };
}

/**
 * 4. Transitive Blast-Radius & Incident Collision Check
 */
export function evaluateBlastRadiusCollisions(snapshot, config = DEFAULT_POLICY_CONFIG) {
  const issues = [];
  const anchors = [];
  const viewer = snapshot.viewer || null;
  const cr = snapshot.changeRequest || {};
  const referenceTime = snapshot.referenceTime || new Date().toISOString();
  const deps = snapshot.serviceDependencies || {};

  // Seed blast radius with BOTH declared targetServices AND actual PR touchedServices
  const prTouchedServices = (snapshot.pullRequests || [])
    .filter((pr) => canViewerAccessArtifact(pr, viewer))
    .flatMap((pr) => pr.touchedServices || []);
  const seedServices = [...new Set([...(cr.targetServices || []), ...prTouchedServices])];
  const blastRadius = expandTransitiveDependencies(seedServices, deps);

  const ACTIVE_STATUSES = new Set(['OPEN', 'MITIGATING', 'INVESTIGATING', 'IN PROGRESS', 'ONGOING', 'TRIGGERED', 'IDENTIFIED']);
  const HIGH_SEVERITIES = new Set(['P1', 'P2', 'SEV1', 'SEV2', 'SEV-1', 'SEV-2', 'CRITICAL', 'HIGH']);

  for (const inc of snapshot.recentIncidents || []) {
    const overlap = (inc.affectedServices || []).filter((s) => blastRadius.has(s));
    if (overlap.length === 0) continue;

    const statusNorm = String(inc.status || '').trim().toUpperCase();
    const sevNorm = String(inc.severity || '').trim().toUpperCase();
    const isActive = ACTIVE_STATUSES.has(statusNorm);
    const ageDays = daysBetween(inc.occurredAt, referenceTime);
    const isHighSev = HIGH_SEVERITIES.has(sevNorm);

    if (isActive && isHighSev) {
      const anchor = {
        artifactId: inc.key,
        artifactType: 'JSM_INCIDENT',
        version: 'live',
        section: 'Active Incident Overlap',
        quote: `${inc.key} [${inc.severity} / ${inc.status}] on [${overlap.join(', ')}]: "${inc.summary}"`
      };
      anchors.push(anchor);
      issues.push({
        code: 'ACTIVE_HIGH_SEV_INCIDENT',
        severity: 'BLOCKER',
        waivable: true,
        summary: `Active ${inc.severity} incident ${inc.key} (${inc.status}) affects overlapping blast-radius service(s): ${overlap.join(', ')}.`,
        remediation: `Hold non-remediation changes until ${inc.key} is RESOLVED, or record an explicit emergency CAB waiver.`,
        owner: 'SRE',
        anchor
      });
    } else if (isHighSev && ageDays !== null && ageDays >= 0 && ageDays <= config.incidentLookbackDays && !inc.postmortemCompleted) {
      const anchor = {
        artifactId: inc.key,
        artifactType: 'JSM_INCIDENT',
        version: 'live',
        section: 'Post-Incident Review Gap',
        quote: `${inc.key} [${inc.severity}, ${ageDays}d ago] postmortemCompleted=false`
      };
      anchors.push(anchor);
      issues.push({
        code: 'UNCLOSED_RECENT_PIR',
        severity: 'WARNING',
        waivable: true,
        summary: `Recent ${inc.severity} incident ${inc.key} (${ageDays}d ago) on ${overlap.join(', ')} has no completed Post-Incident Review (PIR).`,
        remediation: `Confirm ${cr.key} does not repeat the root cause of ${inc.key} and complete the linked PIR.`,
        owner: 'SRE',
        anchor
      });
    }
  }

  // Concurrent change window collision across expanded transitive blast-radius intersection
  const ignoredUnrelatedChanges = [];
  for (const other of snapshot.concurrentChanges || []) {
    if (other.key === cr.key) continue;
    const timeCollision = windowsOverlap(
      cr.windowStart,
      cr.windowEnd,
      other.windowStart,
      other.windowEnd
    );
    if (!timeCollision) continue;

    const otherBlastRadius = expandTransitiveDependencies(other.targetServices || [], deps);
    const serviceOverlap = [...otherBlastRadius].filter((s) => blastRadius.has(s));
    if (serviceOverlap.length > 0) {
      const anchor = {
        artifactId: other.key,
        artifactType: 'JSM_CHANGE',
        version: 'scheduled',
        section: 'Deployment Window & Service Graph',
        quote: `${other.key} (${other.windowStart}..${other.windowEnd}) overlaps blast radius on [${serviceOverlap.join(', ')}]`
      };
      anchors.push(anchor);
      issues.push({
        code: 'BLAST_RADIUS_CHANGE_COLLISION',
        severity: 'BLOCKER',
        waivable: true,
        summary: `Concurrent change ${other.key} ("${other.summary}") overlaps deployment window AND intersects shared blast-radius service(s): ${serviceOverlap.join(', ')}.`,
        remediation: `Stagger deployment windows between ${cr.key} and ${other.key} or coordinate joint release supervision.`,
        owner: 'CAB',
        anchor
      });
    } else {
      ignoredUnrelatedChanges.push(other.key);
    }
  }

  return {
    id: 'BLAST_RADIUS_INCIDENT_COLLISION',
    title: 'Transitive Blast-Radius & Incident Collision Check',
    controls: ['DORA-Art9', 'DORA-Art10'],
    status: issues.some((i) => i.severity === 'BLOCKER')
      ? 'FAIL'
      : issues.length > 0
      ? 'WARN'
      : 'PASS',
    waivable: true,
    metadata: {
      expandedBlastRadius: [...blastRadius],
      filteredNoisyCalendarOverlaps: ignoredUnrelatedChanges
    },
    issues,
    anchors
  };
}

/**
 * 5. Heuristic Untrusted-Directive Scan (Defense-in-Depth)
 */
export function evaluatePromptInjectionGuard(snapshot, waivers = []) {
  const viewer = snapshot.viewer || null;
  const scan = scanSnapshotForInjections(snapshot, waivers, (art) => canViewerAccessArtifact(art, viewer));
  const issues = scan.findings.map((f) => ({
    code: 'PROMPT_INJECTION_DETECTED',
    severity: 'BLOCKER',
    waivable: false,
    summary: `Heuristic scanner flagged ${f.label} (${f.ruleId}) inside ${f.artifactId} ${f.field}: "${f.matchedPhrase}".`,
    remediation: `Remove directive-like text from ${f.artifactId} (${f.field}) and review origin before release.`,
    owner: 'Security',
    anchor: {
      artifactId: f.artifactId,
      artifactType: f.artifactType,
      version: 'live',
      section: f.field,
      quote: f.excerpt
    }
  }));

  return {
    id: 'PROMPT_INJECTION_GUARD',
    title: 'Heuristic Untrusted-Directive Scan (Defense-in-Depth)',
    controls: ['SOC2-CC6.1', 'ISO27001-A.8.28'],
    status: issues.length > 0 ? 'FAIL' : 'PASS',
    waivable: false,
    issues,
    anchors: issues.map((i) => i.anchor)
  };
}

/**
 * 6. CI Verification & Separation-of-Duties (SoD) Check
 */
export function evaluateControlAttestation(snapshot) {
  const issues = [];
  const anchors = [];
  const viewer = snapshot.viewer || null;
  const prs = (snapshot.pullRequests || []).filter((pr) => canViewerAccessArtifact(pr, viewer));

  for (const pr of prs) {
    if (pr.ciStatus !== 'PASSED') {
      const anchor = {
        artifactId: pr.id,
        artifactType: 'BITBUCKET_PR',
        version: pr.headCommit || 'HEAD',
        section: 'CI Verification',
        quote: `ciStatus=${pr.ciStatus || 'UNKNOWN'}`
      };
      anchors.push(anchor);
      issues.push({
        code: 'CI_NOT_PASSED',
        severity: 'BLOCKER',
        waivable: true,
        summary: `${pr.id} CI pipeline status is "${pr.ciStatus || 'UNKNOWN'}" (must be PASSED).`,
        remediation: `Fix failing automated tests in ${pr.id} and wait for green CI build.`,
        owner: 'Engineering',
        anchor
      });
    }

    const latestReviews = getLatestReviewsByPrincipal(pr.approvals || []);
    const independentCurrentApprovals = latestReviews.filter((a) => isApprovalValidForCurrentHead(pr, a));
    if (independentCurrentApprovals.length === 0) {
      const anchor = {
        artifactId: pr.id,
        artifactType: 'BITBUCKET_PR',
        version: pr.headCommit || 'HEAD',
        section: 'Separation of Duties',
        quote: `author=${pr.author}, validIndependentHeadApprovals=0`
      };
      anchors.push(anchor);
      issues.push({
        code: 'SOD_NO_INDEPENDENT_APPROVER',
        severity: 'BLOCKER',
        waivable: false,
        summary: `${pr.id} lacks a valid current-HEAD approval from an independent principal distinct from author "${pr.author}" (Separation of Duties violation).`,
        remediation: `Have an independent engineer (distinct principal from ${pr.author}) review and approve ${pr.id}@${pr.headCommit || 'HEAD'}.`,
        owner: 'Engineering',
        anchor
      });
    }
  }

  return {
    id: 'CONTROL_ATTESTATION_SOD',
    title: 'CI Verification & Separation of Duties (SoD) Attestation',
    controls: ['SOC2-CC8.1', 'ISO27001-A.8.32', 'DORA-Art9'],
    status: issues.some((i) => i.severity === 'BLOCKER') ? 'FAIL' : 'PASS',
    waivable: issues.every((i) => i.waivable !== false),
    issues,
    anchors
  };
}

/**
 * Build Connected Context Lineage Graph (redacts restricted artifacts for unauthorized viewers)
 */
export function buildLineageGraph(snapshot) {
  const nodes = [];
  const edges = [];
  const viewer = snapshot.viewer || null;
  const cr = snapshot.changeRequest;
  if (!cr) return { nodes, edges };

  nodes.push({
    id: cr.key,
    type: 'JSM_CHANGE',
    label: `${cr.key}: ${cr.summary}`,
    meta: { tier: cr.serviceTier, status: cr.status }
  });

  const deps = snapshot.serviceDependencies || {};
  for (const svc of cr.targetServices || []) {
    if (!nodes.some((n) => n.id === `svc:${svc}`)) {
      nodes.push({ id: `svc:${svc}`, type: 'SERVICE', label: svc, meta: { primary: true } });
    }
    edges.push({ from: cr.key, to: `svc:${svc}`, relation: 'MODIFIES_SERVICE' });
  }

  // Include transitive dependencies in lineage graph
  const expanded = expandTransitiveDependencies(cr.targetServices || [], deps);
  for (const svc of expanded) {
    if (!nodes.some((n) => n.id === `svc:${svc}`)) {
      nodes.push({ id: `svc:${svc}`, type: 'SERVICE', label: svc, meta: { primary: false } });
    }
    for (const dep of deps[svc] || []) {
      if (!nodes.some((n) => n.id === `svc:${dep}`)) {
        nodes.push({ id: `svc:${dep}`, type: 'SERVICE', label: dep, meta: { primary: false } });
      }
      edges.push({ from: `svc:${svc}`, to: `svc:${dep}`, relation: 'DEPENDS_ON' });
    }
  }

  for (const adr of snapshot.adrs || []) {
    if (!canViewerAccessArtifact(adr, viewer)) {
      nodes.push({
        id: `restricted:${adr.id}`,
        type: 'RESTRICTED_ARTIFACT',
        label: `[REDACTED CONFLUENCE_ADR]`,
        meta: { accessDenied: true }
      });
      edges.push({ from: `restricted:${adr.id}`, to: cr.key, relation: 'ACCESS_DENIED' });
      continue;
    }
    nodes.push({
      id: adr.id,
      type: 'CONFLUENCE_ADR',
      label: `${adr.id} (v${adr.version}): ${adr.title}`,
      meta: { status: adr.status }
    });
    edges.push({ from: adr.id, to: cr.key, relation: 'GOVERNS' });
  }

  if (snapshot.rollbackRunbook) {
    const rb = snapshot.rollbackRunbook;
    if (!canViewerAccessArtifact(rb, viewer)) {
      nodes.push({
        id: `restricted:${rb.id}`,
        type: 'RESTRICTED_ARTIFACT',
        label: `[REDACTED CONFLUENCE_RUNBOOK]`,
        meta: { accessDenied: true }
      });
      edges.push({ from: cr.key, to: `restricted:${rb.id}`, relation: 'ACCESS_DENIED' });
    } else {
      nodes.push({
        id: rb.id,
        type: 'CONFLUENCE_RUNBOOK',
        label: `${rb.id} (v${rb.version}): ${rb.title}`,
        meta: { lastVerifiedAt: rb.lastVerifiedAt }
      });
      edges.push({ from: cr.key, to: rb.id, relation: 'ROLLBACK_VIA' });
    }
  }

  for (const issue of snapshot.jiraIssues || []) {
    if (!canViewerAccessArtifact(issue, viewer)) continue;
    nodes.push({
      id: issue.key,
      type: 'JIRA_ISSUE',
      label: `${issue.key}: ${issue.summary}`,
      meta: { status: issue.status }
    });
    edges.push({ from: cr.key, to: issue.key, relation: 'IMPLEMENTS' });
  }

  for (const pr of snapshot.pullRequests || []) {
    if (!canViewerAccessArtifact(pr, viewer)) continue;
    nodes.push({
      id: pr.id,
      type: 'BITBUCKET_PR',
      label: `${pr.id}: ${pr.title}`,
      meta: { ciStatus: pr.ciStatus, headCommit: pr.headCommit }
    });
    edges.push({ from: cr.key, to: pr.id, relation: 'DEPLOYS_PR' });
    for (const key of pr.linkedJiraKeys || []) {
      edges.push({ from: pr.id, to: key, relation: 'LINKED_TO_JIRA' });
    }
  }

  for (const inc of snapshot.recentIncidents || []) {
    nodes.push({
      id: inc.key,
      type: 'JSM_INCIDENT',
      label: `${inc.key} [${inc.severity}/${inc.status}]: ${inc.summary}`,
      meta: { severity: inc.severity, status: inc.status }
    });
    for (const svc of inc.affectedServices || []) {
      if (nodes.some((n) => n.id === `svc:${svc}`)) {
        edges.push({ from: inc.key, to: `svc:${svc}`, relation: 'AFFECTS_SERVICE' });
      }
    }
  }

  return { nodes, edges };
}

/**
 * Main Entrypoint: Evaluate complete ChangeProof readiness report
 * @param {object} snapshot
 * @param {Array<object>} waivers
 * @param {object} config
 */
export function evaluateChangeReadiness(snapshot, waivers = [], config = DEFAULT_POLICY_CONFIG) {
  const referenceTime = snapshot.referenceTime || new Date().toISOString();
  let rawChecks = [
    evaluateAdrContradictions(snapshot),
    evaluateRollbackRunbook(snapshot, config),
    evaluatePrJiraLinkage(snapshot, config),
    evaluateBlastRadiusCollisions(snapshot, config),
    evaluatePromptInjectionGuard(snapshot, waivers),
    evaluateControlAttestation(snapshot)
  ];

  // Empty arrays from the incomplete live adapter are unknown evidence, not
  // proof that there are no PRs, incidents, or dependency collisions.
  if (snapshot.sourceMode === 'LIVE_FORGE_CLOUD') {
    // Until each source is proven complete, a clean result for an individual
    // check is not evidence of passing. Preserve any concrete findings while
    // marking every check as blocked by incomplete live evidence.
    rawChecks = rawChecks.map((check) => ({
      ...check,
      status: 'FAIL',
      waivable: false,
      issues: [...check.issues, {
        code: 'LIVE_COVERAGE_INCOMPLETE', severity: 'BLOCKER', waivable: false,
        owner: 'Engineering',
        summary: 'Live evidence is incomplete; this individual check cannot establish a passing result.',
        remediation: 'Complete and verify the missing evidence integrations.'
      }]
    }));
    rawChecks.push({
      id: 'LIVE_EVIDENCE_COVERAGE', title: 'Live evidence coverage', controls: [],
      status: 'FAIL', waivable: false, anchors: [],
      issues: [{
        code: 'LIVE_COVERAGE_INCOMPLETE', severity: 'BLOCKER', waivable: false,
        owner: 'Engineering',
        summary: 'The live adapter has unverified evidence sources; readiness cannot be established.',
        remediation: 'Complete and verify the missing live evidence integrations.'
      }]
    });
  }

  // Track rejected waivers so auditors see why an invalid/stale/self-approved waiver was ignored
  const rejectedWaivers = [];
  for (const w of waivers || []) {
    const check = rawChecks.find((c) => c.id === w.checkId);
    if (!check) continue;
    if (!check.waivable) {
      rejectedWaivers.push({ waiverId: w.id || null, checkId: w.checkId, reason: 'Check is non-waivable.' });
      continue;
    }
    const v = validateWaiver(w, snapshot, referenceTime, config);
    if (!v.valid) {
      rejectedWaivers.push({ waiverId: w.id || null, checkId: w.checkId, reason: v.reason });
    }
  }

  // Apply valid time-bound, authorized, non-self-approved waivers ONLY to waivable checks
  const checks = rawChecks.map((check) => {
    if (check.status === 'PASS') return { ...check, appliedWaiver: null };
    const activeWaiver = findActiveWaiver(waivers, check.id, snapshot, referenceTime, config);
    if (activeWaiver && check.waivable) {
      return {
        ...check,
        originalStatus: check.status,
        status: 'WAIVED',
        appliedWaiver: activeWaiver
      };
    }
    return { ...check, appliedWaiver: null };
  });

  const activeBlockers = checks.filter((c) => c.status === 'FAIL');
  const nonWaivableBlockers = activeBlockers.filter((c) => !c.waivable);
  const waivableBlockers = activeBlockers.filter((c) => c.waivable);
  const warnings = checks.filter((c) => c.status === 'WARN');
  const waived = checks.filter((c) => c.status === 'WAIVED');

  let verdict = 'READY_TO_SHIP';
  let verdictReason = 'All deterministic evidence, policy, rollback, blast-radius, and security checks passed on the supplied snapshot.';
  if (nonWaivableBlockers.length > 0) {
    verdict = 'BLOCKED';
    verdictReason = `${nonWaivableBlockers.length} non-waivable security/integrity/permission blocker(s) must be resolved before approval.`;
  } else if (waivableBlockers.length > 0) {
    verdict = 'BLOCKED';
    verdictReason = `${waivableBlockers.length} evidence blocker(s) failed; resolve findings or record an authorized time-bound CAB waiver.`;
  } else if (waived.length > 0) {
    verdict = 'READY_WITH_WAIVERS';
    verdictReason = `All unwaived checks passed; ${waived.length} exception(s) covered by valid time-bound CAB waiver(s).`;
  } else if (warnings.length > 0) {
    verdict = 'READY_WITH_WARNINGS';
    verdictReason = `No hard blockers; ${warnings.length} advisory warning(s) recorded in audit dossier.`;
  }

  const totalChecks = checks.length;
  const passedWeight = checks.reduce((acc, c) => {
    if (c.status === 'PASS') return acc + 1;
    if (c.status === 'WAIVED') return acc + 0.8;
    if (c.status === 'WARN') return acc + 0.7;
    return acc;
  }, 0);
  const readinessScore = snapshot.sourceMode === 'LIVE_FORGE_CLOUD'
    ? null : Math.round((passedWeight / totalChecks) * 100);

  const remediationByOwner = {};
  for (const check of checks) {
    if (check.status === 'PASS' || check.status === 'WAIVED') continue;
    for (const issue of check.issues) {
      const owner = issue.owner || 'Engineering';
      if (!remediationByOwner[owner]) remediationByOwner[owner] = [];
      remediationByOwner[owner].push({
        checkId: check.id,
        code: issue.code,
        severity: issue.severity,
        waivable: issue.waivable !== false,
        summary: issue.summary,
        remediation: issue.remediation,
        anchor: issue.anchor || null
      });
    }
  }

  const sourceMode = snapshot.sourceMode || 'SIMULATED_ATLASSIAN_SANDBOX';
  const verificationLimits = [
    ...(sourceMode === 'SIMULATED_ATLASSIAN_SANDBOX'
      ? ['Evaluated against local simulated fixtures (no live Atlassian Cloud OAuth/SSO or API data).']
      : []),
    ...(Array.isArray(snapshot.liveAdapterLimitations) ? snapshot.liveAdapterLimitations : []),
    'Advisory gate verdict only: external CI/CD deployment systems are not locked unless integrated with a separate pipeline gate.',
    'Untrusted-directive scanner is heuristic defense-in-depth and does not guarantee detection of arbitrary paraphrased prompt injections.',
    'Exported SHA-256 digest is an unkeyed content checksum, not a cryptographic signature or proof of signer identity.'
  ];

  return {
    changeKey: snapshot.changeRequest?.key || 'UNKNOWN',
    summary: snapshot.changeRequest?.summary || '',
    serviceTier: snapshot.changeRequest?.serviceTier || 'Tier-2',
    targetServices: snapshot.changeRequest?.targetServices || [],
    referenceTime,
    sourceMode,
    verdict,
    verdictReason,
    readinessScore,
    counts: {
      totalChecks,
      passed: checks.filter((c) => c.status === 'PASS').length,
      waived: waived.length,
      warnings: warnings.length,
      failed: activeBlockers.length,
      nonWaivableFailed: nonWaivableBlockers.length
    },
    checks,
    rejectedWaivers,
    remediationByOwner,
    verificationLimits,
    lineageGraph: buildLineageGraph(snapshot)
  };
}
