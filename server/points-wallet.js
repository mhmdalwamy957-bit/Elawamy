import crypto from 'crypto';
import admin from 'firebase-admin';

const POINTS_PER_EGP = 1;
const TOPUP_MIN = 1;
const TOPUP_MAX = 100000;
const WITHDRAWAL_MIN = 200;
const FEATURE_SERVICE_COST = 50;
const VERIFICATION_COST = 30;
const COMMISSION_PERCENT = 10;
const MAX_REFERRALS_PER_MONTH = 5;
const RECEIPT_PREFIX = 'points-receipts/';

const now = () => admin.firestore.FieldValue.serverTimestamp();
const clean = (value, max = 300) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

export function toWholePoints(value, { min = 0, max = 100000 } = {}) {
  const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
}

export function splitPointsCommission(totalPoints) {
  const total = toWholePoints(totalPoints, { min: 1, max: 100000 });
  if (total === null) throw new Error('INVALID_POINTS_AMOUNT');
  // Points are indivisible: round the fee down so the seller is never charged
  // more than the configured 10% rate. The remainder stays with the seller.
  const platformFee = Math.floor((total * COMMISSION_PERCENT) / 100);
  return { totalPoints: total, platformFee, sellerNetPoints: total - platformFee };
}

function walletDefaults(data = {}) {
  const whole = value => {
    const n = Number(value ?? 0);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  };
  const availablePoints = whole(data.availablePoints);
  const withdrawablePoints = Math.min(availablePoints, whole(data.withdrawablePoints));
  return {
    availablePoints,
    withdrawablePoints,
    pendingPoints: whole(data.pendingPoints),
    lockedPoints: whole(data.lockedPoints),
    totalPurchasedPoints: whole(data.totalPurchasedPoints),
    totalEarnedPoints: whole(data.totalEarnedPoints),
    totalSpentPoints: whole(data.totalSpentPoints),
    currency: 'EGP',
    pointValue: POINTS_PER_EGP
  };
}

export function withdrawablePointsToConsume(wallet, amount) {
  const nonWithdrawableAvailable = Math.max(0, wallet.availablePoints - wallet.withdrawablePoints);
  return Math.max(0, amount - nonWithdrawableAvailable);
}

export function buildPointsWithdrawalId(uid, idempotencyKey) {
  const owner = String(uid || '').trim();
  const key = String(idempotencyKey || '').trim();
  if (!owner || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) {
    throw new Error('INVALID_WITHDRAWAL_IDEMPOTENCY_KEY');
  }
  return 'wd_' + crypto.createHash('sha256').update(owner + String.fromCharCode(0) + key).digest('hex');
}

function pointsWithdrawalFingerprint(amountPoints, phone) {
  return crypto.createHash('sha256')
    .update(String(amountPoints) + String.fromCharCode(0) + String(phone))
    .digest('hex');
}

function txnRef(db) {
  return db.collection('pointTransactions').doc();
}

function writeTxn(tx, db, data) {
  const ref = txnRef(db);
  tx.create(ref, { ...data, createdAt: now(), unitValueEGP: 1 });
  return ref.id;
}

