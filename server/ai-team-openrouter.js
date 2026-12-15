const DEFAULT_FREE_FALLBACK_MODELS = Object.freeze([
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free'
]);

const FREE_MODEL_PATTERN = /^[A-Za-z0-9._-]+\\/[A-Za-z0-9._-]+:free$/;
const RETRYABLE_OPENROUTER_STATUSES = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export function isElaWamyOpenRouterRetryableStatus(status) {
  return RETRYABLE_OPENROUTER_STATUSES.has(Number(status));
}

export function getElaWamyOpenRouterRetryDelayMs({ attempt = 1, retryAfter = '' } = {}) {
  const raw = String(retryAfter || '').trim();
  let requestedMs = 0;
  if (/^\\d+(?:\\.\\d+)?$/.test(raw)) requestedMs = Number(raw) * 1000;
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
