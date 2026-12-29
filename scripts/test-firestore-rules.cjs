'use strict';

const fs = require('node:fs');

(async () => {
  const [{ initializeTestEnvironment, assertFails, assertSucceeds }, firestore] = await Promise.all([
    import('@firebase/rules-unit-testing'),
    import('firebase/firestore')
  ]);
  const { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, Timestamp } = firestore;
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const env = await initializeTestEnvironment({
    projectId: 'demo-elawamy-firestore-rules',
    firestore: { rules }
  });

  try {
    const alice = env.authenticatedContext('alice').firestore();
    const bob = env.authenticatedContext('bob').firestore();
    const privateMember = env.authenticatedContext('private-member').firestore();
    const admin = env.authenticatedContext('admin-user', { admin: true }).firestore();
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
      await setDoc(doc(db, 'networkMapLocations/alice'), {
        lat10: 300, lng10: 310, mapVisible: true, updatedAt: networkTimestamp
      });
      await setDoc(doc(db, 'networkStories/story-active'), {
        authorId: 'alice', authorName: 'Alice Network', text: 'A live story',
        background: 'emerald', durationUnit: 'hours', durationValue: 24, durationHours: 24,
        status: 'active', createdAt: networkTimestamp,
        expiresAt: Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000)
      });
      await setDoc(doc(db, 'networkStories/story-expired'), {
        authorId: 'alice', authorName: 'Alice Network', text: 'An expired story',
        background: 'ocean', durationUnit: 'hours', durationValue: 1, durationHours: 1,
        status: 'active', createdAt: networkTimestamp,
        expiresAt: Timestamp.fromMillis(Date.now() - 60 * 1000)
      });
      await setDoc(doc(db, 'pointWallets/alice'), { availablePoints: 100, withdrawablePoints: 20 });
      await setDoc(doc(db, 'pointTransactions/tx-alice'), { userId: 'alice', amountPoints: 5, type: 'signup_reward' });
      await setDoc(doc(db, 'pointTopUps/topup-alice'), { userId: 'alice', amountPoints: 100, status: 'pending' });
      await setDoc(doc(db, 'pointWithdrawals/withdrawal-alice'), { userId: 'alice', amountPoints: 200, status: 'pending' });
      await setDoc(doc(db, 'verificationRequests/alice'), {
        userId: 'alice', fullName: 'Alice Test', country: 'EG', phone: '01000000000',
        note: '', status: 'pending', feePoints: 30, createdAt: Timestamp.now(), updatedAt: Timestamp.now()
      });
      const rtcTimestamp = Timestamp.now();
      await setDoc(doc(db, 'chatGroups/group-alice-bob'), {
        name: 'Network Team', createdBy: 'alice', memberIds: ['alice', 'bob'],
        createdAt: rtcTimestamp, updatedAt: rtcTimestamp,
        lastMessage: 'Welcome', lastSenderId: 'alice'
      });
      await setDoc(doc(db, 'chatGroups/group-alice-bob/messages/message-one'), {
        senderId: 'alice', senderName: 'Alice Network', text: 'Welcome to the group',
        createdAt: rtcTimestamp
      });
      await setDoc(doc(db, 'calls/call-alice-bob'), {
        callerId: 'alice', calleeId: 'bob', callerName: 'Alice Network',
        kind: 'audio', status: 'ringing',
        offer: { type: 'offer', sdp: 'test-offer-sdp' },
        createdAt: rtcTimestamp, updatedAt: rtcTimestamp
      });
      await setDoc(doc(db, 'calls/call-alice-bob/candidates/candidate-one'), {
        fromUid: 'alice',
        candidate: { candidate: 'candidate:1 1 UDP 2122260223 192.0.2.1 12345 typ host', sdpMid: '0', sdpMLineIndex: 0 },
        createdAt: rtcTimestamp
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

    // Network stories are API-created, immutable for clients, and readable only until expiry.
    await assertSucceeds(getDoc(doc(alice, 'networkStories/story-active')));
    await assertSucceeds(getDoc(doc(bob, 'networkStories/story-active')));
    await assertFails(getDoc(doc(anonymous, 'networkStories/story-active')));
    await assertSucceeds(getDoc(doc(bob, 'networkStories/story-expired')));
    await assertFails(setDoc(doc(alice, 'networkStories/client-forged'), {
      authorId: 'alice', text: 'Forged story', expiresAt: Timestamp.fromMillis(Date.now() + 3600000)
    }));
    await assertFails(updateDoc(doc(alice, 'networkStories/story-active'), { text: 'Edited from browser' }));
    await assertFails(deleteDoc(doc(bob, 'networkStories/story-active')));
    const activeStories = await getDocs(query(
      collection(bob, 'networkStories'), where('expiresAt', '>', Timestamp.now())
    ));
    if (activeStories.size !== 1 || activeStories.docs[0].id !== 'story-active') {
      throw new Error('Network story feed must return only active stories.');
    }
    const ownStoryDocuments = await getDocs(query(
      collection(alice, 'networkStories'),
      where('authorId', '==', 'alice')
    ));
    const ownActiveStories = ownStoryDocuments.docs.filter(item =>
      item.data().expiresAt.toMillis() > Date.now()
    );
    if (ownActiveStories.length !== 1 || ownActiveStories[0].id !== 'story-active') {
      throw new Error('A member must be able to list only their own active stories for privacy cleanup.');
    }
    await assertSucceeds(deleteDoc(doc(alice, 'networkStories/story-active')));
    const deletedStory = await getDoc(doc(bob, 'networkStories/story-active'));
    if (deletedStory.exists()) throw new Error('A deleted story must disappear from every member feed.');

    // World-map locations are separate, approximate, opt-in records.
    await assertSucceeds(getDoc(doc(alice, 'networkMapLocations/alice')));
    await assertSucceeds(getDoc(doc(bob, 'networkMapLocations/alice')));
    await assertFails(getDoc(doc(anonymous, 'networkMapLocations/alice')));
    await assertFails(setDoc(doc(privateMember, 'networkMapLocations/private-member'), {
      lat10: 300, lng10: 310, mapVisible: true, updatedAt: Timestamp.now()
    }));
    const visibleMapLocations = await getDocs(query(
      collection(bob, 'networkMapLocations'), where('mapVisible', '==', true)
    ));
    if (visibleMapLocations.size !== 1 || visibleMapLocations.docs[0].id !== 'alice') {
      throw new Error('World map query must return only explicitly shared location records.');
    }
    await assertFails(setDoc(doc(bob, 'networkMapLocations/bob'), {
      lat10: 300, lng10: 310, mapVisible: true, updatedAt: Timestamp.now()
    }));
    await assertFails(updateDoc(doc(alice, 'networkMapLocations/alice'), {
      lat10: 901, updatedAt: Timestamp.now()
    }));
    await assertFails(updateDoc(doc(alice, 'networkMapLocations/alice'), {
      lng10: 1801, updatedAt: Timestamp.now()
    }));
    await assertFails(updateDoc(doc(alice, 'networkMapLocations/alice'), {
      latitude: 30, longitude: 31, updatedAt: Timestamp.now()
    }));
    await assertSucceeds(updateDoc(doc(alice, 'networkMapLocations/alice'), {
      lat10: 301, lng10: 311, updatedAt: Timestamp.now()
    }));
    await assertFails(updateDoc(doc(alice, 'networkMembers/alice'), {
      discoverable: false, updatedAt: Timestamp.now()
    }));
    await assertSucceeds(deleteDoc(doc(alice, 'networkMapLocations/alice')));
    await assertFails(getDoc(doc(bob, 'networkMapLocations/alice')));
    await assertFails(updateDoc(doc(bob, 'networkMembers/alice'), { displayName: 'Impersonated' }));
    await assertSucceeds(updateDoc(doc(alice, 'networkMembers/alice'), {
      discoverable: false, updatedAt: Timestamp.now()
    }));
    await assertFails(getDoc(doc(bob, 'networkMembers/alice')));
    await assertSucceeds(getDoc(doc(alice, 'networkMembers/alice')));

    // Group conversations are durable but visible and writable only to their fixed members.
    await assertSucceeds(getDoc(doc(alice, 'chatGroups/group-alice-bob')));
    await assertSucceeds(getDoc(doc(bob, 'chatGroups/group-alice-bob')));
    await assertFails(getDoc(doc(privateMember, 'chatGroups/group-alice-bob')));
    await assertSucceeds(getDoc(doc(bob, 'chatGroups/group-alice-bob/messages/message-one')));
    await assertFails(getDoc(doc(privateMember, 'chatGroups/group-alice-bob/messages/message-one')));
    await assertSucceeds(updateDoc(doc(bob, 'chatGroups/group-alice-bob'), {
      lastMessage: 'Hello', lastSenderId: 'bob', updatedAt: Timestamp.now()
    }));
    await assertFails(updateDoc(doc(bob, 'chatGroups/group-alice-bob'), {
      memberIds: ['alice', 'bob', 'private-member'], updatedAt: Timestamp.now()
    }));
    await assertSucceeds(setDoc(doc(bob, 'chatGroups/group-alice-bob/messages/message-two'), {
      senderId: 'bob', senderName: 'Bob Network', text: 'Hello everyone', createdAt: Timestamp.now()
    }));
    await assertFails(setDoc(doc(privateMember, 'chatGroups/group-alice-bob/messages/outsider-message'), {
      senderId: 'private-member', senderName: 'Private', text: 'Intrusion', createdAt: Timestamp.now()
    }));
    await assertFails(setDoc(doc(bob, 'chatGroups/forged-group'), {
      name: 'Forged', createdBy: 'alice', memberIds: ['alice', 'bob'],
      createdAt: Timestamp.now(), updatedAt: Timestamp.now()
    }));
    await assertSucceeds(setDoc(doc(alice, 'chatGroups/new-group'), {
      name: 'New Team', createdBy: 'alice', memberIds: ['alice', 'bob'],
      createdAt: Timestamp.now(), updatedAt: Timestamp.now()
    }));

    // WebRTC SDP and ICE signaling are restricted to the caller and callee.
    await assertSucceeds(getDoc(doc(alice, 'calls/call-alice-bob')));
    await assertSucceeds(getDoc(doc(bob, 'calls/call-alice-bob')));
    await assertFails(getDoc(doc(privateMember, 'calls/call-alice-bob')));
    await assertFails(getDoc(doc(privateMember, 'calls/call-alice-bob/candidates/candidate-one')));
    await assertSucceeds(getDoc(doc(bob, 'calls/call-alice-bob/candidates/candidate-one')));
    await assertFails(updateDoc(doc(alice, 'calls/call-alice-bob'), {
      status: 'accepted', answer: { type: 'answer', sdp: 'forged-answer' }, updatedAt: Timestamp.now()
    }));
    await assertSucceeds(updateDoc(doc(bob, 'calls/call-alice-bob'), {
      status: 'accepted', answer: { type: 'answer', sdp: 'valid-test-answer' }, updatedAt: Timestamp.now()
    }));
    await assertSucceeds(setDoc(doc(bob, 'calls/call-alice-bob/candidates/candidate-two'), {
      fromUid: 'bob',
      candidate: { candidate: 'candidate:2 1 UDP 2122260223 192.0.2.2 54321 typ host', sdpMid: '0', sdpMLineIndex: 0 },
      createdAt: Timestamp.now()
    }));
    await assertFails(setDoc(doc(privateMember, 'calls/call-alice-bob/candidates/forged'), {
      fromUid: 'alice',
      candidate: { candidate: 'fake', sdpMid: '0', sdpMLineIndex: 0 },
      createdAt: Timestamp.now()
    }));
    await assertSucceeds(updateDoc(doc(alice, 'calls/call-alice-bob'), {
      status: 'ended', updatedAt: Timestamp.now()
    }));
    await assertSucceeds(deleteDoc(doc(alice, 'calls/call-alice-bob/candidates/candidate-one')));
    await assertSucceeds(deleteDoc(doc(alice, 'calls/call-alice-bob')));
    await assertFails(setDoc(doc(bob, 'calls/fake-caller'), {
      callerId: 'alice', calleeId: 'private-member', callerName: 'Bob',
      kind: 'video', status: 'ringing', offer: { type: 'offer', sdp: 'forged' },
      createdAt: Timestamp.now(), updatedAt: Timestamp.now()
    }));

    await assertSucceeds(getDoc(doc(anonymous, 'services/public-approved')));
    console.log('Firestore Emulator tests passed: private user isolation, points wallet protections, active/expired network stories and owner-only deletion, opt-in network map privacy, participant-only group chats, and caller/callee-only WebRTC signaling.');
  } finally {
    await env.cleanup();
  }
})().catch(error => {
  console.error('Firestore rules emulator tests failed:', error);
  process.exitCode = 1;
});
