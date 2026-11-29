#!/usr/bin/env node
/**
 * ChangeProof Standalone MCP Stdio Server (JSON-RPC 2.0 over newline-delimited stdin/stdout)
 *
 * Run locally: `npm run mcp` or `node mcp/stdio-server.js`
 * Mirrors the exact Forge `rovo:mcp` tool surface so third-party coding agents
 * (Claude Code, Cursor, Codex, Rovo Dev) can verify change compliance locally.
 */

import readline from 'node:readline';
import { createSandboxStore } from '../src/adapters/simulated-sandbox.js';
import { handleMcpRequest } from './protocol.js';

const store = createSandboxStore();

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON.' }
      }) + '\n'
    );
    return;
  }

  const response = await handleMcpRequest(req, store);
  if (response !== null) {
    process.stdout.write(JSON.stringify(response) + '\n');
  }
});
