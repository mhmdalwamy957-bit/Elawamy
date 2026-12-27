const DEFAULT_LIMIT = 250;
const MAX_LIMIT = 500;

function wholePoints(value, minimum = 0) {
  if (typeof value === 'string' && value.trim() === '') return null;
  const number = Number(value ?? 0);
  return Number.isSafeInteger(number) && number >= minimum ? number : null;
}

function shortReference(prefix, value) {
  return prefix + ' •••' + String(value ?? '').slice(-6);
}

/**
 * Read-only reconciliation for points-funded orders in escrow and pending
 * withdrawals. Compares seller/platform pending balances and user locked points.
 * Performs no writes and does not read user profiles or payout account details.
 */
export async function getPointsWalletReconciliation({ db, limit = DEFAULT_LIMIT } = {}) {
  if (!db || typeof db.collection !== 'function') {
    throw new Error('POINTS_RECONCILIATION_DATABASE_UNAVAILABLE');
  }

  const requestedLimit = Number.isSafeInteger(Number(limit)) ? Number(limit) : DEFAULT_LIMIT;
  const boundedLimit = Math.max(1, Math.min(MAX_LIMIT, requestedLimit));
  const [ordersSnap, pendingWalletsSnap, platformSnap, withdrawalsSnap, lockedWalletsSnap] = await Promise.all([
    db.collection('orders').where('pointsPaymentState', '==', 'pending').limit(boundedLimit + 1).get(),
    db.collection('pointWallets').where('pendingPoints', '>', 0).limit(boundedLimit + 1).get(),
    db.collection('pointPlatformWallets').doc('main').get(),
    db.collection('pointWithdrawals').where('status', '==', 'pending').limit(boundedLimit + 1).get(),
    db.collection('pointWallets').where('lockedPoints', '>', 0).limit(boundedLimit + 1).get()
  ]);

  const orderDocs = (ordersSnap.docs || []).slice(0, boundedLimit);
  const pendingWalletDocs = (pendingWalletsSnap.docs || []).slice(0, boundedLimit);
  const withdrawalDocs = (withdrawalsSnap.docs || []).slice(0, boundedLimit);
  const lockedWalletDocs = (lockedWalletsSnap.docs || []).slice(0, boundedLimit);
  const complete = (ordersSnap.docs || []).length <= boundedLimit
    && (pendingWalletsSnap.docs || []).length <= boundedLimit
    && (withdrawalsSnap.docs || []).length <= boundedLimit
    && (lockedWalletsSnap.docs || []).length <= boundedLimit;
  const expectedBySeller = new Map();
  const discrepancies = [];
  let expectedPlatformPendingPoints = 0;

  for (const doc of orderDocs) {
    const order = doc.data() || {};
    const total = wholePoints(order.pointsAmount, 1);
    const sellerNet = wholePoints(order.sellerNetPoints);
    const fee = wholePoints(order.pointsCommission);
    const sellerId = String(order.sellerId || '').trim();

    if (order.paymentProvider !== 'points' || !sellerId
      || total === null || sellerNet === null || fee === null
      || sellerNet + fee !== total) {
      discrepancies.push({
        type: 'invalid_order_split',
        reference: shortReference('طلب', doc.id),
        expectedPoints: total,
        actualPoints: sellerNet === null || fee === null ? null : sellerNet + fee,
        differencePoints: null
      });
      continue;
    }

    expectedBySeller.set(sellerId, (expectedBySeller.get(sellerId) || 0) + sellerNet);
    expectedPlatformPendingPoints += fee;
  }

  const actualWallets = new Map();
  for (const doc of pendingWalletDocs) actualWallets.set(doc.id, doc.data() || {});
  const sellerIdsToRead = [...expectedBySeller.keys()].filter(id => !actualWallets.has(id));
  const sellerWalletSnaps = await Promise.all(sellerIdsToRead.map(id =>
    db.collection('pointWallets').doc(id).get()
  ));
  for (let index = 0; index < sellerIdsToRead.length; index += 1) {
    const snap = sellerWalletSnaps[index];
    actualWallets.set(sellerIdsToRead[index], snap?.exists ? (snap.data() || {}) : {});
  }

  let expectedSellerPendingPoints = 0;
  let actualSellerPendingPoints = 0;
  const relevantSellerIds = new Set([...expectedBySeller.keys(), ...actualWallets.keys()]);
  for (const sellerId of relevantSellerIds) {
    const expected = expectedBySeller.get(sellerId) || 0;
    const actual = wholePoints(actualWallets.get(sellerId)?.pendingPoints);
    expectedSellerPendingPoints += expected;
    if (actual === null) {
      discrepancies.push({
        type: 'invalid_seller_pending_balance',
        reference: shortReference('بائع', sellerId),
        expectedPoints: expected,
        actualPoints: null,
        differencePoints: null
      });
      continue;
    }
    actualSellerPendingPoints += actual;
    if (actual !== expected) {
      discrepancies.push({
        type: 'seller_pending_mismatch',
        reference: shortReference('بائع', sellerId),
        expectedPoints: expected,
        actualPoints: actual,
        differencePoints: actual - expected
      });
    }
  }

  const expectedWithdrawalLocks = new Map();
  for (const doc of withdrawalDocs) {
    const withdrawal = doc.data() || {};
    const amount = wholePoints(withdrawal.amountPoints, 1);
    const userId = String(withdrawal.userId || '').trim();
    if (amount === null || !userId) {
      discrepancies.push({
        type: 'invalid_withdrawal_data',
        reference: shortReference('طلب سحب', doc.id),
        expectedPoints: null,
        actualPoints: null,
        differencePoints: null
      });
      continue;
    }
    expectedWithdrawalLocks.set(userId, (expectedWithdrawalLocks.get(userId) || 0) + amount);
  }

  const actualLockedWallets = new Map();
  for (const doc of lockedWalletDocs) actualLockedWallets.set(doc.id, doc.data() || {});
  const missingLockedWalletIds = [...expectedWithdrawalLocks.keys()].filter(id => !actualLockedWallets.has(id));
  const missingLockedWalletSnaps = await Promise.all(missingLockedWalletIds.map(id =>
    db.collection('pointWallets').doc(id).get()
  ));
  for (let index = 0; index < missingLockedWalletIds.length; index += 1) {
    const snap = missingLockedWalletSnaps[index];
    actualLockedWallets.set(missingLockedWalletIds[index], snap?.exists ? (snap.data() || {}) : {});
  }

  let expectedWithdrawalLockedPoints = 0;
  let actualWithdrawalLockedPoints = 0;
  const relevantWithdrawalUserIds = new Set([...expectedWithdrawalLocks.keys(), ...actualLockedWallets.keys()]);
  for (const userId of relevantWithdrawalUserIds) {
    const expected = expectedWithdrawalLocks.get(userId) || 0;
    const actual = wholePoints(actualLockedWallets.get(userId)?.lockedPoints);
    expectedWithdrawalLockedPoints += expected;
    if (actual === null) {
      discrepancies.push({
        type: 'invalid_withdrawal_locked_balance',
        reference: shortReference('مستخدم', userId),
        expectedPoints: expected,
        actualPoints: null,
        differencePoints: null
      });
      continue;
    }
    actualWithdrawalLockedPoints += actual;
    if (actual !== expected) {
      discrepancies.push({
        type: 'withdrawal_lock_mismatch',
        reference: shortReference('مستخدم', userId),
        expectedPoints: expected,
        actualPoints: actual,
        differencePoints: actual - expected
      });
    }
  }

  const platformData = platformSnap?.exists ? (platformSnap.data() || {}) : {};
  const actualPlatformPendingPoints = wholePoints(platformData.pendingPoints);
  if (actualPlatformPendingPoints === null) {
    discrepancies.push({
      type: 'invalid_platform_pending_balance',
      reference: 'محفظة المنصة',
      expectedPoints: expectedPlatformPendingPoints,
      actualPoints: null,
      differencePoints: null
    });
  } else if (actualPlatformPendingPoints !== expectedPlatformPendingPoints) {
    discrepancies.push({
      type: 'platform_pending_mismatch',
      reference: 'محفظة المنصة',
      expectedPoints: expectedPlatformPendingPoints,
      actualPoints: actualPlatformPendingPoints,
      differencePoints: actualPlatformPendingPoints - expectedPlatformPendingPoints
    });
  }

  const status = !complete ? 'incomplete' : discrepancies.length > 0 ? 'mismatch' : 'balanced';
  return {
    status,
    complete,
    sampleLimit: boundedLimit,
    checkedOrders: orderDocs.length,
    checkedSellerWallets: relevantSellerIds.size,
    expectedSellerPendingPoints,
    actualSellerPendingPoints,
    expectedPlatformPendingPoints,
    actualPlatformPendingPoints,
    checkedWithdrawals: withdrawalDocs.length,
    checkedLockedWallets: relevantWithdrawalUserIds.size,
    expectedWithdrawalLockedPoints,
    actualWithdrawalLockedPoints,
    discrepancyCount: discrepancies.length,
    discrepancies: discrepancies.slice(0, 30),
    checkedAt: new Date().toISOString()
  };
}
