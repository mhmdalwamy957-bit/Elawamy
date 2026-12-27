const DEFAULT_FREE_FALLBACK_MODELS = Object.freeze([
  'openrouter/free',
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free'
]);

const FREE_MODEL_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+:free$/;
const MAX_FREE_FALLBACK_MODELS = 80;
const RETRYABLE_OPENROUTER_STATUSES = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export function isElaWamyOpenRouterRetryableStatus(status) {
  return RETRYABLE_OPENROUTER_STATUSES.has(Number(status));
}

export function isElaWamyOpenRouterRetryableError(error) {
  const status = Number(error?.status || 0);
  if (status) return isElaWamyOpenRouterRetryableStatus(status);

  const name = String(error?.name || '');
  const code = String(error?.code || error?.cause?.code || '');
  const transientNetworkCodes = new Set([
    'ECONNRESET',
    'ECONNREFUSED',
    'ETIMEDOUT',
    'EAI_AGAIN',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET'
  ]);
  if (['AbortError', 'TimeoutError'].includes(name)) return true;
  if (name === 'TypeError' || transientNetworkCodes.has(code)) return true;
  return /OpenRouter reviewer returned an empty response/i.test(String(error?.message || ''));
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

export function buildElaWamyOpenRouterModelFallbacks(primaryModel = 'openrouter/free', configuredModels, maxModels = MAX_FREE_FALLBACK_MODELS) {
  const primary = String(primaryModel || 'openrouter/free').trim();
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
    if (candidate !== 'openrouter/free' && !FREE_MODEL_PATTERN.test(candidate)) {
      throw new Error('OPENROUTER_FREE_FALLBACK_MODELS accepts only model IDs ending in :free');
    }
  }

  const limit = Math.max(1, Math.min(MAX_FREE_FALLBACK_MODELS, Math.floor(Number(maxModels) || MAX_FREE_FALLBACK_MODELS)));
  return [...new Set([primary, ...fallbacks])].slice(0, limit);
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

function isFreeZdrChatModel(model) {
  const id = String(model?.id || '').trim();
  if (!FREE_MODEL_PATTERN.test(id)) return false;

  const pricing = model?.pricing || {};
  if (!isZeroModelPrice(pricing.prompt) || !isZeroModelPrice(pricing.completion)) return false;

  const architecture = model?.architecture || {};
  if (!Array.isArray(architecture.input_modalities) || !architecture.input_modalities.includes('text')) return false;
  if (!Array.isArray(architecture.output_modalities) || !architecture.output_modalities.includes('text')) return false;

  // Chat endpoint and parameter support are filtered by the Models API query below.
  // The public catalog model objects do not consistently include endpoint-level metadata.
  return true;
}

export function selectElaWamyOpenRouterFreeZdrModels(models, { preferredModels = [], maxModels = MAX_FREE_FALLBACK_MODELS } = {}) {
  const safeModels = Array.isArray(models) ? models.filter(isFreeZdrChatModel) : [];
  const available = new Set(safeModels.map(model => model.id));
  const preferred = Array.isArray(preferredModels)
    ? preferredModels.map(value => String(value || '').trim()).filter(id => id === 'openrouter/free' || FREE_MODEL_PATTERN.test(id))
    : [];
  const ordered = [
    ...preferred.filter(id => id === 'openrouter/free' || available.has(id)),
    ...safeModels.map(model => model.id)
  ];
  const unique = [...new Set(ordered)];
  const limit = Math.max(1, Math.min(MAX_FREE_FALLBACK_MODELS, Math.floor(Number(maxModels) || MAX_FREE_FALLBACK_MODELS)));
  return unique.slice(0, limit);
}

async function fetchElaWamyOpenRouterFreeZdrCatalog({ apiKey, fetchImpl, timeoutMs = 10_000 }) {
  const url = new URL(OPENROUTER_MODELS_API);
  url.searchParams.set('zdr', 'true');
  url.searchParams.set('max_price', '0');
  url.searchParams.set('max_output_price', '0');
  url.searchParams.set('input_modalities', 'text');
  url.searchParams.set('output_modalities', 'text');
  url.searchParams.set('endpoints', '/api/v1/chat/completions');
  url.searchParams.set('supported_parameters', 'max_tokens,temperature,reasoning');
  url.searchParams.set('sort', 'most-popular');
  url.searchParams.set('limit', '1000');
  url.searchParams.set('offset', '0');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        'Authorization': 'Bearer ' + apiKey,
        'Accept': 'application/json'
      },
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        'OpenRouter ZDR model catalog returned ' + response.status + ': ' +
        String(data?.error?.message || 'catalog request failed').slice(0, 180)
      );
      error.status = Number(response.status) || 503;
      error.code = 'OPENROUTER_ZDR_CATALOG_UNAVAILABLE';
      throw error;
    }
    if (!Array.isArray(data?.data)) {
      const error = new Error('OpenRouter ZDR model catalog returned an invalid response.');
      error.status = 502;
      error.code = 'OPENROUTER_ZDR_CATALOG_INVALID';
      throw error;
    }
    return data.data.filter(isFreeZdrChatModel);
  } catch (error) {
    if (error?.code) throw error;
    const unavailable = new Error(
      error?.name === 'AbortError'
        ? 'OpenRouter ZDR model discovery timed out.'
        : 'OpenRouter ZDR model discovery could not reach the catalog.'
    );
    unavailable.status = 503;
    unavailable.code = 'OPENROUTER_ZDR_CATALOG_UNAVAILABLE';
    throw unavailable;
  } finally {
    clearTimeout(timeout);
  }
}

export async function discoverElaWamyOpenRouterFreeZdrModels({
  apiKey,
  preferredModels = [],
  fetchImpl = globalThis.fetch,
  now = Date.now,
  cacheTtlMs = OPENROUTER_ZDR_MODEL_CACHE_TTL_MS,
  timeoutMs = 10_000,
  maxModels = MAX_FREE_FALLBACK_MODELS
} = {}) {
  const token = String(apiKey || '').trim();
  if (!token) {
    const error = new Error('OPENROUTER_API_KEY is required for private ZDR model discovery.');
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
    catalog = openRouterZdrModelCache.models;
  } else {
    if (!openRouterZdrModelDiscoveryInFlight) {
      openRouterZdrModelDiscoveryInFlight = fetchElaWamyOpenRouterFreeZdrCatalog({
        apiKey: token,
        fetchImpl,
        timeoutMs
      }).then(models => {
        if (ttl > 0) {
          openRouterZdrModelCache = {
            models,
            expiresAt: currentTime + ttl
          };
        }
        return models;
      }).finally(() => {
        openRouterZdrModelDiscoveryInFlight = null;
      });
    }
    try {
      catalog = await openRouterZdrModelDiscoveryInFlight;
    } catch (error) {
      const hasAdaptiveFreeRouter = Array.isArray(preferredModels) &&
        preferredModels.map(value => String(value || '').trim()).includes('openrouter/free');
      if (hasAdaptiveFreeRouter) return ['openrouter/free'];
      throw error;
    }
  }

  const selected = selectElaWamyOpenRouterFreeZdrModels(catalog, { preferredModels, maxModels });
  if (!selected.length) {
    const error = new Error('No endpoints found matching your data policy: no free text model with a confirmed ZDR endpoint is currently available.');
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
