const assert = require('node:assert/strict');

(async () => {
  const { toWholePoints, splitPointsCommission, withdrawablePointsToConsume } = await import('../server/points-wallet.js');

  assert.equal(toWholePoints(50), 50);
  assert.equal(toWholePoints('100'), 100);
  assert.equal(toWholePoints('50.5'), null);
  assert.equal(toWholePoints(-1), null);
  assert.equal(toWholePoints(''), null);
  assert.deepEqual(splitPointsCommission(100), { totalPoints: 100, platformFee: 10, sellerNetPoints: 90 });
  assert.deepEqual(splitPointsCommission(50), { totalPoints: 50, platformFee: 5, sellerNetPoints: 45 });
  assert.deepEqual(splitPointsCommission(15), { totalPoints: 15, platformFee: 1, sellerNetPoints: 14 });
  assert.deepEqual(splitPointsCommission(5), { totalPoints: 5, platformFee: 0, sellerNetPoints: 5 });
  assert.deepEqual(splitPointsCommission(19), { totalPoints: 19, platformFee: 1, sellerNetPoints: 18 });
  for (let amount = 1; amount <= 100000; amount += 1) {
    const split = splitPointsCommission(amount);
    assert.ok(Number.isSafeInteger(split.platformFee));
    assert.ok(Number.isSafeInteger(split.sellerNetPoints));
    assert.equal(split.platformFee + split.sellerNetPoints, amount);
    assert.ok(split.platformFee <= Math.floor(amount * 0.1));
  }
  assert.throws(() => splitPointsCommission(0), error => error.message === 'INVALID_POINTS_AMOUNT');

  const path = require('node:path');
  const serverSource = require('node:fs').readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  const pointsWalletSource = require('node:fs').readFileSync(path.join(__dirname, '../server/points-wallet.js'), 'utf8');
  const walletUiSource = require('node:fs').readFileSync(path.join(__dirname, '../public/js/points-wallet.js'), 'utf8');
  const reconciliationSource = require('node:fs').readFileSync(path.join(__dirname, '../server/points-wallet-reconciliation.js'), 'utf8');
  const barberClientSource = require('node:fs').readFileSync(path.join(__dirname, '../public/js/barbers.js'), 'utf8');
  const barberScheduleSource = require('node:fs').readFileSync(path.join(__dirname, '../public/js/barber-schedule.js'), 'utf8');
  assert.ok(serverSource.includes("['escrowed', 'direct_paid', 'points_escrowed']"), 'seller acceptance must allow escrowed points orders');
  assert.match(pointsWalletSource, /export function walletDefaults/);
  assert.match(pointsWalletSource, /export function writeTxn/);
  assert.match(serverSource, /paymentMethod: 'points', paymentProvider: 'points'/, 'new salon bookings must use points');
  assert.match(serverSource, /pointsPaymentState: 'pending'/, 'salon payment must be escrowed');
  assert.match(serverSource, /barber_booking_points_refund/, 'salon refunds must reverse escrow through the point ledger');
  assert.match(serverSource, /barber_booking_sale_release/, 'salon net proceeds must release after attendance completion');
  assert.match(serverSource, /requestedPaymentMethod !== 'points'/, 'cash salon bookings must be rejected by the server');
  assert.match(serverSource, /POINTS_WALLET_ONLY/, 'legacy cash withdrawal creation must be disabled');
  assert.match(reconciliationSource, /collection\('barberBookings'\)/, 'reconciliation must include salon bookings');
  assert.match(barberClientSource, /محفظة نقاط العوامي/);
  assert.match(barberScheduleSource, /النقاط محجوزة/);
  assert.match(pointsWalletSource, /INVALID_WITHDRAWAL_REQUEST_ID/);
  assert.match(pointsWalletSource, /WITHDRAWAL_IDEMPOTENCY_CONFLICT/);
  assert.match(pointsWalletSource, /idempotencyKeyHash/);
  assert.match(serverSource, /where\('status', '==', 'pending'\)\.limit\(1001\)\.get\(\)/);
  assert.match(serverSource, /createdAtMillis/);
  assert.match(serverSource, /sort\(newestFirst\)/);
  assert.match(serverSource, /topupsHasMore/);
  assert.match(serverSource, /withdrawalsHasMore/);
  assert.match(walletUiSource, /getWithdrawalIdempotencyKey/);
  assert.match(walletUiSource, /clearWithdrawalIdempotencyKey/);

  // Purchased and promotional points are spent first; sale earnings remain withdrawable.
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 40), 0);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 100), 0);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 170), 20);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 200 }, 75), 75);

  console.log('Points wallet tests passed: whole-point balances, conservative commission rounding, conservation, and withdrawal eligibility.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