function timestampMillis(value) {
  if (value?.toMillis) return value.toMillis();
  if (value?.toDate) return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function getPointsOverview({ db, uid }) {
  const walletRef = db.collection('pointWallets').doc(uid);
  const [walletSnap, txSnap, topupSnap, withdrawalSnap, servicesSnap] = await Promise.all([
    walletRef.get(),
    db.collection('pointTransactions').where('userId', '==', uid).orderBy('createdAt', 'desc').limit(100).get(),
    db.collection('pointTopUps').where('userId', '==', uid).orderBy('createdAt', 'desc').limit(50).get(),
    db.collection('pointWithdrawals').where('userId', '==', uid).orderBy('createdAt', 'desc').limit(50).get(),
    db.collection('services').where('ownerId', '==', uid).limit(100).get()
  ]);
  const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
  return {
    wallet,
    transactions: txSnap.docs.slice(0, 30).map(item => ({ id: item.id, ...item.data() })),
    topups: topupSnap.docs.slice(0, 10).map(item => { const data = { id: item.id, ...item.data() }; delete data.proofPath; return data; }),
    withdrawals: withdrawalSnap.docs.slice(0, 10).map(item => {
      const data = { id: item.id, ...item.data() };
      delete data.requestFingerprint;
      return data;
    }),
    services: servicesSnap.docs.filter(item => item.data()?.status === 'approved').map(item => ({ id: item.id, name: item.data()?.name || 'خدمة', featuredUntil: item.data()?.featuredUntil || null }))
  };
}

export async function requestPointsTopUp({ db, uid, amount, transferReference, proofPath }) {
  const points = toWholePoints(amount, { min: TOPUP_MIN, max: TOPUP_MAX });
  if (points === null) throw new Error('INVALID_TOPUP_AMOUNT');
  const reference = clean(transferReference, 120);
  if (reference.length < 4) throw new Error('INVALID_TRANSFER_REFERENCE');
  const expectedPrefix = RECEIPT_PREFIX + uid + '/';
  if (typeof proofPath !== 'string' || !proofPath.startsWith(expectedPrefix) || proofPath.includes('..') || proofPath.length > 500) {
    throw new Error('INVALID_RECEIPT_PATH');
  }

  // Global reference hash prevents the same transfer receipt from being credited to multiple accounts.
  const id = crypto.createHash('sha256').update(reference.toLowerCase()).digest('hex').slice(0, 48);
  const ref = db.collection('pointTopUps').doc(id);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (snap.exists) throw new Error('DUPLICATE_TOPUP_REFERENCE');
    tx.create(ref, {
      userId: uid,
      amountPoints: points,
      transferReference: reference,
      proofPath,
      paymentMethod: 'vodafone_cash',
      status: 'pending',
      createdAt: now(),
      updatedAt: now()
    });
  });
  return { ok: true, topupId: id, amountPoints: points, status: 'pending' };
}

export async function processPointsTopUp({ db, adminUid, topupId, action, note = '' }) {
  if (!topupId || !['approve', 'reject'].includes(action)) throw new Error('INVALID_TOPUP_ACTION');
  const topupRef = db.collection('pointTopUps').doc(topupId);
  const result = await db.runTransaction(async tx => {
    const topupSnap = await tx.get(topupRef);
    if (!topupSnap.exists) throw new Error('TOPUP_NOT_FOUND');
    const topup = topupSnap.data() || {};
    if (topup.status !== 'pending') throw new Error('TOPUP_NOT_PENDING');
    const amount = toWholePoints(topup.amountPoints, { min: 1, max: TOPUP_MAX });
    if (amount === null || !topup.userId) throw new Error('TOPUP_DATA_INVALID');
    const walletRef = db.collection('pointWallets').doc(topup.userId);
    const walletSnap = await tx.get(walletRef);
    const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
    if (action === 'approve') {
      const next = { ...wallet, availablePoints: wallet.availablePoints + amount, totalPurchasedPoints: wallet.totalPurchasedPoints + amount };
      tx.set(walletRef, { ...next, updatedAt: now() }, { merge: true });
      writeTxn(tx, db, {
        userId: topup.userId, type: 'topup', direction: 'credit', amountPoints: amount,
        status: 'completed', referenceId: topupId, adminUid, note: 'شحن Vodafone Cash معتمد يدويًا'
      });
    }
    tx.update(topupRef, {
      status: action === 'approve' ? 'approved' : 'rejected',
      reviewedBy: adminUid,
      reviewNote: clean(note, 500),
      reviewedAt: now(),
      updatedAt: now()
    });
    return { ok: true, topupId, status: action === 'approve' ? 'approved' : 'rejected', amountPoints: amount };
  });
  return result;
}

