'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    buildElaWamyOpenRouterModelFallbacks,
    getElaWamyOpenRouterFreeFallbackDefaults,
    selectElaWamyOpenRouterFreeZdrModels,
    discoverElaWamyOpenRouterFreeZdrModels,
    isElaWamyOpenRouterRetryableStatus,
    isElaWamyOpenRouterRetryableError,
    getElaWamyOpenRouterRetryDelayMs,
    isElaWamyAiProviderRetryableStatus,
    getElaWamyAiProviderRetryDelayMs,
    isElaWamyOpenRouterZdrPolicyUnavailable
  } = await import('../server/ai-team-openrouter.js');

  assert.equal(isElaWamyOpenRouterRetryableStatus(429), true);
  assert.equal(isElaWamyOpenRouterRetryableStatus(503), true);
  assert.equal(isElaWamyOpenRouterRetryableStatus(401), false);
  assert.equal(isElaWamyOpenRouterRetryableStatus(402), false);
  assert.equal(isElaWamyOpenRouterRetryableError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })), true);
  assert.equal(isElaWamyOpenRouterRetryableError(Object.assign(new TypeError('network timeout'), { code: 'ETIMEDOUT' })), true);
  assert.equal(isElaWamyOpenRouterRetryableError(Object.assign(new Error('provider timeout'), { name: 'TimeoutError' })), true);
  assert.equal(isElaWamyOpenRouterRetryableError(Object.assign(new Error('rate limit'), { status: 429 })), true);
  assert.equal(isElaWamyOpenRouterRetryableError(Object.assign(new Error('invalid API key'), { status: 401 })), false);
  assert.equal(isElaWamyOpenRouterRetryableError(Object.assign(new Error('invalid request'), { status: 400, name: 'TypeError' })), false);

  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 1 }), 1800);
  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 2 }), 4500);
  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 1, retryAfter: '3' }), 3000);
  assert.equal(getElaWamyOpenRouterRetryDelayMs({ attempt: 1, retryAfter: '999' }), 10000);

  const defaults = getElaWamyOpenRouterFreeFallbackDefaults();
  assert.ok(defaults.length >= 2);
  assert.ok(defaults.every(model => model === 'openrouter/free' || model.endsWith(':free')));

  const chain = buildElaWamyOpenRouterModelFallbacks();
  assert.equal(chain[0], 'openrouter/free');
  assert.ok(chain.length > 1);
  assert.ok(chain.length <= 80, 'The default free fallback list stays within the configured 80-model ceiling.');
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
      'google/gemma-4-31b-it:free',
      'nvidia/nemotron-3.5-lightning:free'
    ],
    'The primary model and configured free fallbacks are preserved up to the 80-model cap.'
  );

  assert.deepEqual(
    buildElaWamyOpenRouterModelFallbacks('openrouter/free', [
      'google/gemma-4-31b-it:free',
      'google/gemma-4-31b-it:free'
    ]),
    ['openrouter/free', 'google/gemma-4-31b-it:free']
  );

  const eightyConfiguredModels = Array.from({ length: 100 }, (_, index) => 'pool/model-' + index + ':free');
  const eightyFallbackChain = buildElaWamyOpenRouterModelFallbacks('openrouter/free', eightyConfiguredModels);
  assert.equal(eightyFallbackChain.length, 80, 'The configured failover list is capped at 80 free model routes.');
  assert.ok(eightyFallbackChain.every(model => model === 'openrouter/free' || model.endsWith(':free')));

  assert.equal(
    buildElaWamyOpenRouterModelFallbacks()[0],
    'openrouter/free',
    'The default primary model uses OpenRouter free routing so it can adapt to currently eligible free endpoints.'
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




  const makeCatalogModel = (id, overrides = {}) => ({
    id,
    pricing: { prompt: '0', completion: '0' },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    ...overrides
  });

  const catalogModels = [
    makeCatalogModel('provider/popular-zdr:free'),
    makeCatalogModel('provider/preferred-zdr:free'),
    makeCatalogModel('provider/second-zdr:free'),
    makeCatalogModel('provider/paid-zero-model'),
    makeCatalogModel('provider/paid-prompt-model:free', {
      pricing: { prompt: '0.000001', completion: '0' }
    }),
    makeCatalogModel('provider/image-only:free', {
      architecture: { input_modalities: ['image'], output_modalities: ['text'] }
    })
  ];

  const largeFreeCatalog = Array.from({ length: 100 }, (_, index) => makeCatalogModel('pool/model-' + index + ':free'));
  const selectedEightyModels = selectElaWamyOpenRouterFreeZdrModels(largeFreeCatalog, {
    preferredModels: ['openrouter/free'],
    maxModels: 80
  });
  assert.equal(selectedEightyModels.length, 80, 'Runtime discovery must expose at most 80 eligible free model routes.');

  const selectedThreeModels = selectElaWamyOpenRouterFreeZdrModels(largeFreeCatalog, {
    preferredModels: ['openrouter/free'],
    maxModels: 3
  });
  assert.equal(selectedThreeModels.length, 3, 'Every OpenRouter chat-completions request must stay within the provider limit of three models.');
  assert.equal(selectedThreeModels[0], 'openrouter/free', 'Keep the adaptive free router as the first model choice.');
  assert.ok(selectedThreeModels.every(model => model === 'openrouter/free' || model.endsWith(':free')));

  assert.deepEqual(
    selectElaWamyOpenRouterFreeZdrModels(catalogModels, {
      preferredModels: ['openrouter/free', 'provider/preferred-zdr:free', 'provider/missing:free']
    }),
    ['openrouter/free', 'provider/preferred-zdr:free', 'provider/popular-zdr:free', 'provider/second-zdr:free'],
    'The adaptive free router is preferred before all free text models proven by the ZDR-filtered catalogue.'
  );

  let discoveryCalls = 0;
  const fakeCatalogFetch = async (requestUrl, options) => {
    discoveryCalls += 1;
    const parsedUrl = new URL(requestUrl);
    assert.equal(parsedUrl.origin, 'https://openrouter.ai');
    assert.equal(parsedUrl.pathname, '/api/v1/models');
    assert.equal(parsedUrl.searchParams.get('zdr'), 'true');
    assert.equal(parsedUrl.searchParams.get('max_price'), '0');
    assert.equal(parsedUrl.searchParams.get('max_output_price'), '0');
    assert.equal(parsedUrl.searchParams.get('input_modalities'), 'text');
    assert.equal(parsedUrl.searchParams.get('output_modalities'), 'text');
    assert.equal(parsedUrl.searchParams.get('endpoints'), '/api/v1/chat/completions');
    assert.equal(parsedUrl.searchParams.get('supported_parameters'), 'max_tokens,temperature,reasoning');
    assert.equal(parsedUrl.searchParams.get('limit'), '1000');
    assert.equal(options.headers.Authorization, 'Bearer test-openrouter-key');
    return { ok: true, status: 200, json: async () => ({ data: catalogModels }) };
  };

  const discoveredModels = await discoverElaWamyOpenRouterFreeZdrModels({
    apiKey: 'test-openrouter-key',
    preferredModels: ['provider/preferred-zdr:free'],
    fetchImpl: fakeCatalogFetch,
    cacheTtlMs: 0
  });
  assert.deepEqual(discoveredModels, [
    'provider/preferred-zdr:free',
    'provider/popular-zdr:free',
    'provider/second-zdr:free'
  ]);

  const cachedFirst = await discoverElaWamyOpenRouterFreeZdrModels({
    apiKey: 'test-openrouter-key',
    fetchImpl: fakeCatalogFetch,
    cacheTtlMs: 60_000
  });
  const cachedSecond = await discoverElaWamyOpenRouterFreeZdrModels({
    apiKey: 'test-openrouter-key',
    fetchImpl: async () => { throw new Error('Cache should avoid another catalog request.'); },
    cacheTtlMs: 60_000
  });
  assert.deepEqual(cachedFirst, cachedSecond);
  assert.equal(discoveryCalls, 2, 'The dynamic ZDR catalog should be cached between requests.');

  await assert.rejects(
    discoverElaWamyOpenRouterFreeZdrModels({
      apiKey: 'test-openrouter-key',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
      cacheTtlMs: 0
    }),
    error => error.code === 'OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE' &&
      error.status === 404 &&
      /No endpoints found matching your data policy/.test(error.message)
  );

  await assert.rejects(
    discoverElaWamyOpenRouterFreeZdrModels({
      apiKey: 'test-openrouter-key',
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        json: async () => ({ error: { message: 'temporarily unavailable' } })
      }),
      cacheTtlMs: 0
    }),
    error => error.code === 'OPENROUTER_ZDR_CATALOG_UNAVAILABLE' && error.status === 503
  );

  const routerOnCatalogOutage = await discoverElaWamyOpenRouterFreeZdrModels({
    apiKey: 'test-openrouter-key',
    preferredModels: ['openrouter/free'],
    fetchImpl: async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: { message: 'temporarily unavailable' } })
    }),
    cacheTtlMs: 0
  });
  assert.deepEqual(routerOnCatalogOutage, ['openrouter/free'],
    'Use the constrained adaptive router when model discovery is unavailable; the live request still enforces ZDR and zero pricing.');

  await assert.rejects(
    discoverElaWamyOpenRouterFreeZdrModels({
      apiKey: 'test-openrouter-key',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ data: [makeCatalogModel('provider/paid-only')] }) }),
      cacheTtlMs: 0
    }),
    error => error.code === 'OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE'
  );

  const routerOnly = await discoverElaWamyOpenRouterFreeZdrModels({
    apiKey: 'test-openrouter-key',
    preferredModels: ['openrouter/free'],
    fetchImpl: async requestUrl => {
      const parsedUrl = new URL(requestUrl);
      assert.equal(parsedUrl.searchParams.get('zdr'), 'true');
      assert.equal(parsedUrl.searchParams.get('max_price'), '0');
      assert.equal(parsedUrl.searchParams.get('max_output_price'), '0');
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    },
    cacheTtlMs: 0
  });
  assert.deepEqual(routerOnly, ['openrouter/free'],
    'The adaptive free router should remain available even when the pinned free-model catalogue is empty.');

  const openRouterSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/ai-team-openrouter.js'), 'utf8');
  const serverSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/server.js'), 'utf8');
  assert.match(serverSource, /isElaWamyAiProviderRetryableStatus\(providerResponse\.status\)/);
  assert.match(serverSource, /batchStart \+= 4/);
  assert.match(serverSource, /isElaWamyOpenRouterRetryableError\(error\)/);
  assert.match(serverSource, /await discoverElaWamyOpenRouterFreeZdrModels/);
  assert.match(serverSource, /preferredModels,[\s\S]*?maxModels:\s*3/,
    'The live OpenRouter request must pass an explicit three-model ceiling to discovery.');
  assert.match(serverSource, /process\.env\.OPENROUTER_REVIEW_MODEL \|\| 'openrouter\/free'/);
  assert.match(serverSource, /data_collection:\s*'deny'/);
  assert.match(serverSource, /allow_fallbacks:\s*true/);
  assert.match(serverSource, /requestElaWamyGeminiTextPrimary/);
  assert.match(serverSource, /ELAWAMY_GEMINI_FREE_TIER_CONFIRMED !== 'true'/);
  assert.match(serverSource, /requestElaWamyOpenRouterFreeText\(options\)/);
  assert.match(serverSource, /isElaWamyGeminiFreeFailoverEligible/);
  assert.match(serverSource, /openrouter-free-pool/);
  assert.match(serverSource, /zdr:\s*true/);
  assert.match(serverSource, /require_parameters:\s*true/);
  assert.match(serverSource, /max_price:\s*\{\s*prompt:\s*0,\s*completion:\s*0\s*\}/);
  assert.match(openRouterSource, /max_output_price/);
  assert.match(openRouterSource, /MAX_FREE_FALLBACK_MODELS = 80/);
  assert.match(openRouterSource, /supported_parameters/);
  assert.match(openRouterSource, /endpoints/);
  assert.match(serverSource, /OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE/);
  assert.match(serverSource, /OpenRouter independent review unavailable/);
  assert.doesNotMatch(serverSource, /Gemini remains the no-payment fallback/);

  assert.match(serverSource, /const maxAttempts = 2;[\s\S]*?35_000/);
  assert.match(serverSource, /const maxAttempts = 2;[\s\S]*?30_000/);

  console.log('AI Team OpenRouter fallback tests passed: adaptive free routing, up to 80 free models, ZDR enforcement, zero-price routing, and Gemini outage failover.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
