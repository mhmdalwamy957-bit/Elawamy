import {
  auth, db, onAuthStateChanged, collection, query, where, orderBy, limit,
  addDoc, doc, getDoc, getDocs, setDoc, updateDoc, onSnapshot, serverTimestamp
} from './firebase.js';
import { normalizeNetworkSearch } from './network-core.js';
import { createMessageCallController } from './messages-calls.js';

const listEl = document.getElementById('conversationList');
const headerEl = document.getElementById('conversationHeader');
const messagesEl = document.getElementById('messageList');
const form = document.getElementById('messageForm');
const input = document.getElementById('messageText');
const statusEl = document.getElementById('messageStatus');
const offerForm = document.getElementById('offerForm');
const offerStatus = document.getElementById('offerStatus');
const searchInput = document.getElementById('conversationSearch');
const filterButtons = [...document.querySelectorAll('[data-conversation-filter]')];
const placeholder = document.getElementById('conversationPlaceholder');
const chatPane = document.querySelector('.messages-chat-pane');
const groupListEl = document.getElementById('groupList');
const groupCreateToggle = document.getElementById('toggleCreateGroup');
const groupCreateForm = document.getElementById('createGroupForm');
const groupNameInput = document.getElementById('groupName');
const groupMemberChoices = document.getElementById('groupMemberChoices');
const groupCreateStatus = document.getElementById('groupCreateStatus');
const callPanel = document.getElementById('callPanel');
const callPanelTitle = document.getElementById('callPanelTitle');
const callPanelStatus = document.getElementById('callPanelStatus');
const callVideoGrid = document.getElementById('callVideoGrid');
const remoteCallVideo = document.getElementById('remoteCallVideo');
const localCallVideo = document.getElementById('localCallVideo');
const remoteCallAudio = document.getElementById('remoteCallAudio');
const acceptCallButton = document.getElementById('acceptIncomingCall');
const rejectCallButton = document.getElementById('rejectIncomingCall');
const endCallButton = document.getElementById('endActiveCall');
const enableCallAudioButton = document.getElementById('enableCallAudio');
const params = new URLSearchParams(location.search);

let currentConversationId = params.get('conversation') || '';
const initialSellerId = params.get('seller') || '';
const initialServiceId = params.get('service') || '';
const initialRequestId = params.get('request') || '';
const initialGroupId = params.get('group') || '';
let currentConversation = null;
let activeChatType = 'direct';
let currentGroupId = '';
let groupUnsubscribe = null;
let groupDocuments = [];
let messageUnsubscribe = null;
let activeProfileUnsubscribe = null;
let conversationUnsubscribers = [];
let buyerConversations = [];
let sellerConversations = [];
let activeFilter = 'all';
let renderVersion = 0;
let isSending = false;
const profileCache = new Map();
let callAudioNeedsGesture = false;

const callController = createMessageCallController({
  onState: updateCallPanel,
  onLocalStream(stream) {
    if (localCallVideo) {
      localCallVideo.srcObject = stream;
      localCallVideo.hidden = !stream || callController.getState() === 'idle';
    }
  },
  onRemoteStream(stream) {
    if (!stream) {
      callAudioNeedsGesture = false;
      if (enableCallAudioButton) enableCallAudioButton.hidden = true;
    }
    if (remoteCallVideo) {
      remoteCallVideo.srcObject = stream;
      // Keep remote video muted so mobile autoplay policies do not block the picture.
      // Audio is played separately through the audio element below.
      remoteCallVideo.muted = true;
      remoteCallVideo.playsInline = true;
      remoteCallVideo.hidden = !stream;
      if (stream) remoteCallVideo.play?.().catch(() => undefined);
    }
    if (remoteCallAudio) {
      remoteCallAudio.srcObject = stream;
      remoteCallAudio.muted = false;
      if (stream) {
        const playback = remoteCallAudio.play?.();
        if (playback && typeof playback.then === 'function') {
          playback.then(() => {
            callAudioNeedsGesture = false;
            if (enableCallAudioButton) enableCallAudioButton.hidden = true;
          }).catch(() => {
            callAudioNeedsGesture = true;
            if (enableCallAudioButton) enableCallAudioButton.hidden = false;
            if (callPanelStatus) callPanelStatus.textContent = 'تم الاتصال. اضغط على زر تفعيل الصوت للسماح للهاتف بتشغيل صوت المكالمة.';
          });
        }
      } else {
        remoteCallAudio.pause?.();
      }
    }
  }
});