export async function requestPointsWithdrawal({ db, uid, amount, account, idempotencyKey }) {
  const points = toWholePoints(amount, { min: WITHDRAWAL_MIN, max: 100000 });
  if (points === null) throw new Error('WITHDRAWAL_MINIMUM_200_WHOLE_POINTS');
  const phone = String(account ?? '').replace(/\s+/g, '');
  if (!/^01\d{9}$/.test(phone)) throw new Error('INVALID_VODAFONE_CASH_NUMBER');

  // The same browser retry resolves to the same document. Firestore transaction
  // retries ensure parallel requests cannot reserve a user's balance twice.
  const withdrawalId = buildPointsWithdrawalId(uid, idempotencyKey);
  const requestFingerprint = pointsWithdrawalFingerprint(points, phone);
  const walletRef = db.collection('pointWallets').doc(uid);
  const withdrawalRef = db.collection('pointWithdrawals').doc(withdrawalId);

  return db.runTransaction(async tx => {
    const withdrawalSnap = await tx.get(withdrawalRef);
    if (withdrawalSnap.exists) {
      const previous = withdrawalSnap.data() || {};
      if (previous.userId !== uid || previous.requestFingerprint !== requestFingerprint) {
        throw new Error('WITHDRAWAL_IDEMPOTENCY_KEY_REUSED');
      }
      return {
        ok: true,
        withdrawalId,
        amountPoints: points,
        status: String(previous.status || 'pending'),
        alreadyRequested: true
      };
    }

    const walletSnap = await tx.get(walletRef);
    const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
    if (wallet.lockedPoints > 0) throw new Error('WITHDRAWAL_ALREADY_PENDING');
    if (wallet.availablePoints < points) throw new Error('INSUFFICIENT_POINTS');
    if (wallet.withdrawablePoints < points) throw new Error('INSUFFICIENT_WITHDRAWABLE_POINTS');
    tx.set(walletRef, {
      ...wallet,
      availablePoints: wallet.availablePoints - points,
      withdrawablePoints: wallet.withdrawablePoints - points,
      lockedPoints: wallet.lockedPoints + points,
      updatedAt: now()
    }, { merge: true });
    tx.create(withdrawalRef, {
      userId: uid,
      amountPoints: points,
      method: 'vodafone_cash',
      account: phone,
      requestFingerprint,
      status: 'pending',
      createdAt: now(),
      updatedAt: now()
    });
    writeTxn(tx, db, {
      userId: uid, type: 'withdrawal_hold', direction: 'debit', amountPoints: points,
      status: 'pending', referenceId: withdrawalId, note: 'حجز النقاط لحين تحويل Vodafone Cash'
    });
    return { ok: true, withdrawalId, amountPoints: points, status: 'pending', alreadyRequested: false };
  });
}

export async function processPointsWithdrawal({ db, adminUid, withdrawalId, action, transferReference = '', note = '' }) {
  if (!withdrawalId || !['mark_paid', 'reject'].includes(action)) throw new Error('INVALID_WITHDRAWAL_ACTION');
  const reference = clean(transferReference, 120);
  if (action === 'mark_paid' && reference.length < 4) throw new Error('TRANSFER_REFERENCE_REQUIRED');
  const withdrawalRef = db.collection('pointWithdrawals').doc(withdrawalId);
  const payoutRef = action === 'mark_paid'
    ? db.collection('pointWithdrawalPayoutRefs').doc(
      crypto.createHash('sha256').update(reference.toLowerCase()).digest('hex').slice(0, 48)
    )
    : null;
  return db.runTransaction(async tx => {
    const withdrawalSnap = await tx.get(withdrawalRef);
    if (!withdrawalSnap.exists) throw new Error('WITHDRAWAL_NOT_FOUND');
    const withdrawal = withdrawalSnap.data() || {};
    if (withdrawal.status !== 'pending') throw new Error('WITHDRAWAL_NOT_PENDING');
    const amount = toWholePoints(withdrawal.amountPoints, { min: WITHDRAWAL_MIN, max: 100000 });
    if (amount === null || !withdrawal.userId) throw new Error('WITHDRAWAL_DATA_INVALID');
    const payoutSnap = payoutRef ? await tx.get(payoutRef) : null;
    if (payoutSnap?.exists) throw new Error('DUPLICATE_WITHDRAWAL_TRANSFER_REFERENCE');
    const walletRef = db.collection('pointWallets').doc(withdrawal.userId);
    const walletSnap = await tx.get(walletRef);
    const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
    if (wallet.lockedPoints < amount) throw new Error('WITHDRAWAL_LOCK_MISMATCH');
    if (action === 'mark_paid') {
      tx.create(payoutRef, {
        withdrawalId,
        userId: withdrawal.userId,
        amountPoints: amount,
        adminUid,
        createdAt: now()
      });
      tx.set(walletRef, {
        ...wallet,
        lockedPoints: wallet.lockedPoints - amount,
        totalSpentPoints: wallet.totalSpentPoints + amount,
        updatedAt: now()
      }, { merge: true });
      writeTxn(tx, db, {
        userId: withdrawal.userId, type: 'withdrawal_paid', direction: 'debit', amountPoints: amount,
        status: 'completed', referenceId: withdrawalId, adminUid, transferReference: reference,
        note: 'تم تحويل المبلغ إلى Vodafone Cash'
      });
    } else {
      tx.set(walletRef, {
        ...wallet,
        lockedPoints: wallet.lockedPoints - amount,
        availablePoints: wallet.availablePoints + amount,
        withdrawablePoints: wallet.withdrawablePoints + amount,
        updatedAt: now()
      }, { merge: true });
      writeTxn(tx, db, {
        userId: withdrawal.userId, type: 'withdrawal_reversal', direction: 'credit', amountPoints: amount,
        status: 'completed', referenceId: withdrawalId, adminUid, note: clean(note, 500) || 'تم إرجاع النقاط بعد رفض طلب السحب'
      });
    }
    tx.update(withdrawalRef, {
      status: action === 'mark_paid' ? 'paid' : 'rejected',
      processedBy: adminUid,
      transferReference: action === 'mark_paid' ? reference : '',
      reviewNote: clean(note, 500),
      processedAt: now(),
      updatedAt: now()
    });
    return { ok: true, withdrawalId, status: action === 'mark_paid' ? 'paid' : 'rejected', amountPoints: amount };
  });
}

