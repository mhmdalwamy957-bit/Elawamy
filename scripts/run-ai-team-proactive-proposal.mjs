import { sendElaWamyProactiveProposal } from './proactive-proposal-client.mjs';

const secret = process.env.AI_TEAM_PUBLISH_HMAC_SECRET || '';
const eventName = String(process.env.GITHUB_EVENT_NAME || '');
const repositoryDispatch = eventName === 'repository_dispatch';
const manual = eventName === 'workflow_dispatch' || repositoryDispatch;

const scheduleSlots = new Map([
  ['17 1 * * *', '0'],
  ['17 3 * * *', '1'],
  ['17 5 * * *', '2'],
  ['17 7 * * *', '3'],
  ['17 9 * * *', '4'],
  ['17 11 * * *', '5'],
  ['17 13 * * *', '6'],
  ['17 15 * * *', '7'],
  ['17 17 * * *', '8'],
  ['17 19 * * *', '9']
]);

if (repositoryDispatch && process.env.GITHUB_EVENT_ACTION !== 'elawamy-ai-team-manual-proposal') {
  throw new Error('Unexpected repository dispatch action.');
}

const scheduledSlot = scheduleSlots.get(process.env.GITHUB_EVENT_SCHEDULE || '');
const manualSlot = repositoryDispatch
  ? String(process.env.PROPOSAL_SLOT_PAYLOAD || '')
  : String(process.env.PROPOSAL_SLOT_INPUT || '');
const slot = manual ? manualSlot : scheduledSlot;

if (manual && slot !== 'manual') throw new Error('Unexpected manual proposal slot.');
if (!manual && slot === undefined) throw new Error('Unexpected or missing scheduled slot.');

const result = await sendElaWamyProactiveProposal({ secret, slot, manual });
const data = result.data || {};
console.log(JSON.stringify({
  created: data.created === true,
  skipped: data.skipped === true,
  title: String(data.title || ''),
  reason: String(data.reason || ''),
  attempts: result.attempts
}));
