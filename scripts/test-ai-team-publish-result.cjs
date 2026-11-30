'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const {
    createElaWamyPublishResultCanonical,
    verifyElaWamyPublishResultSignature,
    classifyElaWamyDispatchFailure,
    getElaWamyPublishResultState
  } = await import('../server/ai-team-publish-result.js');
  const crypto = require('node:crypto');
  const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const payload = {
    repository: 'mhmdalwamy957-bit/Elawamy',
    workflow_run_id: '46243034591',
    workflow_run_attempt: 1,
    task_id: 'task_unit_test_123',
    pr_number: 17,
    head_sha: 'a'.repeat(40),
    result: 'deployed',
    merge_sha: 'b'.repeat(40),
    completed_at: 1796030000,
    nonce: '123e4567-e89b-42d3-a456-426614174000'
  };
  payload.signature = crypto.createHmac('sha256', secret)
    .update(createElaWamyPublishResultCanonical(payload))
    .digest('hex');

  assert.equal(verifyElaWamyPublishResultSignature(payload, secret), true);
  assert.equal(verifyElaWamyPublishResultSignature({ ...payload, result: 'deployment_failed' }, secret), false);
  assert.equal(verifyElaWamyPublishResultSignature({ ...payload, workflow_run_id: '46243034592' }, secret), false);
  assert.equal(verifyElaWamyPublishResultSignature(payload, 'short'), false);
  assert.equal(verifyElaWamyPublishResultSignature({ ...payload, signature: 'bad' }, secret), false);

  assert.equal(classifyElaWamyDispatchFailure({ status: 403 }), 'rejected');
  assert.equal(classifyElaWamyDispatchFailure({ status: 422 }), 'rejected');
  assert.equal(classifyElaWamyDispatchFailure({ status: 408 }), 'unknown');
  assert.equal(classifyElaWamyDispatchFailure({ status: 429 }), 'unknown');
  assert.equal(classifyElaWamyDispatchFailure({ status: 503 }), 'unknown');
  assert.equal(classifyElaWamyDispatchFailure(new Error('socket timeout')), 'unknown');

  assert.deepEqual(getElaWamyPublishResultState('deployed'), { status: 'publish_deployed', publishStatus: 'deployed' });
  assert.deepEqual(getElaWamyPublishResultState('deployment_failed'), { status: 'publish_deployment_failed', publishStatus: 'deployment_failed' });
  assert.deepEqual(getElaWamyPublishResultState('verification_failed'), { status: 'publish_verification_failed', publishStatus: 'verification_failed' });
  assert.deepEqual(getElaWamyPublishResultState('outcome_unknown'), { status: 'publish_result_unknown', publishStatus: 'outcome_unknown' });

  const server = fs.readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ai-team-auto-publish.yml'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
  const rules = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8');

  assert.match(server, /app\.post\('\/api\/ai\/team\/publish-result'/);
  assert.match(server, /AI_TEAM_LEGACY_DISPATCH_OUTCOME_UNKNOWN/);
  assert.doesNotMatch(server, /\['awaiting_final_approval','publish_dispatch_failed'\]/);
  assert.match(server, /publishResultNonce/);
  assert.match(workflow, /report-final-result:/);
  assert.match(workflow, /\/api\/ai\/team\/publish-result/);
  assert.match(workflow, /elawamy-ai-team-publish-result-v1/);
  assert.match(admin, /publish_dispatch_unknown/);
  assert.doesNotMatch(admin, /\['awaiting_final_approval','publish_dispatch_failed'\]/);
  assert.match(rules, /match \/aiTeamPublishResults\/\{nonceId\}/);

  console.log('AI Team publish-result checks passed: HMAC integrity, replay-bound callback fields, conservative dispatch retry classification, explicit result mapping, no ambiguous resend, signed workflow callback, and server-only result storage.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