export async function spendPointsOnFeature({ db, uid, serviceId }) {
  if (!serviceId || String(serviceId).length > 180) throw new Error('INVALID_SERVICE_ID');
  const serviceRef = db.collection('services').doc(String(serviceId));
  const walletRef = db.collection('pointWallets').doc(uid);
  return db.runTransaction(async tx => {
    const [serviceSnap, walletSnap] = await Promise.all([tx.get(serviceRef), tx.get(walletRef)]);
    if (!serviceSnap.exists) throw new Error('SERVICE_NOT_FOUND');
    const service = serviceSnap.data() || {};
    if (service.ownerId !== uid) throw new Error('NOT_SERVICE_OWNER');
    if (service.status !== 'approved') throw new Error('SERVICE_NOT_APPROVED');
    if (timestampMillis(service.featuredUntil) > Date.now() && service.featuredByPoints === true) {
      throw new Error('SERVICE_ALREADY_FEATURED');
    }
    const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
    if (wallet.availablePoints < FEATURE_SERVICE_COST) throw new Error('INSUFFICIENT_POINTS');
    const withdrawableUsed = withdrawablePointsToConsume(wallet, FEATURE_SERVICE_COST);
    tx.set(walletRef, {
      ...wallet,
      availablePoints: wallet.availablePoints - FEATURE_SERVICE_COST,
      withdrawablePoints: wallet.withdrawablePoints - withdrawableUsed,
      totalSpentPoints: wallet.totalSpentPoints + FEATURE_SERVICE_COST,
      updatedAt: now()
    }, { merge: true });
    tx.update(serviceRef, {
      featured: true,
      featuredByPoints: true,
      featuredUntil: admin.firestore.Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000),
      featuredPaidAt: now(),
      updatedAt: now()
    });
    writeTxn(tx, db, {
      userId: uid, type: 'service_feature_week', direction: 'debit', amountPoints: FEATURE_SERVICE_COST,
      status: 'completed', referenceId: serviceId, note: 'تمييز الخدمة لمدة 7 أيام'
    });
    return { ok: true, serviceId, costPoints: FEATURE_SERVICE_COST, featuredUntil: new Date(Date.now() + 7 * 86400000).toISOString() };
  });
}

export async function requestPointsVerification({ db, uid, details }) {
  const fullName = clean(details?.fullName, 120);
  const country = clean(details?.country, 60);
  const phone = clean(details?.phone, 40);
  const note = clean(details?.note, 1000);
  if (fullName.length < 3 || country.length < 2 || phone.length < 5) throw new Error('INVALID_VERIFICATION_DETAILS');
  const walletRef = db.collection('pointWallets').doc(uid);
  const verificationRef = db.collection('verificationRequests').doc(uid);
  return db.runTransaction(async tx => {
    const [walletSnap, verificationSnap] = await Promise.all([tx.get(walletRef), tx.get(verificationRef)]);
    const previous = verificationSnap.exists ? verificationSnap.data() || {} : null;
    if (previous?.status === 'approved') throw new Error('VERIFICATION_ALREADY_APPROVED');
    if (previous?.status === 'pending') throw new Error('VERIFICATION_ALREADY_PENDING');
    const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
    if (wallet.availablePoints < VERIFICATION_COST) throw new Error('INSUFFICIENT_POINTS');
    const withdrawableUsed = withdrawablePointsToConsume(wallet, VERIFICATION_COST);
    tx.set(walletRef, {
      ...wallet,
      availablePoints: wallet.availablePoints - VERIFICATION_COST,
      withdrawablePoints: wallet.withdrawablePoints - withdrawableUsed,
      totalSpentPoints: wallet.totalSpentPoints + VERIFICATION_COST,
      updatedAt: now()
    }, { merge: true });
    tx.set(verificationRef, {
      userId: uid,
      fullName, country, phone, note,
      status: 'pending',
      feePoints: VERIFICATION_COST,
      reviewNote: '',
      reviewedBy: null,
      updatedAt: now(),
      ...(previous?.createdAt ? {} : { createdAt: now() })
    }, { merge: true });
    writeTxn(tx, db, {
      userId: uid, type: 'verification_request', direction: 'debit', amountPoints: VERIFICATION_COST,
      status: 'completed', referenceId: uid, note: 'رسوم طلب توثيق الحساب'
    });
    return { ok: true, status: 'pending', costPoints: VERIFICATION_COST };
  });
}

