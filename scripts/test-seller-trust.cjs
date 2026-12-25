'use strict';
const assert = require('node:assert/strict');

(async () => {
  const { getSellerExperienceLabel, isSellerAdminVerified, getSellerRatingSummary } = await import('../public/js/seller-trust.js');
  assert.equal(getSellerExperienceLabel(0), 'بائع جديد');
  assert.equal(getSellerExperienceLabel(5), 'بائع ناشئ');
  assert.equal(getSellerExperienceLabel(15), 'بائع نشط');
  assert.equal(getSellerExperienceLabel(40), 'بائع ذو خبرة');
  assert.equal(getSellerExperienceLabel(100), 'بائع محترف');
  assert.equal(isSellerAdminVerified({ verified: true }), true);
  assert.equal(isSellerAdminVerified({ verified: 'true' }), false);
  assert.equal(isSellerAdminVerified({ completedOrders: 200 }), false);
  assert.deepEqual(getSellerRatingSummary({ rating: 8, ratingCount: 12.8 }), { rating: 5, count: 12 });
  assert.deepEqual(getSellerRatingSummary({ rating: 'bad', ratingCount: -2 }), { rating: 0, count: 0 });
  console.log('Seller trust tests passed.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