function updateCallPanel(state) {
  if (!callPanel) return;
  const labels = {
    incoming: 'مكالمة واردة من ' + (state.peerName || 'عضو في العوامي'),
    'requesting-media': 'اطلب إذن الميكروفون أو الكاميرا من الجهاز...',
    calling: 'جاري الاتصال بـ ' + (state.peerName || 'العضو') + '...',
    connecting: 'تم الرد. جاري توصيل الصوت والصورة...',
    connected: callAudioNeedsGesture
      ? 'تم الاتصال. اضغط على زر تفعيل الصوت لسماع الطرف الآخر.'
      : state.kind === 'video' ? 'المكالمة المرئية متصلة' : 'المكالمة الصوتية متصلة',
    reconnecting: 'الاتصال غير مستقر. جاري المحاولة...',
    rejected: 'تم رفض المكالمة.',
    ended: 'انتهت المكالمة.',
    failed: state.message || 'تعذر إكمال المكالمة.',
    idle: ''
  };
  if (state.status === 'idle') {
    callPanel.hidden = true;
    if (remoteCallVideo) remoteCallVideo.srcObject = null;
    if (localCallVideo) localCallVideo.srcObject = null;
    if (remoteCallAudio) remoteCallAudio.srcObject = null;
    if (callVideoGrid) callVideoGrid.hidden = true;
    return;
  }
  callPanel.hidden = false;
  if (callPanelTitle) callPanelTitle.textContent = state.kind === 'video' ? 'مكالمة فيديو' : 'مكالمة صوتية';
  if (callPanelStatus) callPanelStatus.textContent = labels[state.status] || 'جاري تجهيز المكالمة...';
  const incoming = state.status === 'incoming';
  if (acceptCallButton) acceptCallButton.hidden = !incoming;
  if (rejectCallButton) rejectCallButton.hidden = !incoming;
  if (endCallButton) {
    endCallButton.hidden = incoming || state.status === 'ended' || state.status === 'rejected';
    endCallButton.textContent = state.status === 'failed' ? 'إغلاق' : 'إنهاء المكالمة';
  }
  if (enableCallAudioButton) enableCallAudioButton.hidden = !callAudioNeedsGesture || state.status === 'idle';
  if (callVideoGrid) callVideoGrid.hidden = state.kind !== 'video';
  if (localCallVideo) localCallVideo.hidden = state.kind !== 'video';
  if (remoteCallVideo) remoteCallVideo.hidden = state.kind !== 'video';
}
const esc = (value = '') => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