export async function claimPointsSignupReward({ db, uid, referralCode = '', userCreatedAt = 0, emailVerified = false }) {
  if (!emailVerified) throw new Error('EMAIL_VERIFICATION_REQUIRED');
  const createdAtMs = timestampMillis(userCreatedAt);
  if (!createdAtMs || Date.now() - createdAtMs > 30 * 24 * 60 * 60 * 1000) {
    throw new Error('SIGNUP_REWARD_WINDOW_EXPIRED');
  }
  const cleanCode = clean(referralCode, 200);
  const referrerUid = cleanCode.startsWith('ELA-') ? cleanCode.slice(4) : '';
  const referralValid = Boolean(referrerUid && referrerUid !== uid && referrerUid.length <= 128);
  const ownWalletRef = db.collection('pointWallets').doc(uid);
  const ownClaimRef = db.collection('pointBonusClaims').doc('signup_' + uid);
  const referralClaimRef = db.collection('pointReferrals').doc(uid);
  const referrerWalletRef = referralValid ? db.collection('pointWallets').doc(referrerUid) : null;
  let profileRef = null;
  let statsRef = null;
  if (referralValid) {
    profileRef = db.collection('affiliateProfiles').doc(referrerUid);
    const monthKey = new Date().toISOString().slice(0, 7).replace('-', '');
    statsRef = db.collection('pointReferralStats').doc(referrerUid + '_' + monthKey);
  }

  let referrerEligible = false;
  if (referralValid) {
    const [profileSnap, referrerAuth] = await Promise.all([
      profileRef.get(),
      admin.auth().getUser(referrerUid).catch(() => null)
    ]);
    referrerEligible = Boolean(
      profileSnap.exists &&
      profileSnap.data()?.code === cleanCode &&
      referrerAuth?.emailVerified === true
    );
  }

  return db.runTransaction(async tx => {
    const reads = [tx.get(ownWalletRef), tx.get(ownClaimRef)];
    if (referralValid) reads.push(tx.get(referralClaimRef));
    if (referrerEligible) {
      reads.push(tx.get(statsRef));
      reads.push(tx.get(referrerWalletRef));
    }
    const snaps = await Promise.all(reads);
    const walletSnap = snaps[0];
    const claimSnap = snaps[1];
    const referralSnap = referralValid ? snaps[2] : null;
    const statsSnap = referrerEligible ? snaps[3] : null;
    const referrerWalletSnap = referrerEligible ? snaps[4] : null;
    if (claimSnap.exists) return { ok: true, alreadyClaimed: true, signupPoints: 0, referralPoints: 0 };
    const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
    tx.set(ownWalletRef, {
      ...wallet,
      availablePoints: wallet.availablePoints + 5,
      totalEarnedPoints: wallet.totalEarnedPoints + 5,
      updatedAt: now()
    }, { merge: true });
    tx.create(ownClaimRef, { userId: uid, type: 'signup', amountPoints: 5, createdAt: now() });
    writeTxn(tx, db, {
      userId: uid, type: 'signup_reward', direction: 'credit', amountPoints: 5,
      status: 'completed', referenceId: ownClaimRef.id, note: 'مكافأة التسجيل لأول مرة'
    });
    let referralPoints = 0;
    if (referrerEligible && !referralSnap.exists) {
      const stats = statsSnap?.exists ? statsSnap.data() || {} : {};
      const count = Number.isSafeInteger(stats.count) ? stats.count : 0;
      if (count < MAX_REFERRALS_PER_MONTH) {
        const referrerWallet = walletDefaults(referrerWalletSnap?.exists ? referrerWalletSnap.data() : {});
        tx.set(referrerWalletRef, {
          ...referrerWallet,
          availablePoints: referrerWallet.availablePoints + 5,
          totalEarnedPoints: referrerWallet.totalEarnedPoints + 5,
          updatedAt: now()
        }, { merge: true });
        tx.set(statsRef, { referrerUid, monthKey: new Date().toISOString().slice(0, 7), count: count + 1, updatedAt: now() }, { merge: true });
        tx.create(referralClaimRef, { referrerId: referrerUid, referredId: uid, code: cleanCode, bonusPoints: 5, status: 'credited', createdAt: now() });
        writeTxn(tx, db, {
          userId: referrerUid, type: 'referral_reward', direction: 'credit', amountPoints: 5,
          status: 'completed', referenceId: uid, note: 'مكافأة دعوة مستخدم جديد موثّق البريد'
        });
        referralPoints = 5;
      }
    }
    return { ok: true, alreadyClaimed: false, signupPoints: 5, referralPoints };
  });
}

