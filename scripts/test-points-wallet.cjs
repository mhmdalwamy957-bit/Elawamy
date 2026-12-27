const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function createFakeDb(initial = {}) {
  const records = new Map(Object.entries(initial));
  let autoId = 0;
  let transactionQueue = Promise.resolve();

  function makeRef(collection, id) {
    const docId = id || ('auto-' + (++autoId));
    return { id: docId, key: collection + '/' + docId };
  }

  return {
    collection(name) {
      return { doc: id => makeRef(name, id) };
    },
    read(collection, id) {
      return records.get(collection + '/' + id);
    },
    all(collection) {
      return [...records.entries()]
        .filter(([key]) => key.startsWith(collection + '/'))
        .map(([key, value]) => ({ id: key.slice(collection.length + 1), ...value }));
    },
    runTransaction(work) {
      const current = transactionQueue.then(async () => {
        const writes = [];
        const tx = {
          async get(ref) {
            const value = records.get(ref.key);
            return { exists: value !== undefined, data: () => value };
          },
          create(ref, value) { writes.push({ type: 'create', ref, value }); },
          set(ref, value, options = {}) { writes.push({ type: 'set', ref, value, merge: options.merge === true }); },
          update(ref, value) { writes.push({ type: 'update', ref, value }); }
        };
        const result = await work(tx);
        for (const write of writes) {
          const previous = records.get(write.ref.key);
          if (write.type === 'create') {
            if (previous !== undefined) throw new Error('FAKE_FIRESTORE_ALREADY_EXISTS');
            records.set(write.ref.key, write.value);
          } else if (write.type === 'update') {
            if (previous === undefined) throw new Error('FAKE_FIRESTORE_NOT_FOUND');
            records.set(write.ref.key, { ...previous, ...write.value });
          } else {
            records.set(write.ref.key, write.merge
              ? { ...(previous || {}), ...write.value }
              : write.value);
          }
        }
        return result;
      });
      transactionQueue = current.catch(() => {});
      return current;
    }
  };
}

