import {
  auth, db, collection, doc, getDoc, addDoc, setDoc, updateDoc, query,
  where, onSnapshot, serverTimestamp
} from './firebase.js';

const panel = document.getElementById('networkCallPanel');
const statusLabel = document.getElementById('networkCallStatus');
const peerLabel = document.getElementById('networkCallPeer');
const remoteVideo = document.getElementById('networkRemoteVideo');
const localVideo = document.getElementById('networkLocalVideo');
const remoteAudio = document.getElementById('networkRemoteAudio');
const incomingActions = document.getElementById('networkIncomingCallActions');
const activeActions = document.getElementById('networkActiveCallActions');
const acceptButton = document.getElementById('acceptNetworkCall');
const rejectButton = document.getElementById('rejectNetworkCall');
const endButton = document.getElementById('endNetworkCall');

export function createNetworkCallController() {
  let user = null;
  let incomingUnsubscribe = null;
  let callUnsubscribe = null;
  let candidateUnsubscribe = null;
  let activeCallRef = null;
  let incomingCall = null;
  let peerConnection = null;
  let localStream = null;
  let remoteStream = null;
  let localCandidatesPending = [];
  let remoteCandidatesPending = [];
  const seenCandidateIds = new Set();
  let callDocReady = false;
  let settingRemoteDescription = false;

  function showPanel(message, peerName = '') {
    if (panel) panel.hidden = false;
    if (statusLabel) statusLabel.textContent = message;
    if (peerLabel) peerLabel.textContent = peerName;
  }

  function setIncomingMode(enabled) {
    if (incomingActions) incomingActions.hidden = !enabled;
    if (activeActions) activeActions.hidden = enabled;
  }

  function stopMedia() {
    if (peerConnection) {
      peerConnection.onicecandidate = null;
      peerConnection.ontrack = null;
      peerConnection.onconnectionstatechange = null;
      try { peerConnection.close(); } catch {}
    }
    peerConnection = null;
    if (localStream) localStream.getTracks().forEach(track => track.stop());
    localStream = null;
    remoteStream = null;
    if (localVideo) localVideo.srcObject = null;
    if (remoteVideo) remoteVideo.srcObject = null;
    if (remoteAudio) remoteAudio.srcObject = null;
    if (callUnsubscribe) callUnsubscribe();
    if (candidateUnsubscribe) candidateUnsubscribe();
    callUnsubscribe = null;
    candidateUnsubscribe = null;
    activeCallRef = null;
    incomingCall = null;
    localCandidatesPending = [];
    remoteCandidatesPending = [];
    seenCandidateIds.clear();
    callDocReady = false;
    settingRemoteDescription = false;
  }

  async function flushRemoteCandidates() {
    if (!peerConnection?.remoteDescription || settingRemoteDescription) return;
    const pending = remoteCandidatesPending.splice(0);
    for (const candidate of pending) {
      try { await peerConnection.addIceCandidate(candidate); }
      catch (error) { console.warn('WEBRTC REMOTE CANDIDATE SKIPPED:', error?.message || error); }
    }
  }

  async function writeCandidate(candidate) {
    if (!activeCallRef || !user) {
      localCandidatesPending.push(candidate);
      return;
    }
    await addDoc(collection(activeCallRef, 'candidates'), {
      fromUid: user.uid,
      candidate: JSON.stringify(candidate.toJSON()),
      createdAt: serverTimestamp()
    });
  }

  async function flushLocalCandidates() {
    if (!callDocReady || !localCandidatesPending.length) return;
    const pending = localCandidatesPending.splice(0);
    for (const candidate of pending) await writeCandidate(candidate);
  }

  function createPeerConnection(mode) {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      throw new Error('المتصفح لا يدعم مكالمات الصوت أو الفيديو.');
    }
    peerConnection = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });
    remoteStream = new MediaStream();
    if (remoteVideo) remoteVideo.srcObject = remoteStream;
    if (remoteAudio) remoteAudio.srcObject = remoteStream;
    if (remoteVideo) remoteVideo.hidden = mode !== 'video';
    if (localVideo) localVideo.hidden = mode !== 'video';

    peerConnection.ontrack = event => {
      (event.streams?.[0]?.getTracks?.() || [event.track]).forEach(track => {
        if (track && !remoteStream.getTracks().some(existing => existing.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
      if (remoteVideo) remoteVideo.srcObject = remoteStream;
      if (remoteAudio) remoteAudio.srcObject = remoteStream;
      if (remoteVideo) remoteVideo.play?.().catch(() => {});
      if (remoteAudio) remoteAudio.play?.().catch(() => {});
    };
    peerConnection.onicecandidate = event => {
      if (!event.candidate) return;
      writeCandidate(event.candidate).catch(error => {
        console.warn('WEBRTC CANDIDATE SEND FAILED:', error?.message || error);
      });
    };
    peerConnection.onconnectionstatechange = () => {
      const state = peerConnection?.connectionState;
      if (state === 'connected') showPanel('المكالمة متصلة', peerLabel?.textContent || '');
      if (state === 'failed') {
        showPanel('تعذر إنشاء الاتصال المباشر. قد تحتاج الشبكة إلى خادم TURN.', peerLabel?.textContent || '');
      }
      if (state === 'disconnected') {
        showPanel('انقطع الاتصال مؤقتًا. نحاول إعادة الاتصال...', peerLabel?.textContent || '');
      }
    };
  }

  async function acquireMedia(mode) {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: mode === 'video'
    });
    localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));
    if (localVideo && mode === 'video') {
      localVideo.srcObject = localStream;
      localVideo.hidden = false;
      localVideo.play?.().catch(() => {});
    }
  }

  function listenForCandidates(callRef) {
    if (candidateUnsubscribe) candidateUnsubscribe();
    candidateUnsubscribe = onSnapshot(collection(callRef, 'candidates'), snapshot => {
      snapshot.docChanges().forEach(change => {
        if (change.type !== 'added' || seenCandidateIds.has(change.doc.id)) return;
        seenCandidateIds.add(change.doc.id);
        const data = change.doc.data() || {};
        if (!user || data.fromUid === user.uid || typeof data.candidate !== 'string') return;
        try {
          const candidate = new RTCIceCandidate(JSON.parse(data.candidate));
          if (peerConnection?.remoteDescription) {
            peerConnection.addIceCandidate(candidate).catch(error => {
              console.warn('WEBRTC REMOTE CANDIDATE ERROR:', error?.message || error);
            });
          } else {
            remoteCandidatesPending.push(candidate);
          }
        } catch (error) {
          console.warn('WEBRTC CANDIDATE PARSE ERROR:', error?.message || error);
        }
      });
    }, error => {
      console.error('WEBRTC CANDIDATE STREAM ERROR:', error);
      showPanel('تعذر استقبال بيانات الاتصال. تحقق من قواعد الشبكة.', peerLabel?.textContent || '');
    });
  }

  function listenForCallStatus(callRef) {
    if (callUnsubscribe) callUnsubscribe();
    callUnsubscribe = onSnapshot(callRef, async snapshot => {
      if (!snapshot.exists()) {
        stopMedia();
        if (panel) panel.hidden = true;
        return;
      }
      const data = snapshot.data() || {};
      if (data.status === 'ended' || data.status === 'rejected') {
        const message = data.status === 'rejected' ? 'تم رفض المكالمة.' : 'انتهت المكالمة.';
        stopMedia();
        showPanel(message);
        window.setTimeout(() => { if (panel) panel.hidden = true; }, 2200);
        return;
      }
      if (data.answer && peerConnection && !peerConnection.remoteDescription) {
        try {
          settingRemoteDescription = true;
          await peerConnection.setRemoteDescription(JSON.parse(data.answer));
          settingRemoteDescription = false;
          await flushRemoteCandidates();
        } catch (error) {
          settingRemoteDescription = false;
          console.error('WEBRTC ANSWER ERROR:', error);
          showPanel('تعذر استلام إجابة المكالمة.');
        }
      }
    }, error => {
      console.error('WEBRTC CALL STATUS ERROR:', error);
      showPanel('تعذر تحديث حالة المكالمة.');
    });
  }

  async function start(peerId, mode, peerName = 'عضو في العوامي') {
    if (!user || !peerId || peerId === user.uid) throw new Error('اختار عضوًا آخر لبدء المكالمة.');
    if (activeCallRef || incomingCall) throw new Error('أنهِ المكالمة الحالية أولًا.');
    try {
      showPanel('نجهز مكالمة ' + (mode === 'video' ? 'فيديو' : 'صوت') + '...', peerName);
      setIncomingMode(false);
      createPeerConnection(mode);
      await acquireMedia(mode);
      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);

      activeCallRef = doc(collection(db, 'networkCalls'));
      await setDoc(activeCallRef, {
        callerId: user.uid,
        calleeId: peerId,
        conversationId: document.getElementById('messageForm')?.dataset.conversationId || '',
        mode,
        status: 'ringing',
        offer: JSON.stringify(peerConnection.localDescription.toJSON()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      callDocReady = true;
      listenForCallStatus(activeCallRef);
      listenForCandidates(activeCallRef);
      await flushLocalCandidates();
      showPanel('جارٍ الاتصال...', peerName);
    } catch (error) {
      stopMedia();
      showPanel(error.message || 'تعذر بدء المكالمة.');
      throw error;
    }
  }

  async function accept() {
    if (!user || !incomingCall || activeCallRef) return;
    const selected = incomingCall;
    const data = selected.data;
    activeCallRef = selected.ref;
    incomingCall = null;
    try {
      showPanel('جارٍ الانضمام إلى المكالمة...', data.callerName || 'عضو في العوامي');
      setIncomingMode(false);
      createPeerConnection(data.mode);
      await acquireMedia(data.mode);
      settingRemoteDescription = true;
      await peerConnection.setRemoteDescription(JSON.parse(data.offer));
      settingRemoteDescription = false;
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      await updateDoc(activeCallRef, {
        answer: JSON.stringify(peerConnection.localDescription.toJSON()),
        status: 'accepted',
        updatedAt: serverTimestamp()
      });
      callDocReady = true;
      listenForCallStatus(activeCallRef);
      listenForCandidates(activeCallRef);
      await flushLocalCandidates();
      await flushRemoteCandidates();
      showPanel('المكالمة متصلة', data.callerName || 'عضو في العوامي');
    } catch (error) {
      console.error('WEBRTC ACCEPT ERROR:', error);
      try { await updateDoc(activeCallRef, { status: 'rejected', updatedAt: serverTimestamp() }); } catch {}
      stopMedia();
      showPanel(error.message || 'تعذر قبول المكالمة.');
    }
  }

  async function reject() {
    if (!incomingCall) return;
    const ref = incomingCall.ref;
    incomingCall = null;
    try { await updateDoc(ref, { status: 'rejected', updatedAt: serverTimestamp() }); } catch {}
    if (panel) panel.hidden = true;
  }

  async function end() {
    const ref = activeCallRef;
    if (ref) {
      try { await updateDoc(ref, { status: 'ended', updatedAt: serverTimestamp() }); } catch (error) {
        console.warn('WEBRTC CALL END UPDATE FAILED:', error?.message || error);
      }
    }
    stopMedia();
    if (panel) panel.hidden = true;
  }

  function listenForIncomingCalls() {
    if (incomingUnsubscribe) incomingUnsubscribe();
    const incomingQuery = query(collection(db, 'networkCalls'), where('calleeId', '==', user.uid));
    incomingUnsubscribe = onSnapshot(incomingQuery, snapshot => {
      if (activeCallRef || incomingCall) return;
      const now = Date.now();
      const match = snapshot.docs
        .map(item => ({ ref: item.ref, data: item.data() || {} }))
        .filter(item => item.data.status === 'ringing' && typeof item.data.offer === 'string')
        .filter(item => {
          const created = item.data.createdAt?.toMillis?.() || 0;
          return !created || now - created < 90_000;
        })
        .sort((a, b) => (b.data.createdAt?.toMillis?.() || 0) - (a.data.createdAt?.toMillis?.() || 0))[0];
      if (!match) return;
      incomingCall = match;
      showPanel('مكالمة واردة: ' + (match.data.mode === 'video' ? 'فيديو' : 'صوت'), 'عضو من شبكة العوامي');
      setIncomingMode(true);
    }, error => console.error('WEBRTC INCOMING CALL STREAM ERROR:', error));
  }

  function initialize(nextUser) {
    user = nextUser || null;
    stopMedia();
    if (incomingUnsubscribe) incomingUnsubscribe();
    incomingUnsubscribe = null;
    if (!user) return;
    listenForIncomingCalls();
  }

  acceptButton?.addEventListener('click', () => accept());
  rejectButton?.addEventListener('click', () => reject());
  endButton?.addEventListener('click', () => end());

  return { initialize, start, end };
}