export async function claimFirstApprovedServiceReward({ db, uid }) {
  const serviceQuery = await db.collection('services')
    .where('ownerId', '==', uid)
    .limit(100)
    .get();
  const firstApproved = serviceQuery.docs.find(item => item.data()?.status === 'approved');
  if (!firstApproved) return { ok: true, eligible: false, points: 0 };
  const serviceRef = firstApproved.ref;
  const walletRef = db.collection('pointWallets').doc(uid);
  const claimRef = db.collection('pointBonusClaims').doc('first_service_' + uid);
  return db.runTransaction(async tx => {
    const [serviceSnap, walletSnap, claimSnap] = await Promise.all([tx.get(serviceRef), tx.get(walletRef), tx.get(claimRef)]);
    if (claimSnap.exists) return { ok: true, alreadyClaimed: true, points: 0 };
    if (!serviceSnap.exists || serviceSnap.data()?.status !== 'approved' || serviceSnap.data()?.ownerId !== uid) {
      return { ok: true, eligible: false, points: 0 };
    }
    const wallet = walletDefaults(walletSnap.exists ? walletSnap.data() : {});
    tx.set(walletRef, {
      ...wallet,
      availablePoints: wallet.availablePoints + 10,
      totalEarnedPoints: wallet.totalEarnedPoints + 10,
      updatedAt: now()
    }, { merge: true });
    tx.create(claimRef, { userId: uid, type: 'first_approved_service', serviceId: serviceRef.id, amountPoints: 10, createdAt: now() });
    writeTxn(tx, db, {
      userId: uid, type: 'first_service_reward', direction: 'credit', amountPoints: 10,
      status: 'completed', referenceId: serviceRef.id, note: 'مكافأة أول خدمة تم اعتمادها'
    });
    return { ok: true, alreadyClaimed: false, points: 10 };
  });
}

