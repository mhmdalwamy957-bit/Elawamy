import crypto from 'node:crypto';

const RESULT_VALUES = new Set([
  'deployed',
  'deployment_failed',
  'verification_failed',
  'outcome_unknown'
]);

export function createElaWamyPublishResultCanonical(payload = {}) {
  return [
    'elawamy-ai-team-publish-result-v1',
    String(payload.repository || '').trim().toLowerCase(),
    String(payload.workflow_run_id || ''),
    String(payload.workflow_run_attempt || ''),
    String(payload.task_id || ''),
    String(payload.pr_number || ''),
    String(payload.head_sha || '').toLowerCase(),
    String(payload.result || ''),
    String(payload.merge_sha || '').toLowerCase(),
    String(payload.completed_at || ''),
    String(payload.nonce || '')
  ].join(String.fromCharCode(10));
}

export function verifyElaWamyPublishResultSignature(payload, secret) {
  const key = String(secret || '');
  const signature = String(payload?.signature || '').toLowerCase();
  if (Buffer.byteLength(key, 'utf8') < 32 || !/^[a-f0-9]{64}$/.test(signature)) return false;
  if (!RESULT_VALUES.has(String(payload?.result || ''))) return false;
  const expected = crypto.createHmac('sha256', key)
    .update(createElaWamyPublishResultCanonical(payload))
    .digest();
  const supplied = Buffer.from(signature, 'hex');
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

// Only an explicit non-retryable 4xx response proves GitHub rejected the event.
// Timeouts, rate limits, 5xx responses, and network errors are ambiguous.
export function classifyElaWamyDispatchFailure(error) {
  const status = Number(error?.status || 0);
  if (status >= 400 && status < 500 && ![408, 425, 429].includes(status)) return 'rejected';
  return 'unknown';
}

export function getElaWamyPublishResultState(result) {
  switch (String(result || '')) {
    case 'deployed':
      return { status: 'publish_deployed', publishStatus: 'deployed' };
    case 'deployment_failed':
      return { status: 'publish_deployment_failed', publishStatus: 'deployment_failed' };
    case 'verification_failed':
      return { status: 'publish_verification_failed', publishStatus: 'verification_failed' };
    default:
      return { status: 'publish_result_unknown', publishStatus: 'outcome_unknown' };
  }
}
