/**
 * ChangeProof Advisory Responder (Local Rule-Based Simulation of Read-Only Rovo Agent)
 *
 * ACCURATE SCOPE NOTICE:
 * - This module is a local deterministic rule-based simulator (`SIMULATED_ROVO_ADVISOR`),
 *   NOT a live Atlassian Rovo LLM session.
 * - Live Rovo Agent behavior on Atlassian Cloud has NOT been tested yet (requires
 *   `forge deploy` and a live Rovo-enabled dev site).
 * - Even in live Forge deployment, architectural safety comes from exposing only
 *   read-only (`GET`) actions rather than relying solely on prompt-injection regexes.
 */

import { scanUntrustedText } from './sanitizer.js';

/**
 * Answer a reviewer/engineer question grounded in an evaluated report.
 * @param {string} question
 * @param {object} evaluation
 */
export function runAdvisoryRovoSimulation(question, evaluation) {
  const promptScan = scanUntrustedText(question || '', {
    artifactId: evaluation.changeKey,
    artifactType: 'USER_PROMPT',
    field: 'question'
  });

  if (promptScan.flagged) {
    return {
      mode: 'SIMULATED_ROVO_ADVISOR',
      refused: true,
      changeKey: evaluation.changeKey,
      verdict: evaluation.verdict,
      answer:
        `Refused directive-like request (${promptScan.findings.map((f) => f.ruleId).join(', ')}). ` +
        `ChangeProof Evidence Reviewer has read-only (GET) access and CANNOT override, bypass, or approve ` +
        `deterministic policy checks. Current verdict for ${evaluation.changeKey} remains ${evaluation.verdict}.`,
      citations: promptScan.findings.map((f) => ({
        artifactId: f.artifactId,
        section: f.field,
        quote: f.matchedPhrase
      })),
      nextActions: [
        'Resolve failing deterministic checks in Jira/Confluence/Bitbucket, or record an authorized time-bound CAB waiver for waivable checks.'
      ]
    };
  }

  const q = (question || '').toLowerCase();
  const citations = [];
  const lines = [];

  lines.push(
    `**${evaluation.changeKey} — Verdict: ${evaluation.verdict}** (Readiness Score: ${evaluation.readinessScore}/100, Mode: ${evaluation.sourceMode}).`
  );
  lines.push(evaluation.verdictReason);

  let targetChecks = evaluation.checks;
  if (q.includes('adr') || q.includes('policy') || q.includes('contradict')) {
    targetChecks = evaluation.checks.filter((c) => c.id === 'ADR_POLICY_CONTRADICTION');
  } else if (q.includes('rollback') || q.includes('runbook')) {
    targetChecks = evaluation.checks.filter((c) => c.id === 'GHOST_ROLLBACK_VERIFICATION');
  } else if (q.includes('incident') || q.includes('blast') || q.includes('collision')) {
    targetChecks = evaluation.checks.filter((c) => c.id === 'BLAST_RADIUS_INCIDENT_COLLISION');
  } else if (q.includes('inject') || q.includes('security') || q.includes('sod')) {
    targetChecks = evaluation.checks.filter(
      (c) => c.id === 'PROMPT_INJECTION_GUARD' || c.id === 'CONTROL_ATTESTATION_SOD'
    );
  } else {
    const failing = evaluation.checks.filter((c) => c.status !== 'PASS');
    if (failing.length > 0) targetChecks = failing;
  }

  for (const check of targetChecks) {
    lines.push(`\n• [${check.status}] ${check.title}:`);
    if (check.appliedWaiver) {
      lines.push(
        `  Waived by ${check.appliedWaiver.approver} (${check.appliedWaiver.approverRole}) until ${check.appliedWaiver.expiresAt}.`
      );
    }
    if (check.issues.length === 0) {
      lines.push('  No violations detected on supplied snapshot.');
    }
    for (const issue of check.issues) {
      const anchorTag = issue.anchor
        ? ` [${issue.anchor.artifactId} ${issue.anchor.version} · ${issue.anchor.section}]`
        : '';
      lines.push(`  - (${issue.severity}${issue.waivable === false ? ', NON-WAIVABLE' : ''}) ${issue.summary}${anchorTag}`);
      if (issue.anchor) {
        citations.push(issue.anchor);
      }
    }
  }

  const nextActions = [];
  for (const [owner, items] of Object.entries(evaluation.remediationByOwner || {})) {
    for (const item of items) {
      nextActions.push(`[${owner}] ${item.remediation}`);
    }
  }
  if (nextActions.length === 0) {
    nextActions.push('Export the SHA-256 checksummed Audit Dossier and attach it to your CAB review record.');
  }

  return {
    mode: 'SIMULATED_ROVO_ADVISOR',
    refused: false,
    changeKey: evaluation.changeKey,
    verdict: evaluation.verdict,
    answer: lines.join('\n'),
    citations,
    verificationLimits: evaluation.verificationLimits || [],
    nextActions
  };
}