export async function payOrderWithPoints({ db, uid, orderId }) {
  const orderRef = db.collection('orders').doc(orderId);
  return db.runTransaction(async tx => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new Error('ORDER_NOT_FOUND');
    const order = orderSnap.data() || {};
    if (order.userId !== uid) throw new Error('NOT_ORDER_BUYER');
    if (order.status !== 'pending' || order.paymentStatus !== 'pending' || order.financeStatus !== 'unfunded') {
      throw new Error('ORDER_NOT_PAYABLE');
    }
    if (!order.sellerId || order.sellerId === uid) throw new Error('INVALID_SELLER');
    const split = splitPointsCommission(order.totalPrice ?? order.price);
    const buyerWalletRef = db.collection('pointWallets').doc(uid);
    const sellerWalletRef = db.collection('pointWallets').doc(order.sellerId);
    const platformWalletRef = db.collection('pointPlatformWallets').doc('main');
    const [buyerSnap, sellerSnap, platformSnap] = await Promise.all([
      tx.get(buyerWalletRef), tx.get(sellerWalletRef), tx.get(platformWalletRef)
    ]);
    const buyer = walletDefaults(buyerSnap.exists ? buyerSnap.data() : {});
    const seller = walletDefaults(sellerSnap.exists ? sellerSnap.data() : {});
    const platform = walletDefaults(platformSnap.exists ? platformSnap.data() : {});
    if (buyer.availablePoints < split.totalPoints) throw new Error('INSUFFICIENT_POINTS');
    const buyerWithdrawablePointsUsed = withdrawablePointsToConsume(buyer, split.totalPoints);
    tx.set(buyerWalletRef, {
      ...buyer,
      availablePoints: buyer.availablePoints - split.totalPoints,
      withdrawablePoints: buyer.withdrawablePoints - buyerWithdrawablePointsUsed,
      totalSpentPoints: buyer.totalSpentPoints + split.totalPoints,
      updatedAt: now()
    }, { merge: true });
    tx.set(sellerWalletRef, {
      ...seller,
      pendingPoints: seller.pendingPoints + split.sellerNetPoints,
      updatedAt: now()
    }, { merge: true });
    tx.set(platformWalletRef, {
      ...platform,
      pendingPoints: platform.pendingPoints + split.platformFee,
      updatedAt: now()
    }, { merge: true });
    writeTxn(tx, db, {
      userId: uid, type: 'order_points_payment', direction: 'debit', amountPoints: split.totalPoints,
      status: 'completed', referenceId: orderId, note: 'دفع طلب خدمة بالنقاط'
    });
    writeTxn(tx, db, {
      userId: order.sellerId, type: 'sale_pending_credit', direction: 'credit', amountPoints: split.sellerNetPoints,
      status: 'pending', referenceId: orderId, note: 'صافي بيع معلّق حتى اكتمال الطلب'
    });
    writeTxn(tx, db, {
      userId: '__platform__', type: 'platform_commission_pending', direction: 'credit', amountPoints: split.platformFee,
      status: 'pending', referenceId: orderId, note: 'عمولة المنصة 10% — معلّقة حتى اكتمال الطلب'
    });
    tx.update(orderRef, {
      paymentStatus: 'paid',
      paymentProvider: 'points',
      paymentId: 'POINTS-' + orderId,
      paidAt: now(),
      platformFee: split.platformFee,
      sellerNetAmount: split.sellerNetPoints,
      financeStatus: 'points_escrowed',
      pointsPaymentState: 'pending',
      pointsAmount: split.totalPoints,
      pointsCommission: split.platformFee,
      sellerNetPoints: split.sellerNetPoints,
      buyerWithdrawablePointsUsed,
      updatedAt: now()
    });
    return { ok: true, orderId, ...split, paymentProvider: 'points' };
  });
}

export async function releasePointsOrder({ db, uid, orderId }) {
  const orderRef = db.collection('orders').doc(orderId);
  return db.runTransaction(async tx => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new Error('ORDER_NOT_FOUND');
    const order = orderSnap.data() || {};
    if (order.userId !== uid) throw new Error('NOT_ORDER_BUYER');
    if (!['delivered', 'redelivered'].includes(order.status)) throw new Error('ORDER_NOT_DELIVERED');
    if (order.paymentProvider !== 'points' || order.pointsPaymentState !== 'pending') throw new Error('ORDER_NOT_FUNDED');
    const sellerAmount = toWholePoints(order.sellerNetPoints, { min: 0, max: 100000 });
    const fee = toWholePoints(order.pointsCommission, { min: 0, max: 100000 });
    if (sellerAmount === null || fee === null) throw new Error('INVALID_POINTS_ORDER');
    const sellerRef = db.collection('pointWallets').doc(order.sellerId);
    const platformRef = db.collection('pointPlatformWallets').doc('main');
    const [sellerSnap, platformSnap] = await Promise.all([tx.get(sellerRef), tx.get(platformRef)]);
    const seller = walletDefaults(sellerSnap.exists ? sellerSnap.data() : {});
    const platform = walletDefaults(platformSnap.exists ? platformSnap.data() : {});
    if (seller.pendingPoints < sellerAmount || platform.pendingPoints < fee) throw new Error('POINTS_ESCROW_MISMATCH');
    tx.set(sellerRef, {
      ...seller,
      pendingPoints: seller.pendingPoints - sellerAmount,
      availablePoints: seller.availablePoints + sellerAmount,
      withdrawablePoints: seller.withdrawablePoints + sellerAmount,
      totalEarnedPoints: seller.totalEarnedPoints + sellerAmount,
      updatedAt: now()
    }, { merge: true });
    tx.set(platformRef, {
      ...platform,
      pendingPoints: platform.pendingPoints - fee,
      availablePoints: platform.availablePoints + fee,
      totalEarnedPoints: platform.totalEarnedPoints + fee,
      updatedAt: now()
    }, { merge: true });
    writeTxn(tx, db, {
      userId: order.sellerId, type: 'sale_release', direction: 'credit', amountPoints: sellerAmount,
      status: 'completed', referenceId: orderId, note: 'تحويل صافي البيع إلى الرصيد المتاح بعد اكتمال الطلب'
    });
    writeTxn(tx, db, {
      userId: '__platform__', type: 'platform_commission_release', direction: 'credit', amountPoints: fee,
      status: 'completed', referenceId: orderId, note: 'اعتماد عمولة المنصة بعد اكتمال الطلب'
    });
    tx.update(orderRef, {
      status: 'completed',
      financeStatus: 'points_released',
      pointsPaymentState: 'completed',
      completedAt: now(),
      updatedAt: now()
    });
    return { ok: true, orderId, sellerNetPoints: sellerAmount, platformFee: fee };
  });
}

