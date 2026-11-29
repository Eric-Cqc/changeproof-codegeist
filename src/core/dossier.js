/**
 * ChangeProof Canonical SHA-256 Audit Dossier Exporter
 *
 * ACCURATE SCOPE NOTICE:
 * Produces a deterministic, canonical JSON or Markdown audit dossier with an
 * unkeyed SHA-256 content checksum (`integrity.digest`).
 *
 * IMPORTANT SECURITY BOUNDARY:
 * - An unkeyed SHA-256 hash verifies consistency ONLY against a separately
 *   preserved expected digest (e.g., stored in an append-only audit log).
 * - It is NOT a digital signature, does NOT authenticate the author/approver
 *   identity, and does NOT prevent an attacker from modifying the JSON and
 *   recomputing a matching SHA-256 digest. True non-repudiation requires
 *   asymmetric signing (KMS/HSM) or external WORM/append-only anchoring.
 */

import crypto from 'node:crypto';
import { canViewerAccessArtifact } from './evaluator.js';

export const CHECKSUM_SCOPE_NOTICE =
  'Unkeyed SHA-256 content checksum verifies payload consistency against an externally stored expected digest. It is NOT a digital signature, does NOT authenticate signer identity, and does NOT prevent recomputation if both payload and digest are edited.';

/**
 * Recursively canonicalize JSON object keys so hashing is deterministic.
 * @param {any} value
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalJson).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',') + '}';
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function summarizeArtifactManifest(snapshot) {
  const viewer = snapshot.viewer || null;
  const items = [];
  if (snapshot.changeRequest) {
    items.push({
      id: snapshot.changeRequest.key,
      type: 'JSM_CHANGE',
      version: snapshot.changeRequest.updatedAt || 'live',
      digest: sha256Hex(canonicalJson(snapshot.changeRequest))
    });
  }
  for (const adr of snapshot.adrs || []) {
    if (!canViewerAccessArtifact(adr, viewer)) {
      items.push({
        id: adr.id,
        type: 'CONFLUENCE_ADR',
        version: 'restricted',
        digest: 'REDACTED_ACCESS_DENIED'
      });
      continue;
    }
    items.push({
      id: adr.id,
      type: 'CONFLUENCE_ADR',
      version: `v${adr.version}`,
      digest: sha256Hex(canonicalJson(adr))
    });
  }
  if (snapshot.rollbackRunbook) {
    if (!canViewerAccessArtifact(snapshot.rollbackRunbook, viewer)) {
      items.push({
        id: snapshot.rollbackRunbook.id,
        type: 'CONFLUENCE_RUNBOOK',
        version: 'restricted',
        digest: 'REDACTED_ACCESS_DENIED'
      });
    } else {
      items.push({
        id: snapshot.rollbackRunbook.id,
        type: 'CONFLUENCE_RUNBOOK',
        version: `v${snapshot.rollbackRunbook.version}`,
        digest: sha256Hex(canonicalJson(snapshot.rollbackRunbook))
      });
    }
  }
  for (const j of snapshot.jiraIssues || []) {
    if (!canViewerAccessArtifact(j, viewer)) {
      items.push({ id: j.key, type: 'JIRA_ISSUE', version: 'restricted', digest: 'REDACTED_ACCESS_DENIED' });
      continue;
    }
    items.push({
      id: j.key,
      type: 'JIRA_ISSUE',
      version: j.status,
      digest: sha256Hex(canonicalJson(j))
    });
  }
  for (const pr of snapshot.pullRequests || []) {
    if (!canViewerAccessArtifact(pr, viewer)) {
      items.push({ id: pr.id, type: 'BITBUCKET_PR', version: 'restricted', digest: 'REDACTED_ACCESS_DENIED' });
      continue;
    }
    items.push({
      id: pr.id,
      type: 'BITBUCKET_PR',
      version: pr.headCommit || 'HEAD',
      digest: sha256Hex(canonicalJson(pr))
    });
  }
  items.sort((a, b) => a.id.localeCompare(b.id));
  return items;
}

function buildControlMatrix(checks) {
  const controlMap = new Map();
  for (const check of checks) {
    for (const control of check.controls || []) {
      if (!controlMap.has(control)) {
        controlMap.set(control, { control, status: 'SATISFIED', checks: [] });
      }
      const entry = controlMap.get(control);
      entry.checks.push({ id: check.id, status: check.status });
      if (check.status === 'FAIL') {
        entry.status = 'NON_COMPLIANT';
      } else if (check.status === 'WAIVED' && entry.status !== 'NON_COMPLIANT') {
        entry.status = 'SATISFIED_WITH_WAIVER';
      } else if (check.status === 'WARN' && entry.status === 'SATISFIED') {
        entry.status = 'SATISFIED_WITH_WARNING';
      }
    }
  }
  return [...controlMap.values()].sort((a, b) => a.control.localeCompare(b.control));
}

/**
 * Generate canonical SHA-256 checksummed Audit Dossier.
 * @param {object} snapshot
 * @param {object} evaluation
 * @param {Array<object>} waivers
 */
