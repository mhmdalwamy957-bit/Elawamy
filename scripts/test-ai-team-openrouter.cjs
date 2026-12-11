'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    buildElaWamyOpenRouterModelFallbacks,
    getElaWamyOpenRouterFreeFallbackDefaults
  } = await import('../server/ai-team-openrouter.js');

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

  console.log('AI Team OpenRouter fallback tests passed: free-only model chain and paid-model rejection.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
