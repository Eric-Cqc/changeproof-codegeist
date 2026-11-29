/**
 * ChangeProof Hash-Chained Tamper-Evident Audit Trail
 *
 * Maintains an append-only SHA-256 hash chain over governance actions:
 * Forge product event triggers, readiness evaluations, waiver grants/denials,
 * RBAC rejections, and audit dossier exports.
 */
import crypto from 'node:crypto';

export const GENESIS_HASH = '0'.repeat(64);

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(',')}}`;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function createAuditTrail() {
  const entries = [];

  function append({ eventType, changeKey, actor = 'system', actorRole = 'system', outcome, details = {}, timestamp = new Date().toISOString() }) {
    const seq = entries.length + 1;
    const prevHash = entries.length ? entries[entries.length - 1].entryHash : GENESIS_HASH;
    const payload = { seq, timestamp, eventType, changeKey, actor, actorRole, outcome, details, prevHash };
    const entryHash = sha256(canonicalize(payload));
    const entry = { ...payload, entryHash };
    entries.push(entry);
    return structuredClone(entry);
  }

  function list(changeKey = null) {
    const filtered = changeKey ? entries.filter((e) => e.changeKey === changeKey) : entries;
    return structuredClone(filtered);
  }

  function verify() {
    return verifyAuditChain(entries);
  }

  return { append, list, verify };
}

export function verifyAuditChain(entries) {
  if (!Array.isArray(entries)) {
    return { valid: false, count: 0, headHash: GENESIS_HASH, reason: 'Audit trail must be an array.' };
  }
  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (e.seq !== i + 1) {
      return { valid: false, count: entries.length, headHash: expectedPrev, brokenAt: i, reason: `Sequence gap at index ${i}` };
    }
    if (e.prevHash !== expectedPrev) {
      return { valid: false, count: entries.length, headHash: expectedPrev, brokenAt: i, reason: `Previous hash mismatch at seq ${e.seq}` };
    }
    const { entryHash, ...rest } = e;
    const recomputed = sha256(canonicalize(rest));
    if (recomputed !== entryHash) {
      return { valid: false, count: entries.length, headHash: expectedPrev, brokenAt: i, reason: `Hash tamper detected at seq ${e.seq}` };
    }
    expectedPrev = entryHash;
  }
  return { valid: true, count: entries.length, headHash: expectedPrev, reason: null };
}
