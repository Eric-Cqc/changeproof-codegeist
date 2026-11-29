/**
 * ChangeProof Model Context Protocol (MCP) JSON-RPC 2.0 Core Handler
 *
 * Exposes the exact same 5 deterministic Forge actions declared under `rovo:mcp`
 * in `manifest.yml` via standard MCP JSON-RPC 2.0 (`initialize`, `tools/list`,
 * `tools/call`). Powers both:
 * 1. `mcp/stdio-server.js` (usable by Claude Code / Cursor / Codex / CLI agents)
 * 2. `POST /api/mcp` on the local workbench HTTP server.
 */

import {
  verifyChangeReadinessAction,
  detectAdrContradictionsAction,
  inspectRollbackRunbookAction,
  checkBlastRadiusCollisionsAction,
  exportAuditDossierAction
} from '../src/index.js';

export const MCP_TOOLS = [
  {
    name: 'verify_change_readiness',
    description:
      'Run all 6 deterministic ChangeProof checks (ADR contradictions, ghost-rollback, PR-to-Jira linkage, blast-radius incidents, prompt-injection guard, SoD/CI attestation) and return an evidence-anchored verdict.',
    inputSchema: {
      type: 'object',
      properties: {
        changeKey: {
          type: 'string',
          description: 'JSM / Jira Change Request key (e.g., CHG-402, CHG-419, CHG-425).'
        }
      },
      required: ['changeKey']
    }
  },
  {
    name: 'detect_adr_contradictions',
    description:
      'Check linked Bitbucket PR file paths and migration/code diffs against machine-checkable invariants in approved Confluence ADRs.',
    inputSchema: {
      type: 'object',
      properties: {
        changeKey: { type: 'string', description: 'JSM / Jira Change Request key.' }
      },
      required: ['changeKey']
    }
  },
  {
    name: 'inspect_rollback_runbook',
    description:
      'Verify linked Confluence rollback runbook freshness SLA (<=90d), target service alignment, executable steps, and placeholder prose ("Ghost Rollback").',
    inputSchema: {
      type: 'object',
      properties: {
        changeKey: { type: 'string', description: 'JSM / Jira Change Request key.' }
      },
      required: ['changeKey']
    }
  },
  {
    name: 'check_blast_radius_collisions',
    description:
      'Traverse service dependency graph to detect active P1/P2 incidents and overlapping deployment windows on shared blast-radius services while filtering unrelated calendar noise.',
    inputSchema: {
      type: 'object',
      properties: {
        changeKey: { type: 'string', description: 'JSM / Jira Change Request key.' }
      },
      required: ['changeKey']
    }
  },
  {
    name: 'export_audit_dossier',
    description:
      'Generate a canonical JSON or Markdown audit dossier with an unkeyed SHA-256 content checksum (not a cryptographic signature) binding inspected artifact snapshots, gate verdicts, and recorded waivers.',
    inputSchema: {
      type: 'object',
      properties: {
        changeKey: { type: 'string', description: 'JSM / Jira Change Request key.' },
        format: {
          type: 'string',
          enum: ['json', 'markdown'],
          description: 'Export format (json or markdown).'
        }
      },
      required: ['changeKey']
    }
  }
];

/**
 * Handle a single MCP JSON-RPC 2.0 request object.
 * @param {object} rpcRequest
 * @param {object} store
 */
export async function handleMcpRequest(rpcRequest, store) {
  const id = rpcRequest?.id ?? null;
  const method = rpcRequest?.method;
  const params = rpcRequest?.params || {};

  if (!rpcRequest || rpcRequest.jsonrpc !== '2.0' || !method) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' }
    };
  }

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'changeproof-governance-mcp',
            version: '1.0.0'
          }
        }
      };
    }

    if (method === 'notifications/initialized') {
      return null; // notification requires no response
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS }
      };
    }

    if (method === 'tools/call') {
      const toolName = params.name;
      const args = params.arguments || {};
      let data;

      switch (toolName) {
        case 'verify_change_readiness':
          data = await verifyChangeReadinessAction(args, store);
          break;
        case 'detect_adr_contradictions':
          data = await detectAdrContradictionsAction(args, store);
          break;
        case 'inspect_rollback_runbook':
          data = await inspectRollbackRunbookAction(args, store);
          break;
        case 'check_blast_radius_collisions':
          data = await checkBlastRadiusCollisionsAction(args, store);
          break;
        case 'export_audit_dossier':
          data = await exportAuditDossierAction(args, store);
          break;
        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unknown MCP tool: ${toolName}` }
          };
      }

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: typeof data?.markdown === 'string' ? data.markdown : JSON.stringify(data, null, 2)
            }
          ],
          structuredContent: data
        }
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${method}` }
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : String(err)
      }
    };
  }
}
