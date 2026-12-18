const DEFAULT_FREE_FALLBACK_MODELS = Object.freeze([
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free'
]);

const FREE_MODEL_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+:free$/;
const RETRYABLE_OPENROUTER_STATUSES = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export function isElaWamyOpenRouterRetryableStatus(status) {
  return RETRYABLE_OPENROUTER_STATUSES.has(Number(status));
}

export function getElaWamyOpenRouterRetryDelayMs({ attempt = 1, retryAfter = '' } = {}) {
  const raw = String(retryAfter || '').trim();
  let requestedMs = 0;
  if (/^\d+(?:\.\d+)?$/.test(raw)) requestedMs = Number(raw) * 1000;
  else if (raw) {
    const parsedAt = Date.parse(raw);
    if (Number.isFinite(parsedAt)) requestedMs = Math.max(0, parsedAt - Date.now());
  }
  const fallback = Number(attempt) <= 1 ? 1_800 : Number(attempt) === 2 ? 4_500 : 7_500;
  return Math.max(250, Math.min(10_000, requestedMs || fallback));
}

export function buildElaWamyOpenRouterModelFallbacks(primaryModel = 'meta/muse-ember-1.1:free', configuredModels) {
  const primary = String(primaryModel || 'meta/muse-ember-1.1:free').trim();
  if (primary !== 'openrouter/free' && !FREE_MODEL_PATTERN.test(primary)) {
    throw new Error('OPENROUTER_REVIEW_MODEL must be openrouter/free or a :free model ID');
  }

  const rawFallbacks = configuredModels === undefined
    ? DEFAULT_FREE_FALLBACK_MODELS
    : Array.isArray(configuredModels)
      ? configuredModels
      : String(configuredModels || '').split(',');

  const fallbacks = rawFallbacks
    .map(value => String(value || '').trim())
    .filter(Boolean);

  for (const candidate of fallbacks) {
    if (!FREE_MODEL_PATTERN.test(candidate)) {
      throw new Error('OPENROUTER_FREE_FALLBACK_MODELS accepts only model IDs ending in :free');
    }
  }

  return [...new Set([primary, ...fallbacks])].slice(0, 3);
}

export function getElaWamyOpenRouterFreeFallbackDefaults() {
  return [...DEFAULT_FREE_FALLBACK_MODELS];
}

const OPENROUTER_MODELS_API = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_ZDR_MODEL_CACHE_TTL_MS = 5 * 60_000;
let openRouterZdrModelCache = null;
let openRouterZdrModelDiscoveryInFlight = null;

function isZeroModelPrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value === 0;
  if (typeof value !== 'string' || !value.trim()) return false;
  return Number.isFinite(Number(value)) && Number(value) === 0;
}

const OPENROUTER_ZDR_ENDPOINTS_API = 'https://openrouter.ai/api/v1/endpoints/zdr';
const OPENROUTER_USER_MODELS_API = 'https://openrouter.ai/api/v1/models/user';
const OPENROUTER_ZDR_MODEL_CACHE_TTL_MS = 5 * 60_000;
let openRouterZdrModelCache = null;
let openRouterZdrModelDiscoveryInFlight = null;

function isZeroModelPrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value === 0;
  if (typeof value !== 'string' || !value.trim()) return false;
  return Number.isFinite(Number(value)) && Number(value) === 0;
}

function supportsReviewParameters(values) {
  const supported = new Set(Array.isArray(values) ? values : []);
  return ['max_tokens', 'temperature', 'reasoning'].every(parameter => supported.has(parameter));
}

function isStrictFreeZdrEndpoint(endpoint) {
  const pricing = endpoint?.pricing || {};
  return endpoint?.safety_retention === false &&
    isZeroModelPrice(pricing.prompt) &&
    isZeroModelPrice(pricing.completion) &&
    supportsReviewParameters(endpoint?.supported_parameters);
}

