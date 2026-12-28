import {
  db, collection, doc, getDocs, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, limit, serverTimestamp
} from './firebase.js';

const STUN_CONFIGURATION = {
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478'] },
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }
  ],
  iceCandidatePoolSize: 8
};
const CALL_TIMEOUT_MS = 60000;
const MAX_CALL_CANDIDATES = 120;

export function createMessageCallController({ onState = () => {}, onLocalStream = () => {}, onRemoteStream = () => {} } = {}) {
  let user = null;
  let incomingUnsubscribe = null;
  let callUnsubscribe = null;
  let candidatesUnsubscribe = null;
  let peer = null;
  let localStream = null;
  let callRef = null;
  let callId = '';
  let peerUid = '';
  let peerName = '';
  let role = '';
  let kind = '';
  let callDocumentReady = false;
  let remoteDescriptionReady = false;
  let pendingLocalCandidates = [];
  let pendingRemoteCandidates = [];
  let seenRemoteCandidates = new Set();
  let callTimeout = null;
  let deletingCall = false;
  let activeState = 'idle';
  let pendingIncomingCall = null;

  function publish(nextState, details = {}) {
    activeState = nextState;
    try {
      onState({ status: nextState, callId, peerUid, peerName, kind, ...details });
    } catch (error) {
      console.warn('CALL STATE HANDLER ERROR:', error);
    }
  }

  function stopStreams() {
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      localStream = null;
    }
    try { onLocalStream(null); } catch {}
    try { onRemoteStream(null); } catch {}
  }

  async function deleteCallRecords(targetCallId, targetCallRef) {
    if (!targetCallId || !targetCallRef || deletingCall) return;
    deletingCall = true;
    try {
      const candidates = await getDocs(collection(db, 'calls', targetCallId, 'candidates'));
      await Promise.all(candidates.docs.map(item => deleteDoc(item.ref).catch(() => undefined)));
      await deleteDoc(targetCallRef).catch(() => undefined);
    } catch (error) {
      console.info('CALL CLEANUP DEFERRED:', error?.code || 'unavailable');
    } finally {
      deletingCall = false;
    }
  }

  function detachListeners() {
    if (callUnsubscribe) callUnsubscribe();
    if (candidatesUnsubscribe) candidatesUnsubscribe();
    callUnsubscribe = null;
    candidatesUnsubscribe = null;
  }

  function resetActiveCall() {
    if (callTimeout) window.clearTimeout(callTimeout);
    callTimeout = null;
    detachListeners();
    if (peer) {
      peer.onicecandidate = null;
      peer.ontrack = null;
      peer.onconnectionstatechange = null;
      try { peer.close(); } catch {}
      peer = null;
    }
    stopStreams();
    callRef = null;
    callId = '';
    peerUid = '';
    peerName = '';
    role = '';
    kind = '';
    callDocumentReady = false;
    remoteDescriptionReady = false;
    pendingIncomingCall = null;
    pendingLocalCandidates = [];
    pendingRemoteCandidates = [];
    seenRemoteCandidates = new Set();
  }

  async function finishCall(status = 'ended', { updateRemote = true } = {}) {
    const oldCallId = callId;
    const oldCallRef = callRef;
    if (updateRemote && oldCallRef) {
      await updateDoc(oldCallRef, { status, updatedAt: serverTimestamp() }).catch(error => {
        console.info('CALL END STATUS UPDATE:', error?.code || 'unavailable');
      });
    }
    publish(status === 'rejected' ? 'rejected' : 'ended');
    window.setTimeout(() => {
      resetActiveCall();
      publish('idle');
      deleteCallRecords(oldCallId, oldCallRef);
    }, 900);
  }

  async function sendCandidate(candidate) {
    if (!candidate || !callDocumentReady || !callId) return;
    try {
      await addDoc(collection(db, 'calls', callId, 'candidates'), {
        fromUid: user.uid,
        candidate: candidate.toJSON(),
        createdAt: serverTimestamp()
      });
    } catch (error) {
      console.warn('CALL ICE CANDIDATE SEND ERROR:', error);
    }
  }

  async function flushLocalCandidates() {
    if (!callDocumentReady || !pendingLocalCandidates.length) return;
    const queued = pendingLocalCandidates.splice(0);
    for (const candidate of queued) await sendCandidate(candidate);
  }

  async function addRemoteCandidate(candidateData) {
    if (!peer || !candidateData || typeof candidateData !== 'object') return;
    if (!remoteDescriptionReady || !peer.remoteDescription) {
      pendingRemoteCandidates.push(candidateData);
      return;
    }
    try {
      await peer.addIceCandidate(new RTCIceCandidate(candidateData));
    } catch (error) {
      console.info('CALL ICE CANDIDATE SKIPPED:', error?.name || error?.code || 'invalid');
    }
  }

  async function flushRemoteCandidates() {
    if (!peer?.remoteDescription) return;
    remoteDescriptionReady = true;
    const queued = pendingRemoteCandidates.splice(0);
    for (const candidate of queued) await addRemoteCandidate(candidate);
  }

  function watchRemoteCandidates() {
    if (!callId || candidatesUnsubscribe) return;
    candidatesUnsubscribe = onSnapshot(
      query(collection(db, 'calls', callId, 'candidates'), limit(MAX_CALL_CANDIDATES)),
      snapshot => {
        snapshot.docChanges().forEach(change => {
          if (change.type !== 'added' || seenRemoteCandidates.has(change.doc.id)) return;
          seenRemoteCandidates.add(change.doc.id);
          const data = change.doc.data() || {};
          if (data.fromUid === user?.uid || !data.candidate) return;
          addRemoteCandidate(data.candidate);
        });
      },
      error => console.warn('CALL ICE STREAM ERROR:', error?.code || 'unavailable')
    );
  }

  function createPeer() {
    if (peer) return peer;
    if (typeof RTCPeerConnection === 'undefined') throw new Error('المتصفح لا يدعم المكالمات المباشرة.');
    peer = new RTCPeerConnection(STUN_CONFIGURATION);
    localStream.getTracks().forEach(track => peer.addTrack(track, localStream));
    peer.onicecandidate = event => {
      if (!event.candidate) return;
      const candidate = event.candidate;
      if (callDocumentReady) sendCandidate(candidate);
      else pendingLocalCandidates.push(candidate);
    };
    peer.ontrack = event => {
      const stream = event.streams?.[0] || new MediaStream([event.track]);
      try { onRemoteStream(stream); } catch (error) { console.warn('REMOTE MEDIA HANDLER ERROR:', error); }
    };
    peer.onconnectionstatechange = () => {
      if (!peer) return;
      if (peer.connectionState === 'connected') publish('connected');
      else if (peer.connectionState === 'connecting' || peer.iceConnectionState === 'checking') publish('connecting');
      else if (peer.connectionState === 'disconnected') publish('reconnecting');
      else if (peer.connectionState === 'failed' || peer.iceConnectionState === 'failed') publish('failed', { message: 'تعذر إنشاء اتصال مباشر. شبكات الهاتف أو بعض أجهزة الراوتر تحتاج خادم TURN حتى تعمل المكالمة.' });
    };
    try { onLocalStream(localStream); } catch (error) { console.warn('LOCAL MEDIA HANDLER ERROR:', error); }
    return peer;
  }

  function listenToCallDocument() {
    if (!callRef || callUnsubscribe) return;
    callUnsubscribe = onSnapshot(callRef, async snapshot => {
      if (!snapshot.exists()) {
        if (activeState !== 'idle') {
          resetActiveCall();
          publish('idle');
        }
        return;
      }
      const data = snapshot.data() || {};
      if (data.status === 'rejected' || data.status === 'ended') {
        const oldId = callId;
        const oldRef = callRef;
        publish(data.status);
        window.setTimeout(() => {
          resetActiveCall();
          publish('idle');
          deleteCallRecords(oldId, oldRef);
        }, 900);
        return;
      }
      if (role === 'caller' && data.status === 'accepted' && data.answer && peer && !peer.remoteDescription) {
        try {
          await peer.setRemoteDescription(new RTCSessionDescription(data.answer));
          await flushRemoteCandidates();
          publish('connecting');
          if (callTimeout) window.clearTimeout(callTimeout);
          callTimeout = null;
        } catch (error) {
          console.error('CALL ANSWER APPLY ERROR:', error);
          publish('failed', { message: 'تعذر استقبال رد المكالمة.' });
        }
      }
    }, error => {
      console.warn('CALL DOCUMENT STREAM ERROR:', error?.code || 'unavailable');
      publish('failed', { message: 'انقطع اتصال المكالمة بقاعدة البيانات.' });
    });
  }

  function watchIncomingCalls() {
    if (!user || incomingUnsubscribe) return;
    const incomingQuery = query(collection(db, 'calls'), where('calleeId', '==', user.uid), limit(20));
    incomingUnsubscribe = onSnapshot(incomingQuery, snapshot => {
      if (callId || activeState !== 'idle') return;
      const now = Date.now();
      const pending = snapshot.docs
        .map(item => ({ id: item.id, ref: item.ref, ...item.data() }))
        .filter(item => item.status === 'ringing' && item.callerId !== user.uid)
        .filter(item => {
          const created = item.createdAt?.toMillis?.() || 0;
          return created > 0 && now - created <= CALL_TIMEOUT_MS + 10000;
        })
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))[0];
      if (pending) {
        pendingIncomingCall = {
          id: pending.id,
          ref: pending.ref,
          callerId: pending.callerId,
          callerName: String(pending.callerName || 'عضو في العوامي').slice(0, 60),
          kind: pending.kind === 'video' ? 'video' : 'audio',
          offer: pending.offer
        };
        callId = pending.id;
        callRef = pending.ref;
        peerUid = pending.callerId;
        peerName = pendingIncomingCall.callerName;
        kind = pendingIncomingCall.kind;
        role = 'callee';
        publish('incoming', {
          incomingOffer: pending.offer,
          incomingRef: pending.ref
        });
        listenToCallDocument();
      }
    }, error => console.warn('INCOMING CALL STREAM ERROR:', error?.code || 'unavailable'));
  }

  async function requestMedia(callKind) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('المتصفح لا يسمح بالوصول إلى الميكروفون أو الكاميرا.');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: callKind === 'video'
        ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }
        : false
    });
    localStream = stream;
    try { onLocalStream(stream); } catch {}
  }

  async function startCall(targetUid, callKind, displayName = 'عضو في العوامي') {
    if (!user) throw new Error('سجّل الدخول أولًا.');
    if (!targetUid || targetUid === user.uid) throw new Error('لا يمكن الاتصال بنفس الحساب.');
    if (callId || activeState !== 'idle') throw new Error('أنهِ المكالمة الحالية أولًا.');
    if (!['audio', 'video'].includes(callKind)) throw new Error('نوع المكالمة غير صالح.');

    kind = callKind;
    role = 'caller';
    peerUid = String(targetUid);
    peerName = String(displayName).slice(0, 60);
    publish('requesting-media');

    try {
      await requestMedia(callKind);
      const ref = doc(collection(db, 'calls'));
      callRef = ref;
      callId = ref.id;
      callDocumentReady = false;
      const connection = createPeer();
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      await setDoc(ref, {
        callerId: user.uid,
        calleeId: peerUid,
        callerName: String(user.displayName || 'عضو في العوامي').slice(0, 60),
        kind,
        status: 'ringing',
        offer: { type: connection.localDescription.type, sdp: connection.localDescription.sdp },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      callDocumentReady = true;
      watchRemoteCandidates();
      await flushLocalCandidates();
      listenToCallDocument();
      publish('calling');
      callTimeout = window.setTimeout(() => {
        if (callId && activeState === 'calling') finishCall('ended');
      }, CALL_TIMEOUT_MS);
      return callId;
    } catch (error) {
      console.error('START CALL ERROR:', error);
      const oldId = callId;
      const oldRef = callRef;
      resetActiveCall();
      publish('failed', { message: error?.message || 'تعذر بدء المكالمة.' });
      if (oldRef) await updateDoc(oldRef, { status: 'ended', updatedAt: serverTimestamp() }).catch(() => undefined);
      if (oldId) deleteCallRecords(oldId, oldRef);
      throw error;
    }
  }

  async function acceptIncoming() {
    const incoming = pendingIncomingCall;
    if (!user || activeState !== 'incoming' || !incoming?.offer || !incoming?.ref) {
      throw new Error('لا توجد مكالمة واردة.');
    }

    role = 'callee';
    callRef = incoming.ref;
    callId = incoming.id;
    peerUid = incoming.callerId;
    peerName = incoming.callerName;
    kind = incoming.kind;
    pendingIncomingCall = null;
    publish('requesting-media');

    try {
      await requestMedia(kind);
      const connection = createPeer();
      await connection.setRemoteDescription(new RTCSessionDescription(incoming.offer));
      await flushRemoteCandidates();
      watchRemoteCandidates();
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      await updateDoc(callRef, {
        status: 'accepted',
        answer: { type: connection.localDescription.type, sdp: connection.localDescription.sdp },
        updatedAt: serverTimestamp()
      });
      callDocumentReady = true;
      await flushLocalCandidates();
      listenToCallDocument();
      publish('connecting');
      if (callTimeout) window.clearTimeout(callTimeout);
      callTimeout = null;
      return callId;
    } catch (error) {
      console.error('ACCEPT CALL ERROR:', error);
      await finishCall('rejected');
      throw error;
    }
  }

  async function rejectIncoming() {
    if (activeState !== 'incoming' || !callRef) return;
    const oldId = callId;
    const oldRef = callRef;
    pendingIncomingCall = null;
    await updateDoc(callRef, { status: 'rejected', updatedAt: serverTimestamp() }).catch(() => undefined);
    publish('rejected');
    window.setTimeout(() => {
      resetActiveCall();
      publish('idle');
      deleteCallRecords(oldId, oldRef);
    }, 900);
  }

  async function endCall() {
    if (!callRef) {
      if (activeState === 'failed' || activeState === 'incoming') {
        resetActiveCall();
        publish('idle');
      }
      return;
    }
    await finishCall('ended');
  }

  function start(currentUser) {
    user = currentUser || null;
    watchIncomingCalls();
  }

  function destroy() {
    if (incomingUnsubscribe) incomingUnsubscribe();
    incomingUnsubscribe = null;
    if (callRef) finishCall('ended');
    else resetActiveCall();
    user = null;
  }

  return {
    start,
    call: startCall,
    accept: acceptIncoming,
    reject: rejectIncoming,
    end: endCall,
    destroy,
    getState: () => activeState
  };
}
