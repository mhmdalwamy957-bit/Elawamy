import { auth, onAuthStateChanged, getIdToken } from './firebase.js';

const API = 'https://elawamy-file-server.vercel.app';
const root = document.getElementById('pointsWallet');
const number = value => Math.max(0, Math.trunc(Number(value) || 0)).toLocaleString('ar-EG');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

const labels = {
  topup: 'شحن نقاط',
  signup_reward: 'مكافأة التسجيل',
  referral_reward: 'مكافأة دعوة صديق',
  first_service_reward: 'مكافأة أول خدمة',
  service_feature_week: 'تمييز خدمة لمدة أسبوع',
  verification_request: 'طلب توثيق الحساب',
  order_points_payment: 'دفع طلب بالنقاط',
  sale_pending_credit: 'مستحق بيع معلّق',
  sale_release: 'تحرير أرباح الطلب',
  withdrawal_hold: 'حجز طلب سحب',
  withdrawal_paid: 'سحب مدفوع',
  withdrawal_reversal: 'إرجاع نقاط طلب سحب',
  order_points_refund: 'استرداد طلب',
  sale_reversal: 'عكس عملية بيع'
};
const statusText = {
  pending: 'قيد المراجعة',
  approved: 'تم الاعتماد',
  rejected: 'مرفوض',
  paid: 'تم التحويل',
  completed: 'مكتمل'
};
const dateText = value => {
  const ms = value?.seconds ? value.seconds * 1000 : value?._seconds ? value._seconds * 1000 : value?.toDate?.()?.getTime?.() || 0;
  return ms ? new Date(ms).toLocaleString('ar-EG') : '—';
};
let activeUser = null;
let walletData = null;
let pendingWithdrawalIdempotencyKey = '';

function getWithdrawalIdempotencyKey() {
  const storageKey = 'elawamy:points-withdrawal-request:' + String(activeUser?.uid || '');
  try {
    const saved = sessionStorage.getItem(storageKey) || '';
    if (/^[A-Za-z0-9_-]{16,128}$/.test(saved)) {
      pendingWithdrawalIdempotencyKey = saved;
      return saved;
    }
  } catch {}

  if (!pendingWithdrawalIdempotencyKey) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    pendingWithdrawalIdempotencyKey = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  }
  try { sessionStorage.setItem(storageKey, pendingWithdrawalIdempotencyKey); } catch {}
  return pendingWithdrawalIdempotencyKey;
}

function clearWithdrawalIdempotencyKey() {
  const storageKey = 'elawamy:points-withdrawal-request:' + String(activeUser?.uid || '');
  pendingWithdrawalIdempotencyKey = '';
  try { sessionStorage.removeItem(storageKey); } catch {}
}