export function selectElaWamyOpenRouterFreeZdrModels(models, {
  preferredModels = [],
  maxModels = 3,
  zdrEndpoints = []
} = {}) {
  const endpointGroups = new Map();
  for (const endpoint of Array.isArray(zdrEndpoints) ? zdrEndpoints : []) {
    const modelId = String(endpoint?.model_id || '').trim();
    if (!modelId) continue;
    if (!endpointGroups.has(modelId)) endpointGroups.set(modelId, []);
    endpointGroups.get(modelId).push(endpoint);
  }

  const safeModels = (Array.isArray(models) ? models : []).filter(model => {
    const id = String(model?.id || '').trim();
    if (!FREE_MODEL_PATTERN.test(id)) return false;

    const pricing = model?.pricing || {};
    if (!isZeroModelPrice(pricing.prompt) || !isZeroModelPrice(pricing.completion)) return false;

    const architecture = model?.architecture || {};
    if (!Array.isArray(architecture.input_modalities) || !architecture.input_modalities.includes('text')) return false;
    if (!Array.isArray(architecture.output_modalities) || !architecture.output_modalities.includes('text')) return false;
    if (!supportsReviewParameters(model?.supported_parameters)) return false;

    const modelIds = [...new Set([id, String(model?.canonical_slug || '').trim()].filter(Boolean))];
    const matchingEndpoints = modelIds.flatMap(modelId => endpointGroups.get(modelId) || []);
    if (!matchingEndpoints.length) return false;

    // Every publicly ZDR-listed endpoint for this model must be strict ZDR,
    // free, and support the exact review parameters sent by this application.
    // This avoids routing a model whose alternate ZDR endpoint has safety retention.
    return matchingEndpoints.every(isStrictFreeZdrEndpoint);
  });

  const available = new Map(safeModels.map(model => [String(model.id).trim(), model]));
  const preferred = Array.isArray(preferredModels)
    ? preferredModels.map(value => String(value || '').trim()).filter(id => FREE_MODEL_PATTERN.test(id))
    : [];
  const ordered = [
    ...preferred.filter(id => available.has(id)),
    ...safeModels.map(model => String(model.id).trim())
  ];
  const unique = [...new Set(ordered)];
  const limit = Math.max(1, Math.min(3, Math.floor(Number(maxModels) || 3)));
  return unique.slice(0, limit);
}

