'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const root = path.resolve(__dirname, '..');
  const keys = ['PAYMENTS_PROVIDER', 'NODE_ENV', 'XPAY_SECRET_KEY', 'XPAY_WEBHOOK_SECRET'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));

  try {
    // Legacy gateway values must never re-enable a removed provider.
    process.env.PAYMENTS_PROVIDER = 'xpay';
    process.env.XPAY_SECRET_KEY = 'sk_live_test-value-must-be-ignored';
    process.env.XPAY_WEBHOOK_SECRET = 'legacy-secret-must-be-ignored';

    const { getFinanceConfig, cancelOrder } = await import('../server/finance.js');
    const disabled = getFinanceConfig();
    assert.equal(disabled.provider, 'unconfigured');
    assert.equal(disabled.configured, false);
    assert.equal(disabled.mode, 'unavailable');
    assert.equal(disabled.directPaymentMethod, null);

    process.env.PAYMENTS_PROVIDER = 'direct_transfer';
    const direct = getFinanceConfig();
    assert.equal(direct.provider, 'direct_transfer');
    assert.equal(direct.configured, true);
    assert.equal(direct.mode, 'manual');
    assert.equal(direct.directPaymentMethod, 'vodafone_cash');

    process.env.PAYMENTS_PROVIDER = 'demo';
    process.env.NODE_ENV = 'production';
    assert.equal(getFinanceConfig().provider, 'unconfigured', 'Demo payments must stay disabled in production.');
    process.env.NODE_ENV = 'development';
    assert.equal(getFinanceConfig().provider, 'demo', 'Demo payments may be used only outside production.');

    async function assertLegacyPaymentIsHeld(order) {
      let writeCount = 0;
      const db = {
        collection(name) {
          assert.equal(name, 'orders');
          return { doc(id) { return { id }; } };
        },
        runTransaction(callback) {
          return callback({
            get: async () => ({ exists: true, data: () => order }),
            update: () => { writeCount += 1; }
          });
        }
      };

      await assert.rejects(
        cancelOrder({ db, uid: 'buyer-1', orderId: 'legacy-order-1' }),
        error => error.message === 'LEGACY_EXTERNAL_PAYMENT_REVIEW_REQUIRED'
      );
      assert.equal(writeCount, 0, 'Legacy external-payment cancellation must not mutate order state or balances.');
    }

    await assertLegacyPaymentIsHeld({
      userId: 'buyer-1',
      sellerId: 'seller-1',
      status: 'pending',
      paymentProvider: 'xpay',
      paymentStatus: 'paid',
      financeStatus: 'escrowed',
      totalPrice: 100,
      sellerNetAmount: 93
    });
    await assertLegacyPaymentIsHeld({
      userId: 'buyer-1',
      sellerId: 'seller-1',
      status: 'pending',
      paymentProvider: 'xpay',
      paymentStatus: 'pending',
      financeStatus: 'unfunded',
      xpayCheckoutSessionId: 'old-session-1'
    });

    const server = fs.readFileSync(path.join(root, 'server/server.js'), 'utf8');
    const finance = fs.readFileSync(path.join(root, 'server/finance.js'), 'utf8');
    const ui = fs.readFileSync(path.join(root, 'public/js/orders.js'), 'utf8');

    assert.doesNotMatch(server, /from ['"]\.\/xpay\.js['"]/);
    assert.doesNotMatch(server, /\/api\/payments\/xpay\/checkout|\/api\/webhooks\/xpay/);
    assert.doesNotMatch(server, /createXPayCheckoutSession|createXPayRefund|verifyXPaySignature/);
    assert.doesNotMatch(ui, /\/api\/payments\/xpay\/checkout|دفع عبر XPay/);
    assert.match(finance, /LEGACY_EXTERNAL_PAYMENT_REVIEW_REQUIRED/);
    assert.equal(fs.existsSync(path.join(root, 'server/xpay.js')), false, 'The retired payment adapter must be deleted.');

    console.log('Payment-provider removal tests passed: retired provider disabled, Vodafone Cash manual transfer retained, demo restricted to development, and legacy records protected.');
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
