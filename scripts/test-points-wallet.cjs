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
  assert.throws(() => splitPointsCommission(15), error => error.message === 'POINTS_COMMISSION_REQUIRES_WHOLE_POINT_PERCENT');
  assert.throws(() => splitPointsCommission(0), error => error.message === 'INVALID_POINTS_AMOUNT');

  const path = require('node:path');
  const serverSource = require('node:fs').readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  assert.ok(serverSource.includes("['escrowed', 'direct_paid', 'points_escrowed']"), 'seller acceptance must allow escrowed points orders');

  // Purchased and promotional points are spent first; sale earnings remain withdrawable.
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 40), 0);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 100), 0);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 170), 20);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 200 }, 75), 75);

  console.log('Points wallet integer, exact 10% commission, and no-fraction tests passed.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
