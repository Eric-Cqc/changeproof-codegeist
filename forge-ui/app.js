import { invoke } from '@forge/bridge';
const form = document.querySelector('#issue-form');
const state = document.querySelector('#state');
const output = document.querySelector('#output');
let latestRequest = 0;
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const request = ++latestRequest;
  const changeKey = document.querySelector('#issue-key').value.trim();
  const button = form.querySelector('button'); button.disabled = true;
  state.textContent = 'Checking evidence available to your account…'; output.textContent = '';
  try {
    const result = await invoke('evaluateChange', { changeKey });
    if (request !== latestRequest) return;
    state.textContent = `${result.changeKey}: ${result.verdict}. Live coverage is incomplete; this is not approval.`;
    output.textContent = JSON.stringify({ checks: result.checks, verificationLimits: result.verificationLimits }, null, 2);
  } catch (err) {
    if (request !== latestRequest) return;
    state.textContent = 'Unable to evaluate. Confirm the issue key and your access, then try again.';
    output.textContent = String(err?.message || err);
  } finally { if (request === latestRequest) button.disabled = false; }
});