function timestampMs(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatTime(value) {
  const date = value?.toDate ? value.toDate() : value instanceof Date ? value : new Date(value || 0);
  if (!Number.isFinite(date.getTime()) || !date.getTime()) return '';
  return date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function formatConversationTime(value) {
  const time = timestampMs(value);
  if (!time) return '';
  const date = new Date(time);
  const today = new Date();
  const sameDay = date.getFullYear() === today.getFullYear()
    && date.getMonth() === today.getMonth()
    && date.getDate() === today.getDate();
  if (sameDay) return formatTime(date);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isYesterday = date.getFullYear() === yesterday.getFullYear()
    && date.getMonth() === yesterday.getMonth()
    && date.getDate() === yesterday.getDate();
  return isYesterday ? 'أمس' : date.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
}

function convoId(buyerId, sellerId, context = '') {
  const buyer = String(buyerId || '');
  const seller = String(sellerId || '');
  const scope = String(context || 'general');
  return [buyer, seller, scope].sort((a, b) => a.localeCompare(b)).join('__');
}

function otherMemberId(conversation, user) {
  return conversation.buyerId === user.uid ? conversation.sellerId : conversation.buyerId;
}

async function getMemberProfile(uid) {
  const id = String(uid || '');
  if (!id) return null;
  if (profileCache.has(id)) return profileCache.get(id);
  const pending = getDoc(doc(db, 'networkMembers', id))
    .then(snapshot => snapshot.exists() ? (snapshot.data() || {}) : null)
    .catch(() => null);
  profileCache.set(id, pending);
  return pending;
}

function memberName(profile, fallback = 'عضو في العوامي') {
  return String(profile?.displayName || fallback).trim().slice(0, 60) || fallback;
}

function memberInitial(name) {
  return String(name || 'ع').trim().slice(0, 1) || 'ع';
}

function presenceFor(profile) {
  const seen = timestampMs(profile?.lastSeen);
  if (!seen) return { online: false, label: 'عضو في شبكة العوامي' };
  const age = Math.max(0, Date.now() - seen);
  const online = age <= 100000 && seen <= Date.now() + 30000;
  if (online) return { online: true, label: 'متصل الآن' };
  if (age < 3600000) return { online: false, label: 'آخر ظهور منذ ' + Math.max(1, Math.floor(age / 60000)) + ' دقيقة' };
  if (age < 86400000) return { online: false, label: 'آخر ظهور منذ ' + Math.floor(age / 3600000) + ' ساعة' };
  return { online: false, label: 'آخر ظهور ' + new Date(seen).toLocaleDateString('ar-EG') };
}

async function ensureConversation(user, sellerId, service = null, context = '') {
  if (!sellerId || sellerId === user.uid) throw new Error('INVALID_SELLER');
  const id = convoId(user.uid, sellerId, context || service?.id || 'general');
  const ref = doc(db, 'conversations', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      buyerId: user.uid,
      sellerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }
  await updateDoc(ref, {
    ...(service?.id ? { serviceId: String(service.id) } : {}),
    ...(service?.name ? { serviceName: String(service.name).slice(0, 160) } : {}),
    updatedAt: serverTimestamp()
  });
  return id;
}

async function openInitialConversation(user) {
  if (currentConversationId || initialGroupId) return;

  if (initialServiceId) {
    const serviceSnap = await getDoc(doc(db, 'services', initialServiceId));
    if (!serviceSnap.exists()) throw new Error('SERVICE_NOT_FOUND');
    const service = { id: serviceSnap.id, ...serviceSnap.data() };
    if (!service.ownerId || service.ownerId === user.uid) throw new Error('INVALID_SELLER');
    currentConversationId = await ensureConversation(user, service.ownerId, service, service.id);
    return;
  }

  if (initialRequestId) {
    const requestSnap = await getDoc(doc(db, 'serviceRequests', initialRequestId));
    if (!requestSnap.exists()) throw new Error('REQUEST_NOT_FOUND');
    const request = requestSnap.data() || {};
    if (request.status && request.status !== 'open' && request.buyerId !== user.uid) throw new Error('REQUEST_CLOSED');
    if (request.buyerId === user.uid) throw new Error('CANNOT_MESSAGE_SELF');
    const buyerId = String(request.buyerId || '');
    if (!buyerId) throw new Error('REQUEST_BUYER_MISSING');
    currentConversationId = convoId(buyerId, user.uid, 'request:' + initialRequestId);
    const ref = doc(db, 'conversations', currentConversationId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        buyerId,
        sellerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    await updateDoc(ref, {
      serviceId: '',
      serviceName: String(request.title || 'طلب خدمة').slice(0, 160),
      updatedAt: serverTimestamp()
    });
    return;
  }

  if (initialSellerId) {
    currentConversationId = await ensureConversation(user, initialSellerId, {
      id: '',
      name: 'محادثة عامة'
    }, 'general');
  }
}

function setChatVisibility(open) {
  chatPane?.classList.toggle('show-chat', Boolean(open));
  document.body.classList.toggle('conversation-open', Boolean(open));
}

function updateFilterButtons() {
  filterButtons.forEach(button => {
    const selected = button.dataset.conversationFilter === activeFilter;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
  });
}

function renderConversationEmpty(message, showDirectory = false) {
  listEl.innerHTML = `
    <div class="conversation-empty">
      <span aria-hidden="true">💬</span>
      <p>${esc(message)}</p>
      ${showDirectory ? '<a href="/network">ابحث عن عضو وابدأ محادثة</a>' : ''}
    </div>`;
}

async function renderConversations(user) {
  const version = ++renderVersion;
  const map = new Map();
  [...buyerConversations, ...sellerConversations].forEach(item => map.set(item.id, item));
  const allItems = [...map.values()].sort((a, b) => timestampMs(b.updatedAt) - timestampMs(a.updatedAt));

  if (!allItems.length) {
    renderConversationEmpty('لسه مفيش محادثات. افتح شبكة الأعضاء وابدأ أول محادثة.', true);
    return;
  }

  const hydrated = await Promise.all(allItems.map(async item => {
    const profile = await getMemberProfile(otherMemberId(item, user));
    const fallback = item.buyerId === user.uid ? 'البائع' : 'المشتري';
    return { ...item, profile, displayName: memberName(profile, fallback) };
  }));
  if (version !== renderVersion) return;

  const needle = normalizeNetworkSearch(searchInput?.value || '');
  const filtered = hydrated.filter(item => {
    const mineAsBuyer = item.buyerId === user.uid;
    const roleMatches = activeFilter === 'all'
      || (activeFilter === 'buyer' && mineAsBuyer)
      || (activeFilter === 'seller' && !mineAsBuyer);
    if (!roleMatches) return false;
    if (!needle) return true;
    const searchText = normalizeNetworkSearch([
      item.displayName, item.serviceName, item.lastMessage
    ].filter(Boolean).join(' '));
    return searchText.includes(needle);
  });

  if (!filtered.length) {
    renderConversationEmpty('مفيش محادثات مطابقة للبحث أو التصفية.');
    return;
  }

  listEl.innerHTML = filtered.map(item => {
    const presence = presenceFor(item.profile);
    const preview = String(item.lastMessage || item.serviceName || 'ابدأ المحادثة').slice(0, 86);
    const sentByMe = item.lastSenderId === user.uid;
    const meta = formatConversationTime(item.updatedAt);
    return `
      <button type="button" class="conversation-item ${item.id === currentConversationId ? 'active' : ''}" data-conversation-id="${esc(item.id)}">
        <span class="conversation-avatar">${esc(memberInitial(item.displayName))}<i class="${presence.online ? 'online' : ''}" aria-label="${presence.online ? 'متصل الآن' : 'غير متصل'}"></i></span>
        <span class="conversation-copy">
          <span class="conversation-row-top"><strong>${esc(item.displayName)}</strong><time>${esc(meta)}</time></span>
          <span class="conversation-row-bottom"><small>${sentByMe ? 'أنت: ' : ''}${esc(preview)}</small><em>${esc(item.serviceName || (item.buyerId === user.uid ? 'محادثة مع بائع' : 'محادثة مع مشتري'))}</em></span>
        </span>
      </button>`;
  }).join('');

  listEl.querySelectorAll('[data-conversation-id]').forEach(button => {
    button.addEventListener('click', () => openConversation(button.dataset.conversationId, user));
  });
}

function watchConversations(user) {
  conversationUnsubscribers.forEach(unsubscribe => unsubscribe());
  conversationUnsubscribers = [];
  buyerConversations = [];
  sellerConversations = [];

  const buyerQuery = query(
    collection(db, 'conversations'),
    where('buyerId', '==', user.uid),
    orderBy('updatedAt', 'desc')
  );
  const sellerQuery = query(
    collection(db, 'conversations'),
    where('sellerId', '==', user.uid),
    orderBy('updatedAt', 'desc')
  );

  conversationUnsubscribers.push(onSnapshot(buyerQuery, snapshot => {
    buyerConversations = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    renderConversations(user);
  }, error => {
    console.error('BUYER CONVERSATIONS STREAM ERROR:', error);
    listEl.innerHTML = '<div class="conversation-empty"><span>⚠️</span><p>تعذر تحديث قائمة المحادثات. تحقق من اتصال الإنترنت.</p></div>';
  }));

  conversationUnsubscribers.push(onSnapshot(sellerQuery, snapshot => {
    sellerConversations = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    renderConversations(user);
  }, error => {
    console.error('SELLER CONVERSATIONS STREAM ERROR:', error);
    listEl.innerHTML = '<div class="conversation-empty"><span>⚠️</span><p>تعذر تحديث قائمة المحادثات. تحقق من اتصال الإنترنت.</p></div>';
  }));
}

async function openConversation(id, user) {
  if (!id) return;
  currentConversationId = id;
  history.replaceState(null, '', `${location.pathname}?conversation=${encodeURIComponent(id)}`);
  const ref = doc(db, 'conversations', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    headerEl.hidden = true;
    form.hidden = true;
    if (placeholder) placeholder.hidden = false;
    statusEl.textContent = 'المحادثة غير موجودة.';
    currentConversation = null;
    return;
  }

  const convo = { id, ...snap.data() };
  const allowed = convo.buyerId === user.uid || convo.sellerId === user.uid;
  if (!allowed) {
    headerEl.hidden = true;
    form.hidden = true;
    if (placeholder) placeholder.hidden = false;
    statusEl.textContent = 'ليس لديك صلاحية لفتح هذه المحادثة.';
    currentConversation = null;
    return;
  }

  activeChatType = 'direct';
  currentGroupId = '';
  currentConversation = convo;
  if (activeProfileUnsubscribe) activeProfileUnsubscribe();
  activeProfileUnsubscribe = null;
  const otherId = otherMemberId(convo, user);
  const profile = await getMemberProfile(otherId);
  const fallback = convo.buyerId === user.uid ? 'البائع' : 'المشتري';
  const name = memberName(profile, fallback);
  const presence = presenceFor(profile);
  placeholder.hidden = true;
  headerEl.hidden = false;
  headerEl.innerHTML = `
    <button class="message-back-button" type="button" data-back-conversations aria-label="العودة إلى المحادثات">‹</button>
    <span class="chat-avatar">${esc(memberInitial(name))}<i class="${presence.online ? 'online' : ''}" aria-hidden="true"></i></span>
    <span class="chat-person">
      <strong>${esc(name)}</strong>
      <small>${esc(presence.label)}</small>
    </span>
    <span class="chat-context">${esc(convo.serviceName || 'محادثة عامة')}</span>
    <span class="chat-call-actions">
      <button type="button" data-call-kind="audio" aria-label="مكالمة صوتية" title="مكالمة صوتية">📞</button>
      <button type="button" data-call-kind="video" aria-label="مكالمة مرئية" title="مكالمة مرئية">📹</button>
    </span>`;
  headerEl.querySelector('[data-back-conversations]')?.addEventListener('click', () => setChatVisibility(false));
  headerEl.querySelectorAll('[data-call-kind]').forEach(button => {
    button.addEventListener('click', async () => {
      const kind = button.dataset.callKind;
      const otherId = otherMemberId(convo, user);
      button.disabled = true;
      try {
        await callController.call(otherId, kind, name);
      } catch (error) {
        statusEl.textContent = error?.message || 'تعذر بدء المكالمة.';
      } finally {
        button.disabled = false;
      }
    });
  });
  // Keep the visible member's presence fresh while this conversation is open.
  activeProfileUnsubscribe = onSnapshot(doc(db, 'networkMembers', otherId), snapshot => {
    const latestProfile = snapshot.exists() ? (snapshot.data() || {}) : null;
    profileCache.set(otherId, Promise.resolve(latestProfile));
    const latestPresence = presenceFor(latestProfile);
    const status = headerEl.querySelector('.chat-person small');
    const dot = headerEl.querySelector('.chat-avatar i');
    if (status) status.textContent = latestPresence.label;
    if (dot) dot.classList.toggle('online', latestPresence.online);
  }, error => {
    // A hidden profile remains private; the chat itself still works with a generic label.
    console.info('CHAT MEMBER PRESENCE NOT AVAILABLE:', error?.code || 'unavailable');
  });
  form.hidden = false;
  form.dataset.conversationId = id;
  if (offerForm) offerForm.hidden = !(convo.sellerId === user.uid && convo.buyerId !== user.uid);
  if (statusEl) statusEl.textContent = '';
  setChatVisibility(true);

  listEl.querySelectorAll('.conversation-item').forEach(item => {
    item.classList.toggle('active', item.dataset.conversationId === id);
  });

  if (messageUnsubscribe) messageUnsubscribe();
  messagesEl.innerHTML = '<div class="messages-loading"><span class="messages-spinner" aria-hidden="true"></span> جاري تحميل الرسائل...</div>';
  const messageQuery = query(collection(db, 'conversations', id, 'messages'), orderBy('createdAt', 'asc'));
  messageUnsubscribe = onSnapshot(messageQuery, snapshot => {
    const messageDocs = snapshot.docs;
    if (!messageDocs.length) {
      messagesEl.innerHTML = '<div class="chat-empty-note">أهلًا بيك 👋<br>ابدأ المحادثة برسالة بسيطة.</div>';
      return;
    }
    messagesEl.innerHTML = messageDocs.map(item => {
      const message = item.data() || {};
      const mine = message.senderId === user.uid;
      return `
        <article class="message-bubble ${mine ? 'mine' : 'theirs'}">
          <p>${esc(message.text || '')}</p>
          <time>${esc(formatTime(message.createdAt) || 'جارٍ الإرسال')}</time>
        </article>`;
    }).join('');
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }, error => {
    console.error('MESSAGE STREAM ERROR:', error);
    messagesEl.innerHTML = '<div class="chat-empty-note">تعذر تحميل الرسائل. حاول تحديث الصفحة.</div>';
  });
}


function renderGroupList(user) {
  if (!groupListEl) return;
  const needle = normalizeNetworkSearch(searchInput?.value || '');
  const groups = groupDocuments
    .filter(group => !needle || normalizeNetworkSearch([group.name, group.lastMessage].filter(Boolean).join(' ')).includes(needle))
    .sort((a, b) => timestampMs(b.updatedAt) - timestampMs(a.updatedAt));

  if (!groups.length) {
    groupListEl.innerHTML = '<p class="group-empty-note">لا توجد مجموعات بعد. أنشئ مجموعة وادعُ أعضاء الشبكة.</p>';
    return;
  }
  groupListEl.innerHTML = groups.map(group => '<button type="button" class="group-item ' +
    (activeChatType === 'group' && group.id === currentGroupId ? 'active' : '') +
    '" data-group-id="' + esc(group.id) + '">' +
    '<span class="group-avatar" aria-hidden="true">👥</span>' +
    '<span class="group-copy"><strong>' + esc(group.name || 'مجموعة العوامي') +
    '</strong><small>' + esc(group.lastMessage || ((Array.isArray(group.memberIds) ? group.memberIds.length : 0) + ' أعضاء')) +
    '</small></span></button>'
  ).join('');
  groupListEl.querySelectorAll('[data-group-id]').forEach(button => {
    button.addEventListener('click', () => openGroupChat(button.dataset.groupId, user));
  });
}

function watchGroups(user) {
  if (groupUnsubscribe) groupUnsubscribe();
  const groupsQuery = query(
    collection(db, 'chatGroups'),
    where('memberIds', 'array-contains', user.uid),
    limit(100)
  );
  groupUnsubscribe = onSnapshot(groupsQuery, snapshot => {
    groupDocuments = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    renderGroupList(user);
  }, error => {
    console.error('GROUP LIST STREAM ERROR:', error);
    groupListEl.innerHTML = '<p class="group-empty-note">تعذر تحميل مجموعاتك حاليًا.</p>';
  });
}

async function loadGroupMemberChoices(user) {
  if (!groupMemberChoices) return;
  try {
    const membersQuery = query(
      collection(db, 'networkMembers'),
      where('discoverable', '==', true),
      limit(100)
    );
    const snapshot = await getDocs(membersQuery);
    const members = snapshot.docs
      .filter(item => item.id !== user.uid)
      .map(item => ({ id: item.id, ...(item.data() || {}) }));
    if (!members.length) {
      groupMemberChoices.innerHTML = '<p class="group-empty-note">لا يوجد أعضاء ظاهرون آخرون لإضافتهم حاليًا.</p>';
      return;
    }
    groupMemberChoices.innerHTML = members.map(member =>
      '<label class="group-member-option"><input type="checkbox" value="' + esc(member.id) +
      '" data-group-member><span>' + esc(member.displayName || 'عضو في العوامي') + '</span></label>'
    ).join('');
  } catch (error) {
    console.error('GROUP MEMBER DIRECTORY ERROR:', error);
    groupMemberChoices.innerHTML = '<p class="group-empty-note">تعذر تحميل الأعضاء حاليًا.</p>';
  }
}

async function openGroupChat(groupId, user) {
  if (!groupId || !user) return;
  const ref = doc(db, 'chatGroups', groupId);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    statusEl.textContent = 'المجموعة غير موجودة.';
    return;
  }
  const group = { id: snapshot.id, ...snapshot.data() };
  if (!Array.isArray(group.memberIds) || !group.memberIds.includes(user.uid)) {
    statusEl.textContent = 'هذه المجموعة ليست ضمن مجموعاتك.';
    return;
  }
  activeChatType = 'group';
  currentGroupId = groupId;
  currentConversationId = '';
  currentConversation = null;
  if (messageUnsubscribe) messageUnsubscribe();
  messageUnsubscribe = null;
  if (activeProfileUnsubscribe) activeProfileUnsubscribe();
  activeProfileUnsubscribe = null;
  history.replaceState(null, '', location.pathname + '?group=' + encodeURIComponent(groupId));
  headerEl.hidden = false;
  headerEl.innerHTML = '<button class="message-back-button" type="button" data-back-conversations aria-label="العودة إلى المحادثات">‹</button>' +
    '<span class="chat-avatar group-avatar" aria-hidden="true">👥</span>' +
    '<span class="chat-person"><strong>' + esc(group.name || 'مجموعة العوامي') +
    '</strong><small>' + group.memberIds.length + ' أعضاء في المجموعة</small></span>' +
    '<span class="chat-context">مجموعة خاصة</span>';
  headerEl.querySelector('[data-back-conversations]')?.addEventListener('click', () => setChatVisibility(false));
  placeholder.hidden = true;
  form.hidden = false;
  form.dataset.conversationId = '';
  offerForm.hidden = true;
  if (statusEl) statusEl.textContent = '';
  if (groupCreateForm) groupCreateForm.hidden = true;
  if (groupCreateToggle) groupCreateToggle.setAttribute('aria-expanded', 'false');
  setChatVisibility(true);
  renderGroupList(user);

  messagesEl.innerHTML = '<div class="messages-loading"><span class="messages-spinner" aria-hidden="true"></span> جاري تحميل رسائل المجموعة...</div>';
  const groupMessagesQuery = query(
    collection(db, 'chatGroups', groupId, 'messages'),
    orderBy('createdAt', 'asc')
  );
  messageUnsubscribe = onSnapshot(groupMessagesQuery, messageSnapshot => {
    if (!messageSnapshot.docs.length) {
      messagesEl.innerHTML = '<div class="chat-empty-note">أهلًا بالمجموعة 👋<br>ابدأوا أول رسالة بينكم.</div>';
      return;
    }
    messagesEl.innerHTML = messageSnapshot.docs.map(item => {
      const message = item.data() || {};
      const mine = message.senderId === user.uid;
      const sender = mine ? 'أنت' : String(message.senderName || 'عضو').slice(0, 60);
      return '<article class="message-bubble ' + (mine ? 'mine' : 'theirs') + '">' +
        (mine ? '' : '<strong class="group-message-sender">' + esc(sender) + '</strong>') +
        '<p>' + esc(message.text || '') + '</p>' +
        '<time>' + esc(formatTime(message.createdAt) || 'جارٍ الإرسال') + '</time></article>';
    }).join('');
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }, error => {
    console.error('GROUP MESSAGE STREAM ERROR:', error);
    messagesEl.innerHTML = '<div class="chat-empty-note">تعذر تحميل رسائل المجموعة.</div>';
  });
}

groupCreateToggle?.addEventListener('click', () => {
  const open = groupCreateForm.hidden;
  groupCreateForm.hidden = !open;
  groupCreateToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) groupNameInput?.focus();
});

groupCreateForm?.addEventListener('submit', async event => {
  event.preventDefault();
  const user = auth.currentUser;
  if (!user) return;
  const name = String(groupNameInput?.value || '').trim();
  const selected = [...groupMemberChoices.querySelectorAll('[data-group-member]:checked')]
    .map(input => input.value)
    .filter(uid => uid && uid !== user.uid);
  const memberIds = [...new Set([user.uid, ...selected])];
  if (name.length < 2 || name.length > 60) {
    groupCreateStatus.textContent = 'اكتب اسمًا من حرفين إلى 60 حرفًا.';
    return;
  }
  if (memberIds.length > 30) {
    groupCreateStatus.textContent = 'يمكن أن تضم المجموعة 30 عضوًا كحد أقصى.';
    return;
  }
  const submit = groupCreateForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  groupCreateStatus.textContent = 'جاري إنشاء المجموعة...';
  try {
    const created = await addDoc(collection(db, 'chatGroups'), {
      name,
      createdBy: user.uid,
      memberIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    groupCreateForm.reset();
    groupCreateForm.hidden = true;
    groupCreateToggle.setAttribute('aria-expanded', 'false');
    groupCreateStatus.textContent = '';
    await openGroupChat(created.id, user);
  } catch (error) {
    console.error('CREATE GROUP ERROR:', error);
    groupCreateStatus.textContent = error?.code === 'permission-denied'
      ? 'تعذر إنشاء المجموعة. قد تحتاج إلى تحديث قواعد Firestore.'
      : 'تعذر إنشاء المجموعة. حاول مرة أخرى.';
  } finally {
    submit.disabled = false;
  }
});


filterButtons.forEach(button => {
  button.addEventListener('click', () => {
    activeFilter = ['buyer', 'seller'].includes(button.dataset.conversationFilter)
      ? button.dataset.conversationFilter
      : 'all';
    updateFilterButtons();
    if (auth.currentUser) renderConversations(auth.currentUser);
  });
});

searchInput?.addEventListener('input', () => {
  if (auth.currentUser) {
    renderConversations(auth.currentUser);
    renderGroupList(auth.currentUser);
  }
});

form?.addEventListener('submit', async event => {
  event.preventDefault();
  const user = auth.currentUser;
  const text = String(input.value || '').trim();
  const conversationId = currentConversationId;
  if (!user || (!conversationId && !(activeChatType === 'group' && currentGroupId)) || !text || text.length > 3000 || isSending) return;

  isSending = true;
  const sendButton = form.querySelector('button[type="submit"]');
  sendButton.disabled = true;
  statusEl.textContent = 'جاري الإرسال...';
  try {
    if (activeChatType === 'group' && currentGroupId) {
      await addDoc(collection(db, 'chatGroups', currentGroupId, 'messages'), {
        senderId: user.uid,
        senderName: String(user.displayName || 'عضو في العوامي').slice(0, 60),
        text,
        createdAt: serverTimestamp()
      });
      await updateDoc(doc(db, 'chatGroups', currentGroupId), {
        lastMessage: text.slice(0, 240),
        lastSenderId: user.uid,
        updatedAt: serverTimestamp()
      });
    } else {
      await addDoc(collection(db, 'conversations', conversationId, 'messages'), {
        senderId: user.uid,
        text,
        createdAt: serverTimestamp()
      });
      await setDoc(doc(db, 'conversations', conversationId), {
        lastMessage: text.slice(0, 240),
        lastSenderId: user.uid,
        updatedAt: serverTimestamp()
      }, { merge: true });
    }
    input.value = '';
    input.style.height = 'auto';
    statusEl.textContent = '';
  } catch (error) {
    console.error('SEND MESSAGE ERROR:', error);
    statusEl.textContent = 'تعذر إرسال الرسالة. تأكد من اتصال الإنترنت وحاول مرة أخرى.';
  } finally {
    isSending = false;
    sendButton.disabled = false;
    input.focus();
  }
});

input?.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});

input?.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 144) + 'px';
});

