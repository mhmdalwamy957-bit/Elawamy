const DEFAULT_FREE_FALLBACK_MODELS = Object.freeze([
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free'
]);

const FREE_MODEL_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+:free$/;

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
