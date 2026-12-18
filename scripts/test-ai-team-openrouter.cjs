'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    buildElaWamyOpenRouterModelFallbacks,
    getElaWamyOpenRouterFreeFallbackDefaults,
    selectElaWamyOpenRouterFreeZdrModels,
    discoverElaWamyOpenRouterFreeZdrModels,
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




  const makeCatalogModel = (id, overrides = {}) => ({
    id,
    canonical_slug: id,
    pricing: { prompt: '0', completion: '0' },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    supported_parameters: ['max_tokens', 'temperature', 'reasoning'],
    ...overrides
  });
  const makeZdrEndpoint = (model_id, overrides = {}) => ({
    model_id,
    provider_name: 'test-provider',
    tag: 'test/provider',
    pricing: { prompt: '0', completion: '0' },
    supported_parameters: ['max_tokens', 'temperature', 'reasoning'],
    safety_retention: false,
    ...overrides
  });

  const catalogModels = [
    makeCatalogModel('provider/popular-zdr:free'),
    makeCatalogModel('provider/preferred-zdr:free'),
    makeCatalogModel('provider/second-zdr:free'),
    makeCatalogModel('nvidia/nemotron-3.5-lightning:free'),
    makeCatalogModel('google/gemma-4-31b-it:free'),
    makeCatalogModel('provider/paid-zero-model'),
    makeCatalogModel('provider/paid-prompt-model:free', {
      pricing: { prompt: '0.000001', completion: '0' }
    }),
    makeCatalogModel('provider/no-reasoning:free', {
      supported_parameters: ['max_tokens', 'temperature']
    }),
    makeCatalogModel('provider/image-only:free', {
      architecture: { input_modalities: ['image'], output_modalities: ['text'] }
    })
  ];
  const zdrEndpoints = [
    makeZdrEndpoint('provider/popular-zdr:free'),
    makeZdrEndpoint('provider/preferred-zdr:free'),
    makeZdrEndpoint('provider/second-zdr:free'),
    makeZdrEndpoint('nvidia/nemotron-3.5-lightning:free', { safety_retention: true }),
    makeZdrEndpoint('google/gemma-4-31b-it:free', { safety_retention: true }),
    makeZdrEndpoint('provider/paid-zero-model', {
      pricing: { prompt: '0', completion: '0.0001' }
    }),
    makeZdrEndpoint('provider/paid-prompt-model:free', {
      pricing: { prompt: '0.000001', completion: '0' }
    }),
    makeZdrEndpoint('provider/no-reasoning:free', {
      supported_parameters: ['max_tokens', 'temperature']
    }),
    makeZdrEndpoint('provider/image-only:free')
  ];

  assert.deepEqual(
    selectElaWamyOpenRouterFreeZdrModels(catalogModels, {
      preferredModels: ['provider/preferred-zdr:free', 'provider/missing:free'],
      zdrEndpoints
    }),
    ['provider/preferred-zdr:free', 'provider/popular-zdr:free', 'provider/second-zdr:free'],
    'Only account-visible, free, text models whose every ZDR endpoint is strict and parameter-compatible may be selected.'
  );

  assert.deepEqual(
    selectElaWamyOpenRouterFreeZdrModels(catalogModels, {
      preferredModels: ['nvidia/nemotron-3.5-lightning:free'],
      zdrEndpoints
    }),
    ['provider/popular-zdr:free', 'provider/preferred-zdr:free', 'provider/second-zdr:free'],
    'A preferred model without a strict endpoint must be ignored.'
  );

  let userModelCalls = 0;
  let zdrEndpointCalls = 0;
  const fakeCatalogFetch = async (requestUrl, options) => {
    const parsedUrl = new URL(requestUrl);
    if (parsedUrl.pathname === '/api/v1/models/user') {
      userModelCalls += 1;
      assert.equal(parsedUrl.searchParams.get('limit'), '1000');
      assert.equal(parsedUrl.searchParams.get('offset'), '0');
      assert.equal(options.headers.Authorization, 'Bearer test-openrouter-key');
      return { ok: true, status: 200, json: async () => ({ data: catalogModels }) };
    }
    if (parsedUrl.pathname === '/api/v1/endpoints/zdr') {
      zdrEndpointCalls += 1;
      assert.equal(parsedUrl.origin, 'https://openrouter.ai');
      assert.equal(options.headers.Authorization, 'Bearer test-openrouter-key', 'Authenticate the ZDR endpoint catalogue request.');
      return { ok: true, status: 200, json: async () => ({ data: zdrEndpoints }) };
    }
    throw new Error('Unexpected OpenRouter catalog URL: ' + requestUrl);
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
  assert.equal(userModelCalls, 2, 'Account-filtered model catalogue should refresh only when cache is disabled or expires.');
  assert.equal(zdrEndpointCalls, 2, 'The authoritative ZDR endpoint list should refresh with the account catalogue.');

  await assert.rejects(
    discoverElaWamyOpenRouterFreeZdrModels({
      apiKey: 'test-openrouter-key',
      fetchImpl: async requestUrl => {
        const path = new URL(requestUrl).pathname;
        if (path === '/api/v1/models/user') {
          return { ok: true, status: 200, json: async () => ({ data: catalogModels }) };
        }
        return { ok: true, status: 200, json: async () => ({ data: [] }) };
      },
      cacheTtlMs: 0
    }),
    error => error.code === 'OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE' &&
      error.status === 404 &&
      /strict ZDR-only endpoints/.test(error.message)
  );

  await assert.rejects(
    discoverElaWamyOpenRouterFreeZdrModels({
      apiKey: 'test-openrouter-key',
      fetchImpl: async requestUrl => {
        const path = new URL(requestUrl).pathname;
        if (path === '/api/v1/models/user') {
          return { ok: false, status: 403, json: async () => ({ error: { message: 'forbidden' } }) };
        }
        return { ok: true, status: 200, json: async () => ({ data: zdrEndpoints }) };
      },
      cacheTtlMs: 0
    }),
    error => error.code === 'OPENROUTER_ZDR_CATALOG_UNAVAILABLE' && error.status === 403
  );

  const serverSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/server.js'), 'utf8');
  assert.match(serverSource, /isElaWamyAiProviderRetryableStatus\(providerResponse\.status\)/);
  assert.match(serverSource, /batchStart \+= 4/);
  assert.match(serverSource, /await discoverElaWamyOpenRouterFreeZdrModels/);
  const openRouterSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/ai-team-openrouter.js'), 'utf8');
  assert.match(openRouterSource, /https:\/\/openrouter\.ai\/api\/v1\/models\/user/);
  assert.match(openRouterSource, /https:\/\/openrouter\.ai\/api\/v1\/endpoints\/zdr/);
  assert.match(openRouterSource, /endpoint\?\.safety_retention === false/);
  assert.match(openRouterSource, /OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE/);
  assert.match(serverSource, /data_collection:\s*'deny'/);
  assert.match(serverSource, /zdr:\s*true/);
  assert.match(serverSource, /require_parameters:\s*true/);
  assert.match(serverSource, /max_price:\s*\{\s*prompt:\s*0,\s*completion:\s*0\s*\}/);
  assert.match(serverSource, /OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE/);
  assert.match(serverSource, /OpenRouter independent review unavailable/);
  assert.doesNotMatch(serverSource, /Gemini remains the no-payment fallback/);

  assert.match(serverSource, /const maxAttempts = 2;[\s\S]*?35_000/);
  assert.match(serverSource, /const maxAttempts = 2;[\s\S]*?30_000/);

  console.log('AI Team OpenRouter fallback tests passed: account-filtered model discovery, strict ZDR endpoint verification, safety-retention rejection, free-only pricing, and cached catalog.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
