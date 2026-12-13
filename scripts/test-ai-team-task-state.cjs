'use strict';

const assert = require('node:assert/strict');
(async () => {
  const { isElaWamyTaskDecisionAlreadyApplied } = await import('../server/ai-team-task-state.js');
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'rejected', decision: 'reject' }, 'reject'), true);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'rejected', decision: 'reject' }, 'approve'), false);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'preparing_pr', decision: 'approve' }, 'approve'), true);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'draft_pr_created', decision: 'approve', pullRequestNumber: 19 }, 'approve'), true);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'awaiting_final_approval', decision: 'approve', pullRequestNumber: 19 }, 'approve'), true);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'implementation_failed', decision: 'approve' }, 'approve'), false);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'pending_review' }, 'approve'), false);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'pending_review' }, 'reject'), false);
  assert.equal(isElaWamyTaskDecisionAlreadyApplied({ status: 'preparing_pr', decision: 'reject' }, 'approve'), false);
  console.log('AI Team task decision idempotency checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
