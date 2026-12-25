const BASE_STEPS = [
  { key: 'created', label: 'الطلب' },
  { key: 'accepted', label: 'القبول والبدء' },
  { key: 'delivered', label: 'التسليم' },
  { key: 'completed', label: 'الإكمال' }
];

export function getOrderTimeline(order = {}) {
  const status = String(order.status || 'pending');
  const paymentStatus = String(order.paymentStatus || 'pending');
  const directPaymentStatus = String(order.directPaymentStatus || '');

  if (status === 'cancelled') {
    return {
      cancelled: true,
      detail: 'الطلب اتلغى. راجع تفاصيل الدفع أو تواصل مع الدعم لو عندك استفسار.',
      steps: []
    };
  }

  const currentIndex = status === 'completed'
    ? 3
    : ['delivered', 'revision_requested', 'redelivered'].includes(status)
      ? 2
      : status === 'accepted'
        ? 1
        : 0;

  let detail = 'الطلب اتسجل، وفي انتظار إتمام الدفع.';
  if (status === 'pending' && directPaymentStatus === 'buyer_submitted') {
    detail = 'تم إرسال مرجع التحويل، وفي انتظار تأكيد البائع.';
  } else if (status === 'pending' && paymentStatus === 'paid') {
    detail = 'تم الدفع، وفي انتظار قبول مقدم الخدمة.';
  } else if (status === 'accepted') {
    detail = 'مقدم الخدمة قبل الطلب وبدأ التنفيذ.';
  } else if (status === 'delivered') {
    detail = 'مقدم الخدمة سلّم العمل. راجعه وبعدها أكد الاستلام أو اطلب تعديل.';
  } else if (status === 'revision_requested') {
    detail = 'طلب التعديل اتسجل، وفي انتظار إعادة التسليم.';
  } else if (status === 'redelivered') {
    detail = 'تمت إعادة التسليم بعد التعديل. راجع العمل لتأكيد الإكمال.';
  } else if (status === 'completed') {
    detail = 'تم تأكيد الاستلام واكتمل الطلب.';
  }

  return {
    cancelled: false,
    detail,
    steps: BASE_STEPS.map((step, index) => ({
      ...step,
      state: index < currentIndex || status === 'completed'
        ? 'done'
        : index === currentIndex
          ? 'current'
          : 'upcoming'
    }))
  };
}

export function renderOrderTimeline(order = {}) {
  const timeline = getOrderTimeline(order);
  if (timeline.cancelled) {
    return '<div class="elawamy-order-timeline is-cancelled"><strong>تم إلغاء الطلب</strong><p>' +
      timeline.detail + '</p></div>';
  }

  const steps = timeline.steps.map(step =>
    '<li class="timeline-step is-' + step.state + '"' +
    (step.state === 'current' ? ' aria-current="step"' : '') +
    '><span class="timeline-dot" aria-hidden="true">' +
    (step.state === 'done' ? '✓' : '') +
    '</span><span class="timeline-label">' + step.label + '</span></li>'
  ).join('');

  return '<div class="elawamy-order-timeline"><ol aria-label="مراحل تنفيذ الطلب">' +
    steps + '</ol><p>' + timeline.detail + '</p></div>';
}

function decorateOrders() {
  document.querySelectorAll('article.order[data-order-status]').forEach(card => {
    if (card.querySelector('.elawamy-order-progress')) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'elawamy-order-progress';
    wrapper.innerHTML = renderOrderTimeline({
      status: card.dataset.orderStatus,
      paymentStatus: card.dataset.paymentStatus,
      directPaymentStatus: card.dataset.directPaymentStatus
    });

    const anchor = card.querySelector('.order-chat') || card.querySelector('[data-status]');
    if (anchor) anchor.before(wrapper);
    else card.appendChild(wrapper);
  });
}

function start() {
  if (document.getElementById('elawamy-order-timeline-styles')) return;

  const style = document.createElement('style');
  style.id = 'elawamy-order-timeline-styles';
  style.textContent =
    '.elawamy-order-timeline{margin:12px 0;padding:12px;border:1px solid #dbe4e8;border-radius:12px;background:#f8fbfa}' +
    '.elawamy-order-timeline ol{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;list-style:none;margin:0;padding:0}' +
    '.elawamy-order-timeline .timeline-step{display:flex;align-items:center;gap:7px;min-width:0;color:#64748b;font-size:12px}' +
    '.elawamy-order-timeline .timeline-dot{display:inline-flex;align-items:center;justify-content:center;flex:0 0 22px;width:22px;height:22px;border:1px solid #cbd5e1;border-radius:50%;background:#fff;font-size:12px;font-weight:700}' +
    '.elawamy-order-timeline .is-done{color:#0f766e;font-weight:700}' +
    '.elawamy-order-timeline .is-done .timeline-dot{color:#fff;border-color:#0f766e;background:#0f766e}' +
    '.elawamy-order-timeline .is-current{color:#0f172a;font-weight:700}' +
    '.elawamy-order-timeline .is-current .timeline-dot{border:2px solid #0f766e;background:#e6fffa}' +
    '.elawamy-order-timeline p{margin:10px 0 0;color:#475569;font-size:13px;line-height:1.6}' +
    '.elawamy-order-timeline.is-cancelled{border-color:#fecaca;background:#fff7f7}' +
    '.elawamy-order-timeline.is-cancelled strong{color:#991b1b}' +
    '@media(max-width:540px){.elawamy-order-timeline ol{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:10px}.elawamy-order-timeline .timeline-step{font-size:11px}}';

  document.head.appendChild(style);
  decorateOrders();
  new MutationObserver(decorateOrders).observe(document.body, { childList: true, subtree: true });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