export async function cancelPointsOrder({ db, uid, orderId }) {
  const orderRef = db.collection('orders').doc(orderId);
  return db.runTransaction(async tx => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new Error('ORDER_NOT_FOUND');
    const order = orderSnap.data() || {};
    if (order.userId !== uid) throw new Error('NOT_ORDER_BUYER');
    if (order.status !== 'pending' || order.paymentProvider !== 'points' || order.pointsPaymentState !== 'pending') {
      throw new Error('ORDER_NOT_CANCELLABLE');
    }
    const total = toWholePoints(order.pointsAmount, { min: 1, max: 100000 });
    const sellerAmount = toWholePoints(order.sellerNetPoints, { min: 0, max: 100000 });
    const fee = toWholePoints(order.pointsCommission, { min: 0, max: 100000 });
    const buyerWithdrawablePointsUsed = toWholePoints(order.buyerWithdrawablePointsUsed ?? 0, { min: 0, max: total ?? 0 });
    if (total === null || sellerAmount === null || fee === null || buyerWithdrawablePointsUsed === null) throw new Error('INVALID_POINTS_ORDER');
    const buyerRef = db.collection('pointWallets').doc(uid);
    const sellerRef = db.collection('pointWallets').doc(order.sellerId);
    const platformRef = db.collection('pointPlatformWallets').doc('main');
    const [buyerSnap, sellerSnap, platformSnap] = await Promise.all([tx.get(buyerRef), tx.get(sellerRef), tx.get(platformRef)]);
    const buyer = walletDefaults(buyerSnap.exists ? buyerSnap.data() : {});
    const seller = walletDefaults(sellerSnap.exists ? sellerSnap.data() : {});
    const platform = walletDefaults(platformSnap.exists ? platformSnap.data() : {});
    if (seller.pendingPoints < sellerAmount || platform.pendingPoints < fee || buyer.totalSpentPoints < total) throw new Error('POINTS_ESCROW_MISMATCH');
    tx.set(buyerRef, {
      ...buyer,
      availablePoints: buyer.availablePoints + total,
      withdrawablePoints: buyer.withdrawablePoints + buyerWithdrawablePointsUsed,
      totalSpentPoints: buyer.totalSpentPoints - total,
      updatedAt: now()
    }, { merge: true });
    tx.set(sellerRef, {
      ...seller,
      pendingPoints: seller.pendingPoints - sellerAmount,
      updatedAt: now()
    }, { merge: true });
    tx.set(platformRef, {
      ...platform,
      pendingPoints: platform.pendingPoints - fee,
      updatedAt: now()
    }, { merge: true });
    writeTxn(tx, db, {
      userId: uid, type: 'order_points_refund', direction: 'credit', amountPoints: total,
      status: 'completed', referenceId: orderId, note: 'استرداد نقاط الطلب الملغي'
    });
    writeTxn(tx, db, {
      userId: order.sellerId, type: 'sale_reversal', direction: 'debit', amountPoints: sellerAmount,
      status: 'completed', referenceId: orderId, note: 'إلغاء صافي البيع المعلّق'
    });
    writeTxn(tx, db, {
      userId: '__platform__', type: 'platform_commission_reversal', direction: 'debit', amountPoints: fee,
      status: 'completed', referenceId: orderId, note: 'إلغاء عمولة الطلب'
    });
    tx.update(orderRef, {
      status: 'cancelled',
      paymentStatus: 'refunded',
      financeStatus: 'points_refunded',
      pointsPaymentState: 'refunded',
      refundedAt: now(),
      updatedAt: now()
    });
    return { ok: true, orderId, refundedPoints: total };
  });
}
