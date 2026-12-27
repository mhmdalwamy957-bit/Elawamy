'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function snapshot(id, data) {
  return { id, exists: data !== undefined, data: () => data };
}

function mockDb({ orders = [], withdrawals = [], wallets = {}, platform = undefined } = {}) {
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
      if (name === 'pointWithdrawals') {
        return {
          where(field, operator, value) {
            return {
              limit(count) {
                return {
                  async get() {
                    const filtered = withdrawals.filter(item => operator === '=='
                      && item.data[field] === value);
                    return { docs: filtered.slice(0, count).map(item => snapshot(item.id, item.data)) };
                  }
                };
              }
            };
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

  const balanced = await getPointsWalletReconciliation({
    db: mockDb({
      orders,
      withdrawals: [
        { id: 'withdrawal-200', data: { userId: 'seller-aaaaaa', amountPoints: 200, status: 'pending' } },
        { id: 'withdrawal-050', data: { userId: 'seller-bbbbbb', amountPoints: 50, status: 'pending' } }
      ],
      wallets: {
        'seller-aaaaaa': { pendingPoints: 90, lockedPoints: 200 },
        'seller-bbbbbb': { pendingPoints: 14, lockedPoints: 50 }
      },
      platform: { pendingPoints: 11 }
    })
  });
  assert.equal(balanced.status, 'balanced');
  assert.equal(balanced.complete, true);
  assert.equal(balanced.checkedOrders, 2);
  assert.equal(balanced.expectedSellerPendingPoints, 104);
  assert.equal(balanced.actualSellerPendingPoints, 104);
  assert.equal(balanced.expectedPlatformPendingPoints, 11);
  assert.equal(balanced.actualPlatformPendingPoints, 11);
  assert.equal(balanced.checkedWithdrawals, 2);
  assert.equal(balanced.expectedWithdrawalLockedPoints, 250);
  assert.equal(balanced.actualWithdrawalLockedPoints, 250);
  assert.equal(balanced.discrepancyCount, 0);

  const mismatch = await getPointsWalletReconciliation({
    db: mockDb({
      orders,
      withdrawals: [
        { id: 'withdrawal-200', data: { userId: 'seller-aaaaaa', amountPoints: 200, status: 'pending' } }
      ],
      wallets: {
        'seller-aaaaaa': { pendingPoints: 80, lockedPoints: 150 },
        'seller-bbbbbb': { pendingPoints: 14 },
        'seller-orphan': { pendingPoints: 4 },
        'seller-extra-lock': { lockedPoints: 20 }
      },
      platform: { pendingPoints: 10 }
    })
  });
  assert.equal(mismatch.status, 'mismatch');
  assert.ok(mismatch.discrepancies.some(item => item.type === 'seller_pending_mismatch'));
  assert.ok(mismatch.discrepancies.some(item => item.type === 'platform_pending_mismatch'));
  assert.ok(mismatch.discrepancies.some(item => item.type === 'withdrawal_lock_mismatch'));
  assert.ok(mismatch.discrepancies.every(item => !JSON.stringify(item).includes('seller-aaaaaa')));

  const incomplete = await getPointsWalletReconciliation({
    db: mockDb({ orders, wallets: {}, platform: { pendingPoints: 0 } }),
    limit: 1
  });
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.status, 'incomplete');

  const malformed = await getPointsWalletReconciliation({
    db: mockDb({
      orders: [{ id: 'order-bad', data: { paymentProvider: 'points', pointsPaymentState: 'pending', pointsAmount: 15, sellerNetPoints: 14, pointsCommission: 0, sellerId: 'seller-cccccc' } }],
      wallets: { 'seller-cccccc': { pendingPoints: 14 } },
      platform: { pendingPoints: 0 }
    })
  });
  assert.equal(malformed.status, 'mismatch');
  assert.ok(malformed.discrepancies.some(item => item.type === 'invalid_order_split'));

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
  assert.match(ui, /report\.checkedWithdrawals/);
  assert.match(ui, /report\.expectedWithdrawalLockedPoints/);
  assert.match(ui, /report\.actualWithdrawalLockedPoints/);
  assert.match(packageJson.scripts['test:points-wallet'], /test-points-wallet-reconciliation\.cjs/);

  console.log('Points wallet reconciliation tests passed: seller/platform escrow, withdrawal locks, mismatches, malformed splits, bounded samples, read-only behavior, admin-only route, and dashboard wiring.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
