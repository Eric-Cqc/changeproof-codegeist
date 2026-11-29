import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as forgeEntry from '../src/forgeEntry.js';
import { createWorkbenchServer } from '../server/workbench-server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

test('Forge manifest.yml declares required Codegeist 2026 modules and matches exported handlers', async () => {
  const manifestText = await fs.readFile(path.join(ROOT, 'manifest.yml'), 'utf8');
  assert.match(manifestText, /name:\s*nodejs22\.x/);
  assert.match(manifestText, /jira:issuePanel:/);
  assert.match(manifestText, /jira:projectPage:/);
  assert.match(manifestText, /confluence:contentBylineItem:/);
  assert.match(manifestText, /rovo:agent:/);
  assert.match(manifestText, /rovo:skill:/);
  assert.match(manifestText, /rovo:mcp:/);
  assert.match(manifestText, /app:\s*[\s\S]*rovo:/);

  // Ensure every handler referenced in manifest.yml is exported by src/forgeEntry.js
  const handlerMatches = [...manifestText.matchAll(/handler:\s*forgeEntry\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  assert.ok(handlerMatches.length >= 6);
  for (const fnName of handlerMatches) {
    assert.equal(typeof forgeEntry[fnName], 'function', `Expected src/forgeEntry.js to export ${fnName}`);
  }

  // Ensure referenced Rovo SKILL.md exists
  const skillText = await fs.readFile(path.join(ROOT, 'src/skills/changeproof-review/SKILL.md'), 'utf8');
  assert.match(skillText, /verify_change_readiness/);
});

test('Local Workbench HTTP server serves UI, REST APIs, waiver enforcement, tamper verification, and /api/mcp', async () => {
  const { server } = createWorkbenchServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. UI HTML
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /LOCAL SIMULATOR/);

    // 2. Queue & single change evaluation
    const listRes = await fetch(`${baseUrl}/api/changes`);
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.equal(listData.changes.length, 3);

    // 3. Reject waiving non-waivable ADR/Security gate on CHG-402 (HTTP 403)
    const illegalWaiverRes = await fetch(`${baseUrl}/api/changes/CHG-402/waivers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        checkId: 'ADR_POLICY_CONTRADICTION',
        approver: 'cab@acme.example',
        approverRole: 'CAB Chair',
        justification: 'Attempting illegal waiver'
      })
    });
    assert.equal(illegalWaiverRes.status, 403);

    // 4. Accept valid waiver on CHG-419 (HTTP 201)
    const validWaiverRes = await fetch(`${baseUrl}/api/changes/CHG-419/waivers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        checkId: 'GHOST_ROLLBACK_VERIFICATION',
        approver: 'sarah.lin@acme-fintech.example',
        approverRole: 'Principal SRE',
        justification: 'Staging rollback verified.'
      })
    });
    assert.equal(validWaiverRes.status, 201);
    const validWaiverBody = await validWaiverRes.json();
    assert.equal(validWaiverBody.evaluation.counts.waived, 1);

    // 5. MCP JSON-RPC 2.0 over HTTP
    const mcpListRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    });
    assert.equal(mcpListRes.status, 200);
    const mcpList = await mcpListRes.json();
    assert.equal(mcpList.result.tools.length, 5);

    const mcpCallRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'verify_change_readiness', arguments: { changeKey: 'CHG-402' } }
      })
    });
    assert.equal(mcpCallRes.status, 200);
    const mcpCall = await mcpCallRes.json();
    assert.equal(mcpCall.result.structuredContent.verdict, 'BLOCKED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Standalone MCP stdio server completes JSON-RPC 2.0 initialize, tools/list, and tools/call end-to-end', async () => {
  const child = spawn(process.execPath, [path.join(ROOT, 'mcp/stdio-server.js')], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'export_audit_dossier', arguments: { changeKey: 'CHG-425', format: 'json' } }
    }
  ];

  const responses = await new Promise((resolve, reject) => {
    const lines = [];
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) lines.push(JSON.parse(line));
        if (lines.length === requests.length) {
          child.stdin.end();
          resolve(lines);
        }
      }
    });
    child.stderr.on('data', (d) => reject(new Error(d.toString())));
    child.on('error', reject);
    for (const req of requests) {
      child.stdin.write(JSON.stringify(req) + '\n');
    }
  });

  assert.equal(responses[0].result.serverInfo.name, 'changeproof-governance-mcp');
  assert.equal(responses[1].result.tools.length, 5);
  assert.equal(responses[2].result.structuredContent.integrityValid, true);
  assert.equal(responses[2].result.structuredContent.dossier.verdict, 'READY_TO_SHIP');
});
