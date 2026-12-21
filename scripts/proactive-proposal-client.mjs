import { createHash, createHmac, randomUUID } from 'node:crypto';

const PROPOSAL_ENDPOINT = 'https://elawamy-file-server.vercel.app/api/ai/team/proposals/generate';
const PROPOSAL_PATH = '/api/ai/team/proposals/generate';

function createSignedProposalRequest({ secret, slot, manual, now, nonce }) {
  const timestamp = String(Math.floor(Number(now()) / 1000));
  const body = {
    source: 'github_actions',
    requestedAt: timestamp,
    slot,
    ...(manual ? { manual: true } : {})
  };
  const bodyText = JSON.stringify(body);
  const bodyHash = createHash('sha256').update(bodyText, 'utf8').digest('hex');
  const canonical = [
    'elawamy-ai-team-proposal-v1',
    'POST',
    PROPOSAL_PATH,
    timestamp,
    nonce,
    bodyHash
  ].join('\n');
  const signature = createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');

  return {
    body,
    bodyText,
    headers: {
      'Content-Type': 'application/json',
      'x-elawamy-proposal-timestamp': timestamp,
      'x-elawamy-proposal-nonce': nonce,
      'x-elawamy-proposal-signature': signature
    }
  };
}

function isRetryableNetworkError(error) {
  return ['AbortError', 'TimeoutError', 'TypeError'].includes(String(error?.name || ''));
}

/**
 * Calls the approval-only proposal endpoint. Retries only server-confirmed
 * transient failures (or transport failures), and signs every attempt with a
 * fresh timestamp and nonce. The server's stable day/slot task ID is the
 * idempotency boundary; no code changes, PRs, merges, or deploys are performed.
 */
export async function sendElaWamyProactiveProposal({
  secret,
  slot,
  manual = false,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  createNonce = randomUUID,
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  maxAttempts = 2,
  retryDelayMs = 15_000,
  timeoutMs = 270_000,
  logger = console
} = {}) {
  const secretValue = String(secret || '');
  const isManual = manual === true;
  const slotValue = isManual ? String(slot || '') : String(slot ?? '');
  if (Buffer.byteLength(secretValue, 'utf8') < 32) {
    throw new Error('AI_TEAM_PUBLISH_HMAC_SECRET is missing or too short.');
  }
  if (typeof fetchImpl !== 'function') throw new Error('Proposal fetch is unavailable.');
  if (isManual ? slotValue !== 'manual' : !/^[0-9]$/.test(slotValue)) {
    throw new Error('Unexpected or missing proposal slot.');
  }

  const attemptsLimit = Math.max(1, Math.min(2, Math.floor(Number(maxAttempts) || 2)));
  let lastNetworkError = null;

  for (let attempt = 1; attempt <= attemptsLimit; attempt += 1) {
    const request = createSignedProposalRequest({
      secret: secretValue,
      slot: slotValue,
      manual: isManual,
      now,
      nonce: String(createNonce())
    });

    let response;
    try {
      response = await fetchImpl(PROPOSAL_ENDPOINT, {
        method: 'POST',
        headers: request.headers,
        body: request.bodyText,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      if (!isRetryableNetworkError(error) || attempt >= attemptsLimit) throw error;
      lastNetworkError = error;
      logger.warn?.('ELAWAMY PROACTIVE PROPOSAL RETRY:', JSON.stringify({
        attempt,
        maxAttempts: attemptsLimit,
        reason: 'network_or_timeout'
      }));
      await sleep(retryDelayMs * attempt);
      continue;
    }

    const data = await response.json().catch(() => ({}));
    if (response.ok) return { data, attempts: attempt, status: response.status };

    const retryable = Number(response.status) === 502 && data?.retryable === true;
    if (retryable && attempt < attemptsLimit) {
      logger.warn?.('ELAWAMY PROACTIVE PROPOSAL RETRY:', JSON.stringify({
        attempt,
        maxAttempts: attemptsLimit,
        status: Number(response.status),
        diagnosticCode: String(data?.diagnosticCode || 'transient')
      }));
      await sleep(retryDelayMs * attempt);
      continue;
    }

    throw new Error(
      'Proactive proposal endpoint returned HTTP ' + response.status + ': ' +
      JSON.stringify(data).slice(0, 700)
    );
  }

  throw lastNetworkError || new Error('Proactive proposal request failed without a response.');
}
