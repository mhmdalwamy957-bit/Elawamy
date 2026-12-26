const HEALTH_PROBE_TIMEOUT_MS = 3500;
const STORAGE_BUCKET = 'elawamy-files';

async function measureElaWamyHealthProbe(operation, now) {
  const startedAt = now();
  let timeoutId;
  try {
    await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('HEALTH_PROBE_TIMEOUT')), HEALTH_PROBE_TIMEOUT_MS);
      })
    ]);
    return { status: 'ok', latencyMs: Math.max(0, now() - startedAt) };
  } catch {
    // Do not expose SDK errors, URLs, project identifiers, or credentials to the admin UI.
    return { status: 'error', latencyMs: Math.max(0, now() - startedAt) };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

/**
 * Read-only dependency checks for the authenticated AI Team dashboard.
 * Firestore reads a reserved, non-user document; Supabase reads bucket metadata only.
 */
export async function getElaWamyAiTeamHealth({
  firestore,
  supabase,
  env = process.env,
  now = Date.now
} = {}) {
  if (!firestore || typeof firestore.collection !== 'function') {
    throw new Error('AI_TEAM_HEALTH_FIRESTORE_UNAVAILABLE');
  }
  if (!supabase?.storage || typeof supabase.storage.getBucket !== 'function') {
    throw new Error('AI_TEAM_HEALTH_STORAGE_UNAVAILABLE');
  }

  const [
    firestoreStatus,
    catalogStatus,
    ordersStatus,
    pointsLedgerStatus,
    pointsPlatformWalletStatus,
    storageStatus
  ] = await Promise.all([
    measureElaWamyHealthProbe(
      () => firestore.collection('_systemHealth').doc('read-only-probe').get(),
      now
    ),
    measureElaWamyHealthProbe(
      () => firestore.collection('services').limit(1).get(),
      now
    ),
    measureElaWamyHealthProbe(
      () => firestore.collection('orders').limit(1).get(),
      now
    ),
    measureElaWamyHealthProbe(
      () => firestore.collection('pointTransactions').limit(1).get(),
      now
    ),
    measureElaWamyHealthProbe(
      () => firestore.collection('pointPlatformWallets').doc('main').get(),
      now
    ),
    measureElaWamyHealthProbe(async () => {
      const { data, error } = await supabase.storage.getBucket(STORAGE_BUCKET);
      if (error || !data) throw new Error('AI_TEAM_HEALTH_STORAGE_PROBE_FAILED');
    }, now)
  ]);

  const services = {
    backend: { status: 'ok' },
    firestore: firestoreStatus,
    serviceCatalog: catalogStatus,
    orders: ordersStatus,
    pointsLedger: pointsLedgerStatus,
    pointsPlatformWallet: pointsPlatformWalletStatus,
    supabaseStorage: storageStatus,
    gemini: { status: env.GEMINI_API_KEY ? 'configured' : 'missing' },
    openRouter: { status: env.OPENROUTER_API_KEY ? 'configured' : 'missing' },
    webPush: { status: env.FCM_VAPID_KEY ? 'configured' : 'default' }
  };

  const infrastructureFailed = [
    firestoreStatus,
    catalogStatus,
    ordersStatus,
    pointsLedgerStatus,
    pointsPlatformWalletStatus,
    storageStatus
  ].some(item => item.status === 'error');
  const aiConfigurationMissing = services.gemini.status === 'missing' || services.openRouter.status === 'missing';

  return {
    checkedAt: new Date(now()).toISOString(),
    overallStatus: infrastructureFailed ? 'degraded' : aiConfigurationMissing ? 'attention' : 'healthy',
    services
  };
}