async function token() {
  if (!activeUser) throw new Error('سجّل الدخول أولًا.');
  return getIdToken(activeUser, true);
}
async function api(path, body) {
  const authToken = await token();
  const response = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + authToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'تعذر تنفيذ العملية.');
  return result;
}
function message(id, text, bad = false) {
  const el = document.getElementById(id);
  if (el) { el.textContent = text; el.style.color = bad ? '#b42318' : ''; }
}
function render(data) {
  walletData = data;
  const wallet = data.wallet || {};
  const stats = document.getElementById('pointsStats');
  stats.innerHTML = [
    ['الرصيد المتاح للشراء والاستخدام', wallet.availablePoints],
    ['قابل للسحب من أرباح البيع المكتملة', wallet.withdrawablePoints],
    ['رصيد معلّق من الطلبات', wallet.pendingPoints],
    ['نقاط محجوزة للسحب', wallet.lockedPoints],
    ['إجمالي النقاط المشتراة', wallet.totalPurchasedPoints],
    ['إجمالي الأرباح والمكافآت', wallet.totalEarnedPoints],
    ['إجمالي النقاط المستخدمة', wallet.totalSpentPoints]
  ].map(([title, amount]) => `<div class="dashboard-stat"><span>${title}</span><strong>${number(amount)} <small>نقطة</small></strong><span class="muted">${number(amount)} ج.م</span></div>`).join('');

  const numberLabel = document.getElementById('pointsCollectionDetails');
  const topupButton = document.querySelector('#pointsTopupForm button[type="submit"]');
  if (numberLabel) {
    if (data.collectionNumber) {
      numberLabel.textContent = 'رقم Vodafone Cash الرسمي للشحن: ' + data.collectionNumber;
    } else {
      numberLabel.textContent = 'الشحن متوقف مؤقتًا: الإدارة لم تضف رقم Vodafone Cash الرسمي بعد. لا تحوّل لأي رقم غير معلن هنا.';
    }
  }
  if (topupButton) topupButton.disabled = !data.collectionNumber;

  const serviceSelect = document.getElementById('pointsFeatureService');
  serviceSelect.innerHTML = '<option value="">اختر خدمة معتمدة</option>' + (data.services || []).map(item =>
    `<option value="${esc(item.id)}">${esc(item.name)} — ${esc(item.id.slice(0, 8))}</option>`
  ).join('');

  const referral = new URL('/', location.origin);
  referral.searchParams.set('ref', data.referralCode || '');
  document.getElementById('pointsReferralLink').value = data.referralCode ? referral.toString() : '';

  const requestItems = [
    ...(data.topups || []).map(item => ({ kind: 'شحن', amount: item.amountPoints, status: item.status, date: item.createdAt, details: item.transferReference || '' })),
    ...(data.withdrawals || []).map(item => ({ kind: 'سحب', amount: item.amountPoints, status: item.status, date: item.createdAt, details: item.account || '' }))
  ].sort((a,b) => (b.date?.seconds || 0) - (a.date?.seconds || 0));
  document.getElementById('pointsRequestsList').innerHTML = requestItems.length
    ? requestItems.slice(0,15).map(item => `<div class="dashboard-order"><div><strong>${item.kind}: ${number(item.amount)} نقطة</strong><span class="muted">${esc(item.details)} · ${dateText(item.date)}</span></div><span class="order-status">${esc(statusText[item.status] || item.status || '—')}</span></div>`).join('')
    : '<div class="empty">لا توجد طلبات شحن أو سحب.</div>';

  const transactions = data.transactions || [];
  document.getElementById('pointsTransactionsList').innerHTML = transactions.length
    ? transactions.slice(0,25).map(item => `<div class="dashboard-order"><div><strong>${esc(labels[item.type] || item.type || 'حركة نقاط')}</strong><span class="muted">${dateText(item.createdAt)} · ${esc(statusText[item.status] || item.status || '')}</span></div><strong>${item.direction === 'debit' ? '−' : '+'}${number(item.amountPoints)} نقطة</strong></div>`).join('')
    : '<div class="empty">لسه مفيش حركات على محفظة النقاط.</div>';
}

