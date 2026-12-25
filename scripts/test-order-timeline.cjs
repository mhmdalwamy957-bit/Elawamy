'use strict';
const assert = require('node:assert/strict');

(async () => {
  const { getOrderTimeline, renderOrderTimeline } = await import('../public/js/order-timeline.js');
  const pending = getOrderTimeline({ status: 'pending', paymentStatus: 'pending' });
  assert.equal(pending.steps[0].state, 'current');
  assert.equal(pending.steps[1].state, 'upcoming');
  assert.match(pending.detail, /إتمام الدفع/);

  const submitted = getOrderTimeline({ status: 'pending', directPaymentStatus: 'buyer_submitted' });
  assert.match(submitted.detail, /مرجع التحويل/);

  const accepted = getOrderTimeline({ status: 'accepted' });
  assert.equal(accepted.steps[0].state, 'done');
  assert.equal(accepted.steps[1].state, 'current');

  const revision = getOrderTimeline({ status: 'revision_requested' });
  assert.equal(revision.steps[2].state, 'current');
  assert.match(revision.detail, /إعادة التسليم/);

  const redelivered = getOrderTimeline({ status: 'redelivered' });
  assert.equal(redelivered.steps[2].state, 'current');

  const completed = getOrderTimeline({ status: 'completed' });
  assert.ok(completed.steps.every(step => step.state === 'done'));

  const cancelled = getOrderTimeline({ status: 'cancelled' });
  assert.equal(cancelled.cancelled, true);
  assert.match(renderOrderTimeline({ status: 'cancelled' }), /تم إلغاء الطلب/);
  assert.match(renderOrderTimeline({ status: 'completed' }), /مراحل تنفيذ الطلب/);
  console.log('Order timeline tests passed.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
