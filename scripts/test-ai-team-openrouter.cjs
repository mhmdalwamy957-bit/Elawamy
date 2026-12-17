'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    buildElaWamyOpenRouterModelFallbacks,
    getElaWamyOpenRouterFreeFallbackDefaults,
    isElaWamyOpenRouterRetryableStatus,
    getElaWamyOpenRouterRetryDelayMs,
    isElaWamyAiProviderRetryableStatus,
    getElaWamyAiProviderRetryDelayMs,
    isElaWamyOpenRouterZdrPolicyUnavailable
  } = await import('../server/ai-team-openrouter.js');

  assert.equal(isElaWamyOpenRouterRetryableStatus(429), true);
  assert.equal(isElaWamyOpenRouterRetryableStatus(503), true);
  assert.equal(isElaWamyOpenRouterRetryableStatus(401), false);
  assert.equal(isElaWamyOpenRouterRetryableStatus(402), false);
  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 1 }), 1800);
  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 2 }), 4500);
  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 1, retryAfter: '3' }), 3000);
  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 1, retryAfter: '999' }), 10000);

  const defaults = getElaWamyOpenRouterFreeFallbackDefaults();
  assert.ok(defaults.length >= 2);
  assert.ok(defaults.every(model => model.endsWith(':free')));

  const chain = buildElaWamyOpenRouterModelFallbacks();
  assert.equal(chain[0], 'meta/muse-ember-1.1:free');
  assert.equal(chain.length, 3, 'OpenRouter accepts no more than three total model entries.');
  assert.ok(chain.length > 1);
  assert.ok(chain.slice(1).every(model => model.endsWith(':free')));
  assert.deepEqual(
    buildElaWamyOpenRouterModelFallbacks('openrouter/free', [
      'mistralai/mistral-small-3.1-24b-instruct:free',
      'google/gemma-4-31b-it:free',
      'nvidia/nemotron-3.5-lightning:free'
    ]),
    [
      'openrouter/free',
      'mistralai/mistral-small-3.1-24b-instruct:free',
      'google/gemma-4-31b-it:free'
    ],
    'The primary plus fallbacks must be capped at three models.'
  );

  assert.deepEqual(
    buildElaWamyOpenRouterModelFallbacks('openrouter/free', [
      'google/gemma-4-31b-it:free',
      'google/gemma-4-31b-it:free'
    ]),
    ['openrouter/free', 'google/gemma-4-31b-it:free']
  );

  assert.equal(
    buildElaWamyOpenRouterModelFallbacks()[0],
    'meta/muse-ember-1.1:free',
    'The default primary model must be the specifically selected free model, not the random free router.'
  );

  assert.throws(
    () => buildElaWamyOpenRouterModelFallbacks('openrouter/free', ['openai/gpt-5']),
    /only model IDs ending in :free/
  );
  assert.throws(
    () => buildElaWamyOpenRouterModelFallbacks('openai/gpt-5'),
    /must be openrouter\/free or a :free model ID/
  );


  assert.equal(isElaWamyAiProviderRetryableStatus(408), true);
  assert.equal(isElaWamyAiProviderRetryableStatus(429), true);
  assert.equal(isElaWamyAiProviderRetryableStatus(503), true);
  assert.equal(isElaWamyAiProviderRetryableStatus(504), true);
  assert.equal(isElaWamyAiProviderRetryableStatus(401), false);
  assert.equal(getElaWamyAiProviderRetryDelayMs({ attempt: 1 }), 900);
  assert.equal(getElaWamyAiProviderRetryDelayMs({ attempt: 2 }), 1800);
  assert.equal(getElaWamyAiProviderRetryDelayMs({ attempt: 3 }), 3600);
  assert.equal(getElaWamyAiProviderRetryDelayMs({ attempt: 1, retryAfter: '3' }), 3000);
  assert.equal(getElaWamyAiProviderRetryDelayMs({ attempt: 1, retryAfter: '1.5' }), 1500);
  assert.equal(getElaWamyAiProviderRetryDelayMs({ attempt: 1, retryAfter: '999' }), 8000);
  assert.equal(isElaWamyOpenRouterZdrPolicyUnavailable({
    status: 404,
    message: 'No endpoints found matching your data policy (Zero data retention).'
  }), true);
  assert.equal(isElaWamyOpenRouterZdrPolicyUnavailable({
    status: 404,
    message: 'Repository not found'
  }), false);
  assert.equal(isElaWamyOpenRouterZdrPolicyUnavailable({
    status: 503,
    message: 'No endpoints found matching your data policy'
  }), false);



  const serverSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/server.js'), 'utf8');
  assert.match(serverSource, /isElaWamyAiProviderRetryableStatus\(providerResponse\.status\)/);
  assert.match(serverSource, /batchStart \+= 4/);
  assert.match(serverSource, /OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE/);
  assert.match(serverSource, /OpenRouter independent review unavailable/);
  assert.doesNotMatch(serverSource, /Gemini remains the no-payment fallback/);

  assert.match(serverSource, /const maxAttempts = 2;[\s\S]*?35_000/);
  assert.match(serverSource, /const maxAttempts = 2;[\s\S]*?30_000/);

  console.log('AI Team OpenRouter fallback tests passed: free-only model chain and paid-model rejection.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
