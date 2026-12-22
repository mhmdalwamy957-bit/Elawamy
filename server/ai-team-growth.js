const GROWTH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function countElaWamyGrowthQuery(query) {
  const snapshot = await query.count().get();
  const count = Number(snapshot?.data?.()?.count);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error('AI_TEAM_GROWTH_COUNT_INVALID');
  }
  return count;
}

/**
 * Returns aggregated operational counts only. No user-level or visitor tracking data.
 */
export async function getElaWamyAiTeamGrowthMetrics({
  db,
  timestampFromMillis,
  now = Date.now
} = {}) {
  if (!db || typeof db.collection !== 'function' || typeof timestampFromMillis !== 'function') {
    throw new Error('AI_TEAM_GROWTH_DEPENDENCIES_UNAVAILABLE');
  }
  const nowMs = Number(now());
  if (!Number.isFinite(nowMs) || nowMs <= 0) throw new Error('AI_TEAM_GROWTH_CLOCK_INVALID');
  const recentStart = timestampFromMillis(nowMs - GROWTH_WINDOW_MS);

  const services = db.collection('services');
  const orders = db.collection('orders');
  const [approvedServices, pendingServices, newServicesLast7Days, ordersLast7Days, completedOrders] =
    await Promise.all([
      countElaWamyGrowthQuery(services.where('status', '==', 'approved')),
      countElaWamyGrowthQuery(services.where('status', '==', 'pending')),
      countElaWamyGrowthQuery(services.where('createdAt', '>=', recentStart)),
      countElaWamyGrowthQuery(orders.where('createdAt', '>=', recentStart)),
      countElaWamyGrowthQuery(orders.where('status', '==', 'completed'))
    ]);

  return {
    checkedAt: new Date(nowMs).toISOString(),
    windowDays: 7,
    metrics: {
      approvedServices,
      pendingServices,
      newServicesLast7Days,
      ordersLast7Days,
      completedOrders
    },
    limitations: {
      pageViewsTracked: false,
      conversionRateAvailable: false
    }
  };
}
