'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function snapshot(id, data) {
  return { id, exists: data !== undefined, data: () => data };
}

function mockDb({ orders = [], barberBookings = [], wallets = {}, platform = undefined } = {}) {
  const walletEntries = Object.entries(wallets);
  return {
    collection(name) {
      if (name === 'orders') {
        return {
          where(field, operator, value) {
            return {
              limit(count) {
                return {
                  async get() {
                    const filtered = orders.filter(item => operator === '=='
                      ? item.data[field] === value
                      : operator === '>' ? Number(item.data[field] ?? 0) > Number(value) : false);
                    return { docs: filtered.slice(0, count).map(item => snapshot(item.id, item.data)) };
                  }
                };
              }
            };
          }
        };
      }
      if (name === 'barberBookings') {
        return {
          where(field, operator, value) {
            return {
              limit(count) {
                return {
                  async get() {
                    const filtered = barberBookings.filter(item => item.data[field] === value);
                    return { docs: filtered.slice(0, count).map(item => snapshot(item.id, item.data)) };
                  }
                };
              }
            };
          }
        };
      }
      if (name === 'pointWallets') {
        return {
          where(field, operator, value) {
            return {
              limit(count) {
                return {
                  async get() {
                    const filtered = walletEntries.filter(([, data]) => operator === '>'
                      && Number(data[field] ?? 0) > Number(value));
                    return { docs: filtered.slice(0, count).map(([id, data]) => snapshot(id, data)) };
                  }
                };
              }
            };
          },
          doc(id) {
            return { get: async () => snapshot(id, wallets[id]) };
          }
        };
      }
      if (name === 'pointPlatformWallets') {
        return { doc: id => ({ get: async () => snapshot(id, id === 'main' ? platform : undefined) }) };
      }
      throw new Error('Unexpected collection: ' + name);
    },
    runTransaction() {
      throw new Error('Reconciliation must never write or start a transaction.');
    }
  };
}

(async () => {
  const { getPointsWalletReconciliation } = await import('../server/points-wallet-reconciliation.js');
  const orders = [
    { id: 'order-100', data: { paymentProvider: 'points', pointsPaymentState: 'pending', pointsAmount: 100, sellerNetPoints: 90, pointsCommission: 10, sellerId: 'seller-aaaaaa' } },
    { id: 'order-015', data: { paymentProvider: 'points', pointsPaymentState: 'pending', pointsAmount: 15, sellerNetPoints: 14, pointsCommission: 1, sellerId: 'seller-bbbbbb' } }
  ];
  const barberBookings = [
    { id: 'booking-200', data: { paymentProvider: 'points', paymentMethod: 'points', pointsPaymentState: 'pending', pointsAmount: 200, sellerNetPoints: 180, pointsCommission: 20, shopOwnerId: 'seller-cccccc' } }
  ];

  const balanced = await getPointsWalletReconciliation({
    db: mockDb({
      orders, barberBookings,
      wallets: { 'seller-aaaaaa': { pendingPoints: 90 }, 'seller-bbbbbb': { pendingPoints: 14 }, 'seller-cccccc': { pendingPoints: 180 } },
      platform: { pendingPoints: 31 }
    })
  });
  assert.equal(balanced.status, 'balanced');
  assert.equal(balanced.complete, true);
  assert.equal(balanced.checkedOrders, 2);
  assert.equal(balanced.checkedBarberBookings, 1);
  assert.equal(balanced.expectedSellerPendingPoints, 284);
  assert.equal(balanced.actualSellerPendingPoints, 284);
  assert.equal(balanced.expectedPlatformPendingPoints, 31);
  assert.equal(balanced.actualPlatformPendingPoints, 31);
  assert.equal(balanced.discrepancyCount, 0);

  const mismatch = await getPointsWalletReconciliation({
    db: mockDb({
      orders, barberBookings,
      wallets: {
        'seller-aaaaaa': { pendingPoints: 80 },
        'seller-bbbbbb': { pendingPoints: 14 },
        'seller-cccccc': { pendingPoints: 180 },
        'seller-orphan': { pendingPoints: 4 }
      },
      platform: { pendingPoints: 30 }
    })
  });
  assert.equal(mismatch.status, 'mismatch');
  assert.ok(mismatch.discrepancies.some(item => item.type === 'seller_pending_mismatch'));
  assert.ok(mismatch.discrepancies.some(item => item.type === 'platform_pending_mismatch'));
  assert.ok(mismatch.discrepancies.every(item => !JSON.stringify(item).includes('seller-aaaaaa')));

  const incomplete = await getPointsWalletReconciliation({
    db: mockDb({ orders, barberBookings, wallets: {}, platform: { pendingPoints: 0 } }),
    limit: 1
  });
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.status, 'incomplete');

  const malformed = await getPointsWalletReconciliation({
    db: mockDb({
      barberBookings: [{ id: 'booking-bad', data: { paymentProvider: 'points', paymentMethod: 'points', pointsPaymentState: 'pending', pointsAmount: 15, sellerNetPoints: 14, pointsCommission: 0, shopOwnerId: 'seller-cccccc' } }],
      wallets: { 'seller-cccccc': { pendingPoints: 14 } },
      platform: { pendingPoints: 0 }
    })
  });
  assert.equal(malformed.status, 'mismatch');
  assert.ok(malformed.discrepancies.some(item => item.type === 'invalid_barber_booking_split'));

  const server = fs.readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
  const ui = fs.readFileSync(path.join(__dirname, '../public/js/admin-points-wallet.js'), 'utf8');
  const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  assert.match(server, /getPointsWalletReconciliation/);
  assert.match(server, /'\/api\/admin\/points\/reconciliation'/);
  assert.match(server, /req\.user\.admin !== true/);
  assert.match(html, /id="runPointsReconciliation"/);
  assert.match(html, /id="pointsReconciliationResults"/);
  assert.match(ui, /call\('\/api\/admin\/points\/reconciliation'\)/);
  assert.match(ui, /runPointsReconciliation/);
  assert.match(packageJson.scripts['test:points-wallet'], /test-points-wallet-reconciliation\.cjs/);

  console.log('Points wallet reconciliation tests passed: balanced escrow, seller/platform mismatches, malformed splits, bounded samples, read-only behavior, admin-only route, and dashboard wiring.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
