'use strict';

const fs = require('node:fs');

(async () => {
  const [{ initializeTestEnvironment, assertFails, assertSucceeds }, firestore] = await Promise.all([
    import('@firebase/rules-unit-testing'),
    import('firebase/firestore')
  ]);
  const { doc, getDoc, setDoc, updateDoc, Timestamp } = firestore;
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const env = await initializeTestEnvironment({
    projectId: 'demo-elawamy-firestore-rules',
    firestore: { rules }
  });

  try {
    const alice = env.authenticatedContext('alice').firestore();
    const bob = env.authenticatedContext('bob').firestore();
    const admin = env.authenticatedContext('admin-user', { admin: true }).firestore();
    const charlie = env.authenticatedContext('charlie').firestore();
    const anonymous = env.unauthenticatedContext().firestore();

    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await setDoc(doc(db, 'privateUserDetails/alice'), {
        fullName: 'محمد أحمد علي محمود', birthDate: '1990-01-01',
        preferredPaymentMethod: 'instapay', updatedAt: Timestamp.now()
      });
      await setDoc(doc(db, 'userControls/alice'), {
        disabledFeatures: [], reason: '', updatedBy: 'admin-user', updatedAt: Timestamp.now()
      });
      await setDoc(doc(db, 'aiTeamTasks/task-private'), { owner: 'alice' });
      await setDoc(doc(db, 'adminUserAccessLogs/audit-private'), { action: 'ai_task_approved', actorUid: 'admin-user' });
      await setDoc(doc(db, 'aiTeamPushTokens/admin-device'), {
        uid: 'admin-user', token: 'test-token-not-a-real-credential', enabled: true
      });
      await setDoc(doc(db, 'aiTeamProposalRuns/2026-12-10__slot-0'), { status: 'created' });
      await setDoc(doc(db, 'aiTeamSettings/scheduler'), { frequencyPerDay: 2 });
      await setDoc(doc(db, 'aiTeamAdminSettings/admin-user'), { notifications: { proposals: true } });
      await setDoc(doc(db, 'barberBookings/booking-private'), { owner: 'alice' });
      await setDoc(doc(db, 'services/public-approved'), { ownerId: 'seller-1', status: 'approved' });
      const networkTimestamp = Timestamp.now();
      await setDoc(doc(db, 'networkMembers/alice'), {
        displayName: 'Alice Network', bio: 'Visible network profile', discoverable: true,
        lastSeen: networkTimestamp, createdAt: networkTimestamp, updatedAt: networkTimestamp
      });
      await setDoc(doc(db, 'networkMembers/private-member'), {
        displayName: 'Private Member', bio: '', discoverable: false,
        lastSeen: networkTimestamp, createdAt: networkTimestamp, updatedAt: networkTimestamp
      });
      await setDoc(doc(db, 'networkLocations/alice'), {
        userId: 'alice', displayName: 'Alice Network', latitude: 30.1, longitude: 31.2,
        precision: 'coarse-0.1-degree', discoverable: true, consented: true, updatedAt: networkTimestamp
      });
      await setDoc(doc(db, 'pointWallets/alice'), { availablePoints: 100, withdrawablePoints: 20 });
      await setDoc(doc(db, 'pointTransactions/tx-alice'), { userId: 'alice', amountPoints: 5, type: 'signup_reward' });
      await setDoc(doc(db, 'pointTopUps/topup-alice'), { userId: 'alice', amountPoints: 100, status: 'pending' });
      await setDoc(doc(db, 'pointWithdrawals/withdrawal-alice'), { userId: 'alice', amountPoints: 200, status: 'pending' });
      await setDoc(doc(db, 'verificationRequests/alice'), {
        userId: 'alice', fullName: 'Alice Test', country: 'EG', phone: '01000000000',
        note: '', status: 'pending', feePoints: 30, createdAt: Timestamp.now(), updatedAt: Timestamp.now()
      });
    });

    await assertSucceeds(getDoc(doc(alice, 'privateUserDetails/alice')));
    await assertFails(getDoc(doc(bob, 'privateUserDetails/alice')));
    await assertFails(getDoc(doc(anonymous, 'privateUserDetails/alice')));
    await assertFails(setDoc(doc(alice, 'privateUserDetails/bob'), {
      fullName: 'محمد أحمد علي محمود', birthDate: '1990-01-01',
      preferredPaymentMethod: 'instapay', updatedAt: Timestamp.now()
    }));

    await assertFails(getDoc(doc(alice, 'userControls/alice')));
    await assertSucceeds(getDoc(doc(admin, 'userControls/alice')));
    await assertFails(updateDoc(doc(alice, 'userControls/alice'), { reason: 'unauthorized' }));
    await assertSucceeds(updateDoc(doc(admin, 'userControls/alice'), {
      disabledFeatures: ['selling'], reason: 'reviewed', updatedBy: 'admin-user', updatedAt: Timestamp.now()
    }));

    await assertFails(getDoc(doc(alice, 'aiTeamTasks/task-private')));
    await assertFails(getDoc(doc(admin, 'aiTeamTasks/task-private')));
    await assertFails(getDoc(doc(admin, 'adminUserAccessLogs/audit-private')));
    await assertFails(setDoc(doc(admin, 'adminUserAccessLogs/client-write'), { action: 'forged' }));
    await assertFails(setDoc(doc(admin, 'aiTeamTasks/client-write'), { unsafe: true }));
    await assertFails(getDoc(doc(admin, 'aiTeamPushTokens/admin-device')));
    await assertFails(setDoc(doc(admin, 'aiTeamPushTokens/client-write'), { token: 'forged' }));
    await assertFails(getDoc(doc(admin, 'aiTeamProposalRuns/2026-12-10')));
    await assertFails(setDoc(doc(admin, 'aiTeamProposalRuns/client-write'), { status: 'created' }));
    await assertFails(getDoc(doc(admin, 'aiTeamSettings/scheduler')));
    await assertFails(setDoc(doc(admin, 'aiTeamSettings/client-write'), { frequencyPerDay: 4 }));
    await assertFails(getDoc(doc(admin, 'aiTeamAdminSettings/admin-user')));
    await assertFails(setDoc(doc(admin, 'aiTeamAdminSettings/client-write'), { notifications: {} }));
    await assertFails(getDoc(doc(alice, 'barberBookings/booking-private')));
    await assertFails(getDoc(doc(admin, 'barberBookings/booking-private')));
    await assertFails(setDoc(doc(admin, 'barberBookings/client-write'), { unsafe: true }));


    // Points wallets are readable only by their owner/admin and writable only by trusted server code.
    await assertSucceeds(getDoc(doc(alice, 'pointWallets/alice')));
    await assertSucceeds(getDoc(doc(admin, 'pointWallets/alice')));
    await assertFails(getDoc(doc(bob, 'pointWallets/alice')));
    await assertFails(setDoc(doc(alice, 'pointWallets/alice'), { availablePoints: 999999 }));
    await assertFails(updateDoc(doc(alice, 'pointWallets/alice'), { availablePoints: 999999 }));
    await assertFails(setDoc(doc(admin, 'pointWallets/alice'), { availablePoints: 999999 }));

    await assertSucceeds(getDoc(doc(alice, 'pointTransactions/tx-alice')));
    await assertFails(getDoc(doc(bob, 'pointTransactions/tx-alice')));
    await assertFails(setDoc(doc(alice, 'pointTransactions/forged'), { userId: 'alice', amountPoints: 100000 }));
    await assertFails(setDoc(doc(admin, 'pointTransactions/forged'), { userId: 'alice', amountPoints: 100000 }));

    await assertSucceeds(getDoc(doc(alice, 'pointTopUps/topup-alice')));
    await assertFails(getDoc(doc(bob, 'pointTopUps/topup-alice')));
    await assertFails(updateDoc(doc(alice, 'pointTopUps/topup-alice'), { status: 'approved' }));
    await assertFails(updateDoc(doc(admin, 'pointTopUps/topup-alice'), { status: 'approved' }));

    await assertSucceeds(getDoc(doc(alice, 'pointWithdrawals/withdrawal-alice')));
    await assertFails(getDoc(doc(bob, 'pointWithdrawals/withdrawal-alice')));
    await assertFails(updateDoc(doc(alice, 'pointWithdrawals/withdrawal-alice'), { status: 'paid' }));
    await assertFails(updateDoc(doc(admin, 'pointWithdrawals/withdrawal-alice'), { status: 'paid' }));

    await assertSucceeds(getDoc(doc(alice, 'verificationRequests/alice')));
    await assertFails(getDoc(doc(bob, 'verificationRequests/alice')));
    await assertFails(setDoc(doc(alice, 'verificationRequests/alice'), { status: 'pending' }));
    await assertFails(setDoc(doc(admin, 'verificationRequests/forged'), { status: 'approved' }));
    await assertSucceeds(updateDoc(doc(admin, 'verificationRequests/alice'), {
      status: 'approved', reviewedBy: 'admin-user', reviewNote: 'verified', updatedAt: Timestamp.now()
    }));

    const newMemberTimestamp = Timestamp.now();
    await assertSucceeds(setDoc(doc(bob, 'networkMembers/bob'), {
      displayName: 'Bob Network', bio: '', discoverable: false,
      lastSeen: newMemberTimestamp, createdAt: newMemberTimestamp, updatedAt: newMemberTimestamp
    }));
    await assertSucceeds(getDoc(doc(bob, 'networkMembers/bob')));
    await assertFails(getDoc(doc(alice, 'networkMembers/bob')));

    // Network directory is opt-in, signed-in only, and each member owns their profile.
    await assertSucceeds(getDoc(doc(alice, 'networkMembers/alice')));
    await assertSucceeds(getDoc(doc(bob, 'networkMembers/alice')));
    await assertFails(getDoc(doc(anonymous, 'networkMembers/alice')));
    await assertFails(getDoc(doc(bob, 'networkMembers/private-member')));
    await assertFails(updateDoc(doc(bob, 'networkMembers/alice'), { displayName: 'Impersonated' }));
    await assertSucceeds(updateDoc(doc(alice, 'networkMembers/alice'), {
      discoverable: false, updatedAt: Timestamp.now()
    }));
    await assertFails(getDoc(doc(bob, 'networkMembers/alice')));
    await assertSucceeds(getDoc(doc(alice, 'networkMembers/alice')));

    // Approximate map coordinates are private to the authenticated API; clients cannot read or forge them.
    await assertFails(getDoc(doc(alice, 'networkLocations/alice')));
    await assertFails(getDoc(doc(bob, 'networkLocations/alice')));
    await assertFails(setDoc(doc(alice, 'networkLocations/bob'), {
      userId: 'bob', latitude: 1, longitude: 2, consented: true, discoverable: true, updatedAt: Timestamp.now()
    }));

    // Group messages are private to the explicit member list; open rooms can be joined one user at a time.
    const now = Timestamp.now();
    await assertSucceeds(setDoc(doc(alice, 'conversations/private-group'), {
      kind: 'group', groupName: 'فريق العوامي', memberIds: ['alice', 'bob'],
      createdBy: 'alice', isPublicRoom: false, createdAt: now, updatedAt: now
    }));
    await assertSucceeds(getDoc(doc(bob, 'conversations/private-group')));
    await assertFails(getDoc(doc(charlie, 'conversations/private-group')));
    await assertSucceeds(setDoc(doc(bob, 'conversations/private-group/messages/bob-message'), {
      senderId: 'bob', text: 'مرحبًا بالمجموعة', createdAt: Timestamp.now()
    }));
    await assertFails(setDoc(doc(charlie, 'conversations/private-group/messages/outsider-message'), {
      senderId: 'charlie', text: 'رسالة غير مصرح بها', createdAt: Timestamp.now()
    }));

    await assertSucceeds(setDoc(doc(alice, 'conversations/open-room'), {
      kind: 'room', groupName: 'غرفة عامة', memberIds: ['alice'],
      createdBy: 'alice', isPublicRoom: true, createdAt: now, updatedAt: now
    }));
    await assertSucceeds(getDoc(doc(charlie, 'conversations/open-room')));
    await assertSucceeds(updateDoc(doc(bob, 'conversations/open-room'), {
      memberIds: ['alice', 'bob'], updatedAt: Timestamp.now()
    }));
    await assertSucceeds(setDoc(doc(bob, 'conversations/open-room/messages/joined-message'), {
      senderId: 'bob', text: 'انضممت للغرفة', createdAt: Timestamp.now()
    }));
    await assertFails(updateDoc(doc(charlie, 'conversations/open-room'), {
      memberIds: ['alice', 'bob', 'charlie', 'someone-else'], updatedAt: Timestamp.now()
    }));

    // Call setup is allowed only between the two participants of an existing conversation.
    await assertSucceeds(setDoc(doc(alice, 'conversations/direct-call'), {
      buyerId: 'alice', sellerId: 'bob', createdAt: now, updatedAt: now
    }));
    await assertSucceeds(setDoc(doc(alice, 'networkCalls/call-one'), {
      callerId: 'alice', calleeId: 'bob', conversationId: 'direct-call',
      mode: 'video', status: 'ringing', offer: '{"type":"offer"}',
      createdAt: now, updatedAt: now
    }));
    await assertSucceeds(getDoc(doc(bob, 'networkCalls/call-one')));
    await assertFails(getDoc(doc(charlie, 'networkCalls/call-one')));
    await assertSucceeds(updateDoc(doc(bob, 'networkCalls/call-one'), {
      answer: '{"type":"answer"}', status: 'accepted', updatedAt: Timestamp.now()
    }));
    await assertSucceeds(setDoc(doc(alice, 'networkCalls/call-one/candidates/alice-candidate'), {
      fromUid: 'alice', candidate: '{"candidate":"test"}', createdAt: Timestamp.now()
    }));
    await assertSucceeds(getDoc(doc(bob, 'networkCalls/call-one/candidates/alice-candidate')));
    await assertFails(setDoc(doc(charlie, 'networkCalls/call-one/candidates/forged'), {
      fromUid: 'charlie', candidate: '{"candidate":"forged"}', createdAt: Timestamp.now()
    }));

    await assertSucceeds(getDoc(doc(anonymous, 'services/public-approved')));
    console.log('Firestore Emulator tests passed: private user isolation, opt-in member profiles, server-only coarse locations, private groups, joinable rooms, conversation-scoped WebRTC signaling, and existing admin/points/service rules.');
  } finally {
    await env.cleanup();
  }
})().catch(error => {
  console.error('Firestore rules emulator tests failed:', error);
  process.exitCode = 1;
});