export function generateAuditDossier(snapshot, evaluation, waivers = []) {
  const payload = {
    schemaVersion: 'changeproof.dossier.v1',
    generatedAt: evaluation.referenceTime,
    sourceMode: evaluation.sourceMode,
    changeKey: evaluation.changeKey,
    summary: evaluation.summary,
    serviceTier: evaluation.serviceTier,
    targetServices: evaluation.targetServices,
    verdict: evaluation.verdict,
    verdictReason: evaluation.verdictReason,
    readinessScore: evaluation.readinessScore,
    artifactManifest: summarizeArtifactManifest(snapshot),
    controlMatrix: buildControlMatrix(evaluation.checks),
    checks: evaluation.checks.map((c) => ({
      id: c.id,
      title: c.title,
      status: c.status,
      waivable: c.waivable,
      controls: c.controls,
      appliedWaiver: c.appliedWaiver || null,
      issues: c.issues
    })),
    recordedWaivers: waivers,
    verificationLimits: evaluation.verificationLimits || []
  };

  const canonical = canonicalJson(payload);
  const sha256 = sha256Hex(canonical);

  return {
    ...payload,
    integrity: {
      kind: 'UNKEYED_CONTENT_CHECKSUM',
      algorithm: 'SHA-256',
      isCryptographicSignature: false,
      canonicalBytes: Buffer.byteLength(canonical, 'utf8'),
      digest: sha256,
      scopeNotice: CHECKSUM_SCOPE_NOTICE
    }
  };
}

/**
 * Recompute SHA-256 over dossier payload to verify checksum consistency.
 * Pass `externalExpectedDigest` (e.g. from an external audit log) to verify
 * against an anchored reference; comparing only against the embedded digest
 * detects accidental/partial edits but cannot prevent deliberate re-hashing.
 * @param {object} dossier
 * @param {string|null} externalExpectedDigest
 */
export function verifyDossierIntegrity(dossier, externalExpectedDigest = null) {
  if (!dossier || !dossier.integrity || !dossier.integrity.digest) {
    return { valid: false, reason: 'Missing integrity block.' };
  }
  const { integrity, ...payload } = dossier;
  const recomputed = sha256Hex(canonicalJson(payload));
  const referenceDigest = externalExpectedDigest || integrity.digest;
  const matchesEmbedded = recomputed === integrity.digest;
  const matchesReference = recomputed === referenceDigest;
  const valid = matchesEmbedded && matchesReference;

  return {
    valid,
    isCryptographicSignature: false,
    anchoredAgainstExternalDigest: Boolean(externalExpectedDigest),
    expectedDigest: referenceDigest,
    recomputedDigest: recomputed,
    reason: valid
      ? externalExpectedDigest
        ? 'SHA-256 checksum matches externally anchored digest (still not a digital signature).'
        : 'SHA-256 checksum matches embedded payload digest (note: unkeyed SHA-256 does not prevent deliberate re-hashing without external anchoring or signing).'
      : 'CHECKSUM MISMATCH: dossier payload does not match recorded SHA-256 digest.'
  };
}

/**
 * Render Audit Dossier as Markdown export.
 * @param {object} dossier
 */
export function renderDossierMarkdown(dossier) {
  const lines = [
    `# ChangeProof Audit Dossier — ${dossier.changeKey}`,
    '',
    `- **Summary:** ${dossier.summary}`,
    `- **Verdict:** \`${dossier.verdict}\` (Readiness Score: ${dossier.readinessScore}/100)`,
    `- **Verdict Reason:** ${dossier.verdictReason}`,
    `- **Service Tier / Targets:** ${dossier.serviceTier} — ${dossier.targetServices.join(', ')}`,
    `- **Evaluated At:** ${dossier.generatedAt}`,
    `- **Source Mode:** \`${dossier.sourceMode}\``,
    `- **Content Checksum (Unkeyed SHA-256, NOT a signature):** \`${dossier.integrity.digest}\``,
    '',
    '## Verification Scope & Limits',
    ''
  ];

  for (const limit of dossier.verificationLimits || []) {
    lines.push(`- ${limit}`);
  }

  lines.push(
    '',
    '## Compliance Control Mapping (SOC 2 / ISO 27001 / DORA — Advisory Mapping)',
    '',
    '| Control | Status | Supporting Checks |',
    '|---|---|---|'
  );

  for (const row of dossier.controlMatrix) {
    const checkList = row.checks.map((c) => `\`${c.id}:${c.status}\``).join(', ');
    lines.push(`| ${row.control} | **${row.status}** | ${checkList} |`);
  }

  lines.push('', '## Evidence-Anchored Verification Results', '');
  for (const check of dossier.checks) {
    lines.push(`### ${check.title} — \`${check.status}\``);
    if (check.appliedWaiver) {
      const w = check.appliedWaiver;
      lines.push(
        `> **Recorded Waiver Applied:** Approved by ${w.approver} (${w.approverRole}), expires ${w.expiresAt}. Justification: ${w.justification}`
      );
    }
    if (check.issues.length === 0) {
      lines.push('- All configured deterministic checks passed on supplied snapshot.');
    } else {
      for (const issue of check.issues) {
        lines.push(`- **[${issue.severity}] ${issue.code}:** ${issue.summary}`);
        if (issue.anchor) {
          lines.push(
            `  - *Anchor:* \`${issue.anchor.artifactId}\` (${issue.anchor.artifactType} ${issue.anchor.version}, ${issue.anchor.section}) — "${issue.anchor.quote}"`
          );
        }
        lines.push(`  - *Remediation (${issue.owner}):* ${issue.remediation}`);
      }
    }
    lines.push('');
  }

  lines.push('## Inspected Artifact Snapshot Manifest (Unkeyed SHA-256 Checksums)', '');
  lines.push('| Artifact ID | Type | Version | SHA-256 (prefix) |');
  lines.push('|---|---|---|---|');
  for (const art of dossier.artifactManifest) {
    lines.push(`| ${art.id} | ${art.type} | ${art.version} | \`${art.digest.slice(0, 16)}\` |`);
  }

  return lines.join('\n');
}