(async () => {
  const {
    toWholePoints,
    splitPointsCommission,
    withdrawablePointsToConsume,
    buildPointsWithdrawalId,
    requestPointsWithdrawal,
    processPointsWithdrawal
  } = await import('../server/points-wallet.js');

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

  // Purchased and promotional points are spent first; sale earnings remain withdrawable.
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 40), 0);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 100), 0);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 50 }, 170), 20);
  assert.equal(withdrawablePointsToConsume({ availablePoints: 200, withdrawablePoints: 200 }, 75), 75);

  const requestKey = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
  const withdrawalId = buildPointsWithdrawalId('user-one', requestKey);
  assert.match(withdrawalId, /^wd_[a-f0-9]{64}$/);
  assert.equal(buildPointsWithdrawalId('user-one', requestKey), withdrawalId);
  assert.notEqual(buildPointsWithdrawalId('user-two', requestKey), withdrawalId);
  assert.throws(
    () => buildPointsWithdrawalId('user-one', 'short'),
    error => error.message === 'INVALID_WITHDRAWAL_IDEMPOTENCY_KEY'
  );

  const db = createFakeDb({
    'pointWallets/user-one': {
      availablePoints: 600,
      withdrawablePoints: 600,
      lockedPoints: 0,
      totalSpentPoints: 0
    }
  });
  const request = {
    db,
    uid: 'user-one',
    amount: 200,
    account: '01023341562',
    idempotencyKey: requestKey
  };
  const firstWithdrawal = await requestPointsWithdrawal(request);
  const retryWithdrawal = await requestPointsWithdrawal(request);
  assert.equal(firstWithdrawal.withdrawalId, retryWithdrawal.withdrawalId);
  assert.equal(firstWithdrawal.alreadyRequested, false);
  assert.equal(retryWithdrawal.alreadyRequested, true);
  assert.equal(retryWithdrawal.status, 'pending');
  assert.equal(db.read('pointWallets', 'user-one').availablePoints, 400);
  assert.equal(db.read('pointWallets', 'user-one').withdrawablePoints, 400);
  assert.equal(db.read('pointWallets', 'user-one').lockedPoints, 200);
  assert.equal(db.all('pointWithdrawals').length, 1);
  assert.equal(db.all('pointTransactions').length, 1);

  await assert.rejects(
    requestPointsWithdrawal({ ...request, amount: 250 }),
    error => error.message === 'WITHDRAWAL_IDEMPOTENCY_KEY_REUSED'
  );
  assert.equal(db.read('pointWallets', 'user-one').lockedPoints, 200);
  assert.equal(db.all('pointWithdrawals').length, 1);

  await assert.rejects(
    requestPointsWithdrawal({
      ...request,
      idempotencyKey: 'abcdef0123456789abcdef0123456789'
    }),
    error => error.message === 'WITHDRAWAL_ALREADY_PENDING'
  );

  const paid = await processPointsWithdrawal({
    db,
    adminUid: 'admin-one',
    withdrawalId: firstWithdrawal.withdrawalId,
    action: 'mark_paid',
    transferReference: 'VC-REF-0001'
  });
  assert.equal(paid.status, 'paid');
  assert.equal(db.read('pointWallets', 'user-one').lockedPoints, 0);
  assert.equal(db.read('pointWallets', 'user-one').totalSpentPoints, 200);

  const secondWithdrawal = await requestPointsWithdrawal({
    ...request,
    amount: 200,
    idempotencyKey: 'abcdef0123456789abcdef0123456789'
  });
  await assert.rejects(
    processPointsWithdrawal({
      db,
      adminUid: 'admin-two',
      withdrawalId: secondWithdrawal.withdrawalId,
      action: 'mark_paid',
      transferReference: 'VC-REF-0001'
    }),
    error => error.message === 'DUPLICATE_WITHDRAWAL_TRANSFER_REFERENCE'
  );
  assert.equal(db.read('pointWallets', 'user-one').lockedPoints, 200);
  const secondPaid = await processPointsWithdrawal({
    db,
    adminUid: 'admin-two',
    withdrawalId: secondWithdrawal.withdrawalId,
    action: 'mark_paid',
    transferReference: 'VC-REF-0002'
  });
  assert.equal(secondPaid.status, 'paid');
  assert.equal(db.read('pointWallets', 'user-one').lockedPoints, 0);
  assert.equal(db.all('pointWithdrawalPayoutRefs').length, 2);


  const insufficientDb = createFakeDb({
    'pointWallets/user-three': {
      availablePoints: 500,
      withdrawablePoints: 100,
      lockedPoints: 0
    }
  });
  await assert.rejects(
    requestPointsWithdrawal({
      db: insufficientDb,
      uid: 'user-three',
      amount: 200,
      account: '01012345678',
      idempotencyKey: 'abcdef0123456789abcdef0123456789'
    }),
    error => error.message === 'INSUFFICIENT_WITHDRAWABLE_POINTS'
  );
  assert.equal(insufficientDb.read('pointWallets', 'user-three').availablePoints, 500);
  assert.equal(insufficientDb.read('pointWallets', 'user-three').lockedPoints, 0);

  const root = path.join(__dirname, '..');
  const serverSource = fs.readFileSync(path.join(root, 'server/server.js'), 'utf8');
  const walletSource = fs.readFileSync(path.join(root, 'server/points-wallet.js'), 'utf8');
  const walletUi = fs.readFileSync(path.join(root, 'public/js/points-wallet.js'), 'utf8');
  const adminUi = fs.readFileSync(path.join(root, 'public/js/admin-points-wallet.js'), 'utf8');
  const checkoutUi = fs.readFileSync(path.join(root, 'public/js/order-checkout.js'), 'utf8');
  const indexes = JSON.parse(fs.readFileSync(path.join(root, 'firestore.indexes.json'), 'utf8'));
  assert.ok(serverSource.includes("['escrowed', 'direct_paid', 'points_escrowed']"), 'seller acceptance must allow escrowed points orders');
  assert.match(serverSource, /idempotencyKey: String\(req\.body\?\.idempotencyKey/);
  assert.match(serverSource, /pointTopUps'\)\.where\('status', '==', 'pending'\)/);
  assert.match(serverSource, /pointWithdrawals'\)\.where\('status', '==', 'pending'\)/);
  assert.match(walletSource, /orderBy\('createdAt', 'desc'\)/);
  assert.match(walletUi, /getWithdrawalIdempotencyKey/);
  assert.match(walletUi, /alreadyRequested/);
  assert.match(serverSource, /WITHDRAWAL_ALREADY_PENDING/);
  assert.match(serverSource, /DUPLICATE_WITHDRAWAL_TRANSFER_REFERENCE/);
  assert.match(walletSource, /pointWithdrawalPayoutRefs/);
  const rulesSource = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.match(rulesSource, /match \/pointWithdrawalPayoutRefs/);
  assert.match(rulesSource, /DUPLICATE_WITHDRAWAL_TRANSFER_REFERENCE|pointWithdrawalPayoutRefs/);
  assert.match(adminUi, /pendingWithdrawalsPoints/);
  assert.match(checkoutUi, /تُقرّب لأسفل/);
  for (const collection of ['pointTransactions', 'pointTopUps', 'pointWithdrawals']) {
    assert.ok(indexes.indexes.some(index => index.collectionGroup === collection
      && index.fields.some(field => field.fieldPath === 'userId')
      && index.fields.some(field => field.fieldPath === 'createdAt')));
  }
  assert.ok(indexes.indexes.some(index => index.collectionGroup === 'pointTopUps'
    && index.fields.some(field => field.fieldPath === 'status')
    && index.fields.some(field => field.fieldPath === 'createdAt')));
  assert.ok(indexes.indexes.some(index => index.collectionGroup === 'pointWithdrawals'
    && index.fields.some(field => field.fieldPath === 'status')
    && index.fields.some(field => field.fieldPath === 'createdAt')));

  console.log('Points wallet tests passed: whole points, commission conservation, withdrawal eligibility, retry idempotency, one pending withdrawal per user, duplicate payout-reference blocking, locked-balance protection, ordered history, admin queues, and Firestore indexes.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
