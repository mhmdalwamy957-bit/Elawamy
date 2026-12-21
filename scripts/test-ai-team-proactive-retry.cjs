#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');

(async () => {
  const { sendElaWamyProactiveProposal } = await import('./proactive-proposal-client.mjs');
  const { verifyElaWamyProposalRequest } = await import('../server/ai-team-proposal.js');
  const secret = 'test-secret-that-is-long-enough-for-hmac-validation';
  const fixedNow = Date.now();
  const waits = [];
  const requests = [];
  let nonceCounter = 0;
  const nonces = [
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002'
  ];

  const result = await sendElaWamyProactiveProposal({
    secret,
    slot: '4',
    now: () => fixedNow,
    createNonce: () => nonces[nonceCounter++],
    sleep: async milliseconds => { waits.push(milliseconds); },
    logger: { warn() {} },
    fetchImpl: async (url, options) => {
      requests.push({ url, options, body: JSON.parse(options.body) });
      if (requests.length === 1) {
        return {
          ok: false,
          status: 502,
          json: async () => ({
            error: 'AI_TEAM_PROPOSAL_FAILED',
            diagnosticCode: 'AI_PROVIDER_TRANSIENT_HTTP_429',
            retryable: true
          })
        };
      }
      return {
        ok: true,
        status: 201,
        json: async () => ({ ok: true, created: true, title: 'فكرة اختبار' })
      };
    }
  });

  assert.equal(result.attempts, 2);
  assert.equal(result.status, 201);
  assert.equal(result.data.created, true);
  assert.equal(requests.length, 2);
  assert.deepEqual(waits, [15_000]);
  assert.notEqual(
    requests[0].options.headers['x-elawamy-proposal-nonce'],
    requests[1].options.headers['x-elawamy-proposal-nonce']
  );

  for (const request of requests) {
    const headers = request.options.headers;
    assert.equal(request.body.source, 'github_actions');
    assert.equal(request.body.slot, '4');
    assert.equal(request.body.requestedAt, headers['x-elawamy-proposal-timestamp']);
    assert.equal(verifyElaWamyProposalRequest({
      secret,
      timestamp: headers['x-elawamy-proposal-timestamp'],
      nonce: headers['x-elawamy-proposal-nonce'],
      signature: headers['x-elawamy-proposal-signature'],
      body: request.body,
      now: fixedNow
    }), true);
  }

  let nonRetryCalls = 0;
  await assert.rejects(
    sendElaWamyProactiveProposal({
      secret,
      slot: '2',
      sleep: async () => {},
      logger: { warn() {} },
      fetchImpl: async () => {
        nonRetryCalls += 1;
        return { ok: false, status: 401, json: async () => ({ error: 'INVALID_SIGNATURE' }) };
      }
    }),
    /HTTP 401/
  );
  assert.equal(nonRetryCalls, 1, 'non-transient failures must not be retried');

  let rejectedRetryCalls = 0;
  await assert.rejects(
    sendElaWamyProactiveProposal({
      secret,
      slot: '3',
      sleep: async () => {},
      logger: { warn() {} },
      fetchImpl: async () => {
        rejectedRetryCalls += 1;
        return { ok: false, status: 502, json: async () => ({ retryable: false, error: 'unsafe failure' }) };
      }
    }),
    /HTTP 502/
  );
  assert.equal(rejectedRetryCalls, 1, 'server-declared non-retryable failures must not be retried');

  let networkCalls = 0;
  const networkResult = await sendElaWamyProactiveProposal({
    secret,
    slot: '1',
    sleep: async () => {},
    logger: { warn() {} },
    fetchImpl: async () => {
      networkCalls += 1;
      if (networkCalls === 1) throw new TypeError('temporary network failure');
      return { ok: true, status: 200, json: async () => ({ ok: true, skipped: true }) };
    }
  });
  assert.equal(networkResult.attempts, 2);
  assert.equal(networkCalls, 2);

  console.log('AI Team proactive workflow retry checks passed: fresh HMAC nonce, bounded retry, retryable-only HTTP handling, and transport recovery.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
