import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('late result from earlier issue cannot overwrite the newer result', async () => {
  let submit;
  const button = { disabled: false };
  const form = { addEventListener: (_, callback) => { submit = callback; }, querySelector: () => button };
  const key = { value: 'CHG-1' }, state = {}, output = {};
  const pending = [];
  const elements = { '#issue-form': form, '#issue-key': key, '#state': state, '#output': output };
  const code = (await readFile(new URL('../forge-ui/app.js', import.meta.url), 'utf8')).replace("import { invoke } from '@forge/bridge';", '');
  vm.runInNewContext(code, { document: { querySelector: selector => elements[selector] }, invoke: () => new Promise(resolve => pending.push(resolve)) });
  const first = submit({ preventDefault() {} });
  key.value = 'CHG-2';
  const second = submit({ preventDefault() {} });
  pending[1]({ changeKey: 'CHG-2', verdict: 'BLOCKED', checks: [], verificationLimits: [] });
  await second;
  pending[0]({ changeKey: 'CHG-1', verdict: 'BLOCKED', checks: [], verificationLimits: [] });
  await first;
  assert.match(state.textContent, /^CHG-2:/);
  assert.equal(button.disabled, false);
});
