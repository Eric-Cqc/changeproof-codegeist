import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchLiveForgeSnapshot } from '../src/adapters/forge-live.js';

function apiFixture({ issueStatus = 200, linksStatus = 200, pageStatus = 200, links = [] } = {}) {
  const response = (status, body) => ({ ok: status === 200, status, json: async () => body });
  return {
    route: (strings, ...values) => strings.reduce((out, s, i) => out + s + (values[i] ?? ''), ''),
    default: { asUser: () => ({
      requestJira: async path => path.includes('/remotelink')
        ? response(linksStatus, links)
        : response(issueStatus, { key: 'CHG-425', fields: { created: '2026-01-01', updated: '2026-01-02', reporter: { displayName: 'Reporter' } } }),
      requestConfluence: async () => response(pageStatus, { id: '1', title: 'ADR' })
    }) }
  };
}

test('missing Jira fields and created/updated are not invented as status, tier, owner or change window', async () => {
  const snapshot = await fetchLiveForgeSnapshot('CHG-425', apiFixture());
  assert.equal(snapshot.changeRequest.status, 'Unknown');
  assert.equal(snapshot.changeRequest.serviceTier, 'Unknown');
  assert.equal(snapshot.changeRequest.owner, 'unassigned');
  assert.equal(snapshot.changeRequest.windowStart, null);
  assert.equal(snapshot.changeRequest.windowEnd, null);
});

test('issue and remote link failures are propagated, including permission denial', async () => {
  await assert.rejects(fetchLiveForgeSnapshot('CHG-425', apiFixture({ issueStatus: 403 })), /Jira API returned 403/);
  await assert.rejects(fetchLiveForgeSnapshot('CHG-425', apiFixture({ linksStatus: 403 })), /remote links API returned 403/);
  await assert.rejects(fetchLiveForgeSnapshot('CHG-425', apiFixture({ linksStatus: 500 })), /remote links API returned 500/);
});

test('denied Confluence evidence is marked inaccessible; other errors cannot disappear', async () => {
  const links = [{ object: { url: 'https://example.atlassian.net/wiki/pages/1', title: 'ADR' } }];
  const snapshot = await fetchLiveForgeSnapshot('CHG-425', apiFixture({ links, pageStatus: 403 }));
  assert.equal(snapshot.adrs[0].accessDenied, true);
  await assert.rejects(fetchLiveForgeSnapshot('CHG-425', apiFixture({ links, pageStatus: 500 })), /Confluence page API returned 500/);
});

test('429 rate limiting is not represented as empty successful evidence', async () => {
  await assert.rejects(fetchLiveForgeSnapshot('CHG-425', apiFixture({ linksStatus: 429 })), /remote links API returned 429/);
});

test('a runbook title, page edit date, code macro and keywords do not establish verified steps', async () => {
  const response = (body) => ({ ok: true, status: 200, json: async () => body });
  const api = {
    route: (strings, ...values) => strings.reduce((out, s, i) => out + s + (values[i] ?? ''), ''),
    default: { asUser: () => ({
      requestJira: async path => path.includes('remotelink')
        ? response([{ object: { url: 'https://example.atlassian.net/wiki/pages/1', title: 'Rollback Runbook' } }])
        : response({key:'CHG-425',fields:{labels:[]}}),
      requestConfluence: async () => response({id:'1',title:'Rollback Runbook',version:{createdAt:'2026-11-28T00:00:00Z'},body:{storage:{value:'<ac:structured-macro ac:name="code">TBD verify</ac:structured-macro>'}}})
    }) }
  };
  const snapshot=await fetchLiveForgeSnapshot('CHG-425', api);
  assert.equal(snapshot.rollbackRunbook.lastVerifiedAt,null);
  assert.equal(snapshot.rollbackRunbook.hasExecutableSteps,null);
  assert.equal(snapshot.rollbackRunbook.hasVerificationProbe,null);
});