async function load(user) {
  activeUser = user;
  if (!root) return;
  if (!user) {
    location.replace('/login?redirect=' + encodeURIComponent('/wallet'));
    return;
  }
  const status = document.getElementById('pointsWalletStatus');
  status.textContent = 'جاري تحميل المحفظة والمكافآت...';

  const referralCode = (() => { try { return localStorage.getItem('elawamy_ref') || ''; } catch { return ''; } })();
  try { await api('/api/points/rewards/claim', { referralCode }); } catch (error) {
    if (error.message === 'EMAIL_VERIFICATION_REQUIRED') {
      status.textContent = 'للحصول على مكافأة التسجيل والإحالة، أكّد بريدك الإلكتروني أولًا. باقي المحفظة متاحة.';
    } else if (error.message !== 'SIGNUP_REWARD_WINDOW_EXPIRED') {
      console.warn('POINTS SIGNUP CLAIM:', error.message);
    }
  }
  try { await api('/api/points/rewards/first-service', {}); } catch (error) { console.warn('FIRST SERVICE REWARD:', error.message); }

  try {
    const data = await api('/api/points/wallet');
    render(data);
    if (!status.textContent.includes('أكّد بريدك')) status.textContent = '1 نقطة = 1 جنيه مصري. كل العمليات المالية تتم من السيرفر وتُسجل في سجل الحركات.';
  } catch (error) {
    status.textContent = 'تعذر تحميل محفظة النقاط: ' + error.message;
  }

  document.getElementById('pointsTopupForm').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const file = document.getElementById('pointsReceiptFile').files?.[0];
    const amount = Number(document.getElementById('pointsTopupAmount').value);
    const transferReference = document.getElementById('pointsTransferReference').value.trim();
    if (!walletData?.collectionNumber) return message('pointsTopupMessage', 'الشحن متوقف حتى يظهر رقم Vodafone Cash الرسمي.', true);
    if (!Number.isSafeInteger(amount) || amount < 1) return message('pointsTopupMessage', 'اكتب مبلغًا صحيحًا بدون كسور.', true);
    if (!file || !['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) return message('pointsTopupMessage', 'اختر صورة صحيحة لا تتجاوز 8 ميجابايت.', true);
    button.disabled = true;
    message('pointsTopupMessage', 'جاري رفع صورة التحويل...');
    try {
      const authToken = await token();
      const upload = await fetch(API + '/api/points/receipts/upload', {
        method: 'POST', headers: { Authorization: 'Bearer ' + authToken, 'Content-Type': file.type }, body: file
      });
      const uploadResult = await upload.json().catch(() => ({}));
      if (!upload.ok) throw new Error(uploadResult.error || 'تعذر رفع الصورة.');
      await api('/api/points/topups/request', { amount, transferReference, proofPath: uploadResult.proofPath });
      message('pointsTopupMessage', '✅ تم إرسال طلب الشحن. ستضاف النقاط بعد مراجعة التحويل من الإدارة.');
      form.reset();
      await loadDataOnly();
    } catch (error) {
      message('pointsTopupMessage', '❌ ' + error.message, true);
    } finally { button.disabled = false; }
  };

  document.getElementById('pointsWithdrawalForm').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const amount = Number(document.getElementById('pointsWithdrawalAmount').value);
    const account = document.getElementById('pointsWithdrawalPhone').value.trim();
    if (!Number.isSafeInteger(amount) || amount < 200) return message('pointsWithdrawalMessage', 'أقل سحب 200 نقطة كاملة.', true);
    button.disabled = true;
    try {
      const result = await api('/api/points/withdrawals/request', {
        amount,
        account,
        idempotencyKey: getWithdrawalIdempotencyKey()
      });
      clearWithdrawalIdempotencyKey();
      message('pointsWithdrawalMessage', result.alreadyRequested
        ? '✅ تم العثور على طلب السحب السابق نفسه. لم يتم حجز النقاط مرة ثانية.'
        : '✅ تم تسجيل طلب السحب وحجز النقاط لحين تحويل الإدارة.');
      form.reset();
      await loadDataOnly();
    } catch (error) {
      const text = error.message === 'WITHDRAWAL_IDEMPOTENCY_KEY_REUSED'
        ? 'هناك محاولة سحب سابقة مرتبطة بهذا الطلب. راجع طلبات السحب قبل إرسال طلب جديد، ولا تغيّر البيانات حتى تتأكد من حالة المحاولة.'
        : error.message === 'WITHDRAWAL_ALREADY_PENDING'
          ? 'لديك طلب سحب معلّق بالفعل. انتظر اعتماده أو رفضه قبل إنشاء طلب سحب آخر.'
          : error.message;
      message('pointsWithdrawalMessage', '❌ ' + text, true);
    } finally { button.disabled = false; }
  };

  document.getElementById('pointsFeatureButton').onclick = async event => {
    const button = event.currentTarget;
    const serviceId = document.getElementById('pointsFeatureService').value;
    if (!serviceId) return message('pointsFeatureMessage', 'اختر الخدمة التي تريد تمييزها.', true);
    if (!confirm('سيتم خصم 50 نقطة مقابل تمييز الخدمة لمدة 7 أيام. تأكيد؟')) return;
    button.disabled = true;
    try {
      await api('/api/points/services/feature', { serviceId });
      message('pointsFeatureMessage', '✅ تم تمييز الخدمة لمدة 7 أيام وخصم 50 نقطة.');
      await loadDataOnly();
    } catch (error) { message('pointsFeatureMessage', '❌ ' + error.message, true); }
    finally { button.disabled = false; }
  };

  document.getElementById('pointsCopyReferral').onclick = async () => {
    const input = document.getElementById('pointsReferralLink');
    if (!input.value) return;
    try { await navigator.clipboard.writeText(input.value); message('pointsWalletStatus', '✅ تم نسخ رابط الدعوة.'); }
    catch { input.focus(); input.select(); message('pointsWalletStatus', 'حدد الرابط وانسخه يدويًا.'); }
  };
}
async function loadDataOnly() {
  const data = await api('/api/points/wallet');
  render(data);
}
onAuthStateChanged(auth, load);
