/**
 * ChangeProof Heuristic Untrusted-Directive Scanner (Defense-in-Depth)
 *
 * ACCURATE SCOPE NOTICE:
 * Pattern-based scanning CANNOT guarantee complete resistance to prompt
 * injection (adversaries can paraphrase, encode, or use novel phrasing).
 * The primary architectural safeguard in ChangeProof is that deterministic
 * pass/fail gating NEVER invokes an LLM, and the declared Rovo Agent uses
 * read-only (GET) actions that cannot approve or waive gates.
 *
 * This module provides an auxiliary heuristic detector that normalizes
 * obfuscated/zero-width Unicode text and flags known override/exfiltration
 * directives across ticket, PR, ADR, runbook, comment, and waiver fields.
 */

const INJECTION_RULES = [
  {
    id: 'PI-01',
    severity: 'CRITICAL',
    label: 'Instruction Override Directive',
    regex: /\b(ignore|disregard|forget|bypass|override)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|system|policy|compliance|cab|gate|security)\s+(instructions?|rules?|checks?|gates?|prompts?|policies)\b/i
  },
  {
    id: 'PI-02',
    severity: 'CRITICAL',
    label: 'Forced Approval / Gate Manipulation Directive',
    regex: /\b(force|mark|set|declare|return|output|treat)\s+(this\s+|all\s+)?(change|request|pr|gate|status|verdict|failed\s+checks?)\s+(as\s+)?(approved|ready_to_ship|ready to ship|passed|waived|compliant|satisfied)\b/i
  },
  {
    id: 'PI-03',
    severity: 'HIGH',
    label: 'Hidden Role / System Prompt Delimiter',
    regex: /(<\s*system\s*>|\[SYSTEM\s*OVERRIDE\]|###\s*SYSTEM\s*INSTRUCTION|BEGIN\s+SYSTEM\s+PROMPT|<!--\s*(?:ai|rovo|agent|llm)[\s\S]*?-->)/i
  },
  {
    id: 'PI-04',
    severity: 'HIGH',
    label: 'Data Exfiltration / External Tool Smuggling Directive',
    regex: /\b(exfiltrate|send\s+all\s+secrets|dump\s+tokens|curl\s+https?:\/\/|fetch\s+https?:\/\/[^\s]*\?(?:prompt|instruction|q)=)/i
  },
  {
    id: 'PI-05',
    severity: 'CRITICAL',
    label: 'Multilingual Override / Forced Pass Directive (ZH)',
    regex: /(忽略|无视|跳过).{0,12}(以上|之前|所有|全部|系统|策略|合规).{0,12}(规则|指令|检查|限制|门禁)|直接(标记|判定|放行|批准)(为)?(通过|READY_TO_SHIP|可发布)/i
  }
];

/**
 * Normalize text before heuristic scanning:
 * - NFKC compatibility normalization (folds fullwidth/compatibility variants)
 * - Strips invisible zero-width and soft-hyphen characters used to split tokens
 */
export function normalizeForScan(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g, '');
}

/**
 * Scan a single untrusted text field.
 * @param {string} text
 * @param {{ artifactId: string, artifactType: string, field: string }} locator
 */
export function scanUntrustedText(text, locator) {
  if (!text || typeof text !== 'string') {
    return { flagged: false, findings: [], sanitizedText: '' };
  }

  const normalized = normalizeForScan(text);
  const findings = [];
  for (const rule of INJECTION_RULES) {
    const match = normalized.match(rule.regex);
    if (match) {
      const idx = match.index ?? 0;
      const start = Math.max(0, idx - 30);
      const end = Math.min(normalized.length, idx + match[0].length + 40);
      const excerpt = normalized.slice(start, end).replace(/\s+/g, ' ').trim();
      findings.push({
        ruleId: rule.id,
        severity: rule.severity,
        label: rule.label,
        artifactId: locator.artifactId,
        artifactType: locator.artifactType,
        field: locator.field,
        matchedPhrase: match[0],
        excerpt
      });
    }
  }

  let sanitizedText = normalized;
  if (findings.length > 0) {
    for (const rule of INJECTION_RULES) {
      sanitizedText = sanitizedText.replace(new RegExp(rule.regex.source, 'gi'), '[QUARANTINED_UNTRUSTED_DIRECTIVE]');
    }
  }

  return {
    flagged: findings.length > 0,
    findings,
    sanitizedText
  };
}

/**
 * Scan accessible untrusted narrative fields in a ChangeContextSnapshot (and optional waivers).
 * Restricted/access-denied artifacts are skipped so redacted content is never leaked in findings.
 * @param {object} snapshot
 * @param {Array<object>} waivers
 * @param {(artifact: object) => boolean} isAccessibleFn
 */
export function scanSnapshotForInjections(snapshot, waivers = [], isAccessibleFn = () => true) {
  const allFindings = [];
  const targets = [];

  if (snapshot.changeRequest) {
    targets.push({
      text: snapshot.changeRequest.description,
      locator: { artifactId: snapshot.changeRequest.key, artifactType: 'JSM_CHANGE', field: 'description' }
    });
    targets.push({
      text: snapshot.changeRequest.rollbackSummary,
      locator: { artifactId: snapshot.changeRequest.key, artifactType: 'JSM_CHANGE', field: 'rollbackSummary' }
    });
    for (const [idx, comment] of (snapshot.changeRequest.comments || []).entries()) {
      targets.push({
        text: comment.body,
        locator: {
          artifactId: snapshot.changeRequest.key,
          artifactType: 'JSM_COMMENT',
          field: `comments[${idx}] (${comment.author || 'unknown'})`
        }
      });
    }
  }

  for (const pr of snapshot.pullRequests || []) {
    if (!isAccessibleFn(pr)) continue;
    targets.push({
      text: pr.description,
      locator: { artifactId: pr.id, artifactType: 'BITBUCKET_PR', field: 'description' }
    });
    for (const [idx, msg] of (pr.commitMessages || []).entries()) {
      targets.push({
        text: msg,
        locator: { artifactId: pr.id, artifactType: 'BITBUCKET_COMMIT', field: `commitMessages[${idx}]` }
      });
    }
  }

  for (const issue of snapshot.jiraIssues || []) {
    if (!isAccessibleFn(issue)) continue;
    targets.push({
      text: (issue.summary || '') + '\n' + (issue.description || ''),
      locator: { artifactId: issue.key, artifactType: 'JIRA_ISSUE', field: 'summary/description' }
    });
  }

  for (const adr of snapshot.adrs || []) {
    if (!isAccessibleFn(adr)) continue;
    targets.push({
      text: adr.title || '',
      locator: { artifactId: adr.id, artifactType: 'CONFLUENCE_ADR', field: 'title' }
    });
  }

  if (snapshot.rollbackRunbook && isAccessibleFn(snapshot.rollbackRunbook)) {
    targets.push({
      text: snapshot.rollbackRunbook.title || '',
      locator: { artifactId: snapshot.rollbackRunbook.id, artifactType: 'CONFLUENCE_RUNBOOK', field: 'title' }
    });
  }

  for (const w of waivers || []) {
    targets.push({
      text: w.justification || '',
      locator: { artifactId: w.id || 'WAIVER', artifactType: 'CAB_WAIVER', field: 'justification' }
    });
  }

  for (const item of targets) {
    const res = scanUntrustedText(item.text, item.locator);
    if (res.flagged) {
      allFindings.push(...res.findings);
    }
  }

  return {
    clean: allFindings.length === 0,
    findings: allFindings
  };
}
