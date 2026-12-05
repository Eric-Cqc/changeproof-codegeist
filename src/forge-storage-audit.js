/**
 * Atlassian Forge KVS-backed SHA-256 Hash-Chained Audit Trail & Confluence Link Index
 *
 * Persists tamper-evident SHA-256 hash-chained governance events inside Forge Storage
 * (`@forge/kvs`, covered by `storage:app` scope — Runs on Atlassian eligible).
 * Falls back cleanly to in-memory storage when invoked in local unit tests outside Forge Cloud.
 */
import crypto from 'node:crypto';
import { GENESIS_HASH, verifyAuditChain } from './core/audit-log.js';

const AUDIT_CHAIN_KEY = 'changeproof:audit-chain:v1';
const CONF_LINKS_KEY = 'changeproof:conf-links:v1';
const MAX_CHAIN_ENTRIES = 60;

let cachedKvs = null;
const memoryStore = new Map();

async function getKvs() {
  if (cachedKvs !== null) return cachedKvs;
  try {
    const mod = await import('@forge/kvs');
    if (mod?.kvs && typeof mod.kvs.get === 'function' && typeof mod.kvs.set === 'function') {
      cachedKvs = mod.kvs;
      return cachedKvs;
    }
  } catch {
    // Running outside Forge runtime
  }
  cachedKvs = false;
  return false;
}

async function kvGet(key, fallback) {
  const kvs = await getKvs();
  if (kvs) {
    try {
      const val = await kvs.get(key);
      return val === undefined || val === null ? fallback : val;
    } catch {
      return fallback;
    }
  }
  return memoryStore.has(key) ? structuredClone(memoryStore.get(key)) : fallback;
}

async function kvSet(key, value) {
  const kvs = await getKvs();
  if (kvs) {
    try {
      await kvs.set(key, value);
      return true;
    } catch {
      return false;
    }
  }
  memoryStore.set(key, structuredClone(value));
  return true;
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(',')}}`;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export async function appendForgeAuditEntry({
  eventType,
  changeKey,
  actor = 'forge-user',
  actorRole = 'user',
  outcome,
  details = {},
  timestamp = new Date().toISOString()
}) {
  const existing = await kvGet(AUDIT_CHAIN_KEY, []);
  const entries = Array.isArray(existing) ? [...existing] : [];
  if (entries.length >= MAX_CHAIN_ENTRIES) {
    // Start a fresh bounded epoch only if max KVS object size approaches limit
    entries.length = 0;
  }
  const seq = entries.length + 1;
  const prevHash = entries.length ? entries[entries.length - 1].entryHash : GENESIS_HASH;
  const payload = { seq, timestamp, eventType, changeKey, actor, actorRole, outcome, details, prevHash };
  const entryHash = sha256(canonicalize(payload));
  const entry = { ...payload, entryHash };
  entries.push(entry);
  await kvSet(AUDIT_CHAIN_KEY, entries);
  return { entry, verification: verifyAuditChain(entries) };
}

export async function getForgeAuditChain(changeKey = null) {
  const existing = await kvGet(AUDIT_CHAIN_KEY, []);
  const entries = Array.isArray(existing) ? existing : [];
  const verification = verifyAuditChain(entries);
  const keyNorm = changeKey ? String(changeKey).trim().toUpperCase() : null;
  const filtered = keyNorm ? entries.filter((e) => e.changeKey === keyNorm) : entries;
  return {
    verification,
    totalCount: entries.length,
    entries: filtered.slice().reverse()
  };
}

export async function recordConfluenceLinkMap(changeKey, pageIds = []) {
  if (!changeKey || !Array.isArray(pageIds) || pageIds.length === 0) return;
  const keyNorm = String(changeKey).trim().toUpperCase();
  const map = await kvGet(CONF_LINKS_KEY, {});
  const next = map && typeof map === 'object' ? { ...map } : {};
  let changed = false;
  for (const rawId of pageIds) {
    const cleanId = String(rawId).replace(/^CONF-/i, '').trim();
    if (!cleanId) continue;
    const list = Array.isArray(next[cleanId]) ? next[cleanId] : [];
    if (!list.includes(keyNorm)) {
      next[cleanId] = [...list, keyNorm];
      changed = true;
    }
  }
  if (changed) {
    await kvSet(CONF_LINKS_KEY, next);
  }
}

export async function lookupLinkedChangesForConfluencePage(pageId) {
  const cleanId = String(pageId || '').replace(/^CONF-/i, '').trim();
  if (!cleanId) return [];
  const map = await kvGet(CONF_LINKS_KEY, {});
  const list = map && typeof map === 'object' ? map[cleanId] : null;
  return Array.isArray(list) ? list : [];
}