async function fetchOpenRouterCatalog(url, { apiKey = '', fetchImpl, timeoutMs = 10_000, catalogName }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'Accept': 'application/json' };
    if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
    const response = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        'OpenRouter ' + catalogName + ' catalog returned HTTP ' + response.status + '.'
      );
      error.status = Number(response.status) || 503;
      error.code = 'OPENROUTER_ZDR_CATALOG_UNAVAILABLE';
      throw error;
    }
    if (!Array.isArray(data?.data)) {
      const error = new Error('OpenRouter ' + catalogName + ' catalog returned an invalid response.');
      error.status = 502;
      error.code = 'OPENROUTER_ZDR_CATALOG_INVALID';
      throw error;
    }
    return data.data;
  } catch (error) {
    if (error?.code) throw error;
    const unavailable = new Error(
      error?.name === 'AbortError'
        ? 'OpenRouter ' + catalogName + ' catalog discovery timed out.'
        : 'OpenRouter ' + catalogName + ' catalog could not be reached.'
    );
    unavailable.status = 503;
    unavailable.code = 'OPENROUTER_ZDR_CATALOG_UNAVAILABLE';
    throw unavailable;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchElaWamyOpenRouterFreeZdrCatalog({ apiKey, fetchImpl, timeoutMs = 10_000 }) {
  const [userModels, zdrEndpoints] = await Promise.all([
    fetchOpenRouterCatalog(
      OPENROUTER_USER_MODELS_API + '?limit=1000&offset=0',
      { apiKey, fetchImpl, timeoutMs, catalogName: 'account-filtered model' }
    ),
    fetchOpenRouterCatalog(
      OPENROUTER_ZDR_ENDPOINTS_API,
      { fetchImpl, timeoutMs, catalogName: 'strict ZDR endpoint' }
    )
  ]);
  return { models: userModels, endpoints: zdrEndpoints };
}

export async function discoverElaWamyOpenRouterFreeZdrModels({
  apiKey,
  preferredModels = [],
  fetchImpl = globalThis.fetch,
  now = Date.now,
  cacheTtlMs = OPENROUTER_ZDR_MODEL_CACHE_TTL_MS,
  timeoutMs = 10_000
} = {}) {
  const token = String(apiKey || '').trim();
  if (!token) {
    const error = new Error('OPENROUTER_API_KEY is required for account-filtered ZDR model discovery.');
    error.status = 503;
    error.code = 'OPENROUTER_NOT_CONFIGURED';
    throw error;
  }
  if (typeof fetchImpl !== 'function') {
    const error = new Error('OpenRouter model discovery requires fetch support.');
    error.status = 503;
    error.code = 'OPENROUTER_ZDR_CATALOG_UNAVAILABLE';
    throw error;
  }

  const currentTime = Number(now());
  const ttl = Math.max(0, Number(cacheTtlMs) || 0);
  let catalog = null;

  if (ttl > 0 && openRouterZdrModelCache && openRouterZdrModelCache.expiresAt > currentTime) {
    catalog = openRouterZdrModelCache.catalog;
  } else {
    if (!openRouterZdrModelDiscoveryInFlight) {
      openRouterZdrModelDiscoveryInFlight = fetchElaWamyOpenRouterFreeZdrCatalog({
        apiKey: token,
        fetchImpl,
        timeoutMs
      }).then(result => {
        if (ttl > 0) {
          openRouterZdrModelCache = {
            catalog: result,
            expiresAt: currentTime + ttl
          };
        }
        return result;
      }).finally(() => {
        openRouterZdrModelDiscoveryInFlight = null;
      });
    }
    catalog = await openRouterZdrModelDiscoveryInFlight;
  }

  const selected = selectElaWamyOpenRouterFreeZdrModels(catalog.models, {
    preferredModels,
    maxModels: 3,
    zdrEndpoints: catalog.endpoints
  });
  if (!selected.length) {
    const error = new Error(
      'No free text model is currently available to this OpenRouter key with strict ZDR-only endpoints and the required review parameters.'
    );
    error.status = 404;
    error.code = 'OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE';
    throw error;
  }
  return selected;
}

const RETRYABLE_AI_PROVIDER_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

export function isElaWamyAiProviderRetryableStatus(status) {
  return RETRYABLE_AI_PROVIDER_STATUSES.has(Number(status));
}

export function getElaWamyAiProviderRetryDelayMs({
  attempt = 1,
  retryAfter = '',
  baseDelayMs = 900,
  maxDelayMs = 8_000
} = {}) {
  const raw = String(retryAfter || '').trim();
  let requestedMs = 0;
  if (/^\d+(?:\.\d+)?$/.test(raw)) requestedMs = Number(raw) * 1000;
  else if (raw) {
    const parsedAt = Date.parse(raw);
    if (Number.isFinite(parsedAt)) requestedMs = Math.max(0, parsedAt - Date.now());
  }
  const safeAttempt = Math.max(1, Math.min(8, Math.floor(Number(attempt) || 1)));
  const fallback = Math.max(250, Number(baseDelayMs) || 900) * (2 ** (safeAttempt - 1));
  return Math.max(250, Math.min(Math.max(250, Number(maxDelayMs) || 8_000), requestedMs || fallback));
}

export function isElaWamyOpenRouterZdrPolicyUnavailable({ status = 0, message = '' } = {}) {
  return Number(status) === 404 &&
    /no endpoints found matching your data policy/i.test(String(message || ''));
}