offerForm?.addEventListener('submit', async event => {
  event.preventDefault();
  const user = auth.currentUser;
  if (!user || !currentConversationId) return;
  try {
    const convoSnap = await getDoc(doc(db, 'conversations', currentConversationId));
    const convo = convoSnap.exists() ? convoSnap.data() : null;
    if (!convo || convo.sellerId !== user.uid) throw new Error('هذه المحادثة ليست مع مشتري.');
    const title = document.getElementById('offerTitle')?.value.trim() || '';
    const description = document.getElementById('offerDescription')?.value.trim() || '';
    const price = Number(document.getElementById('offerPrice')?.value);
    const deliveryDays = Number(document.getElementById('offerDelivery')?.value);
    if (!title || description.length < 5 || !Number.isFinite(price) || price < 1 || price > 100000
      || !Number.isInteger(deliveryDays) || deliveryDays < 1 || deliveryDays > 90) {
      throw new Error('تحقق من بيانات العرض.');
    }
    offerStatus.textContent = 'جاري إرسال العرض...';
    await addDoc(collection(db, 'customOffers'), {
      sellerId: user.uid,
      buyerId: convo.buyerId,
      serviceId: convo.serviceId || '',
      serviceName: convo.serviceName || '',
      title,
      description,
      price,
      deliveryDays,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    offerStatus.textContent = '✅ تم إرسال العرض.';
    ['offerTitle', 'offerDescription', 'offerPrice', 'offerDelivery'].forEach(id => {
      const field = document.getElementById(id);
      if (field) field.value = '';
    });
  } catch (error) {
    offerStatus.textContent = 'تعذر إرسال العرض: ' + (error.message || error);
  }
});

acceptCallButton?.addEventListener('click', async () => {
  acceptCallButton.disabled = true;
  try { await callController.accept(); }
  catch (error) { if (callPanelStatus) callPanelStatus.textContent = error?.message || 'تعذر الرد على المكالمة.'; }
  finally { acceptCallButton.disabled = false; }
});

enableCallAudioButton?.addEventListener('click', async () => {
  if (!remoteCallAudio?.srcObject) return;
  try {
    remoteCallAudio.muted = false;
    await remoteCallAudio.play();
    callAudioNeedsGesture = false;
    enableCallAudioButton.hidden = true;
    if (callPanelStatus) callPanelStatus.textContent = 'تم تفعيل صوت المكالمة.';
  } catch (error) {
    if (callPanelStatus) callPanelStatus.textContent = 'الهاتف ما زال يمنع تشغيل الصوت. راجع إذن الصوت في المتصفح.';
  }
});

rejectCallButton?.addEventListener('click', () => callController.reject());
endCallButton?.addEventListener('click', () => callController.end());

window.ElaWamyMessages = { ensureConversation, openGroupChat };

onAuthStateChanged(auth, async user => {
  if (!user) {
    location.href = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }

  try {
    await openInitialConversation(user);
  } catch (error) {
    console.error('INITIAL CONVERSATION ERROR:', error);
    statusEl.textContent = error.message === 'INVALID_SELLER'
      ? 'لا يمكن بدء محادثة مع هذا المستخدم.'
      : error.message === 'REQUEST_CLOSED'
        ? 'هذا الطلب لم يعد مفتوحًا للتواصل.'
        : error.message === 'CANNOT_MESSAGE_SELF'
          ? 'لا يمكنك مراسلة نفسك.'
          : 'تعذر بدء المحادثة.';
  }

  callController.start(user);
  watchConversations(user);
  watchGroups(user);
  loadGroupMemberChoices(user);
  if (initialGroupId) {
    await openGroupChat(initialGroupId, user);
  } else if (currentConversationId) {
    await openConversation(currentConversationId, user);
  } else {
    setChatVisibility(false);
  }
});

window.addEventListener('beforeunload', () => {
  if (messageUnsubscribe) messageUnsubscribe();
  if (activeProfileUnsubscribe) activeProfileUnsubscribe();
  conversationUnsubscribers.forEach(unsubscribe => unsubscribe());
  if (groupUnsubscribe) groupUnsubscribe();
  callController.destroy();
});
