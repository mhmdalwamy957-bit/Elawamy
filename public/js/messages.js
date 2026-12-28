import {
  auth, db, onAuthStateChanged, collection, query, where, orderBy,
  addDoc, doc, getDoc, getDocs, setDoc, updateDoc, onSnapshot, serverTimestamp
} from './firebase.js';
import { normalizeNetworkSearch } from './network-core.js';
import { createNetworkCallController } from './network-calls.js';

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
const createGroupForm = document.getElementById('createNetworkGroupForm');
const groupNameInput = document.getElementById('networkGroupName');
const groupTypeInput = document.getElementById('networkGroupType');
const groupMemberChoices = document.getElementById('groupMemberChoices');
const groupCreateStatus = document.getElementById('groupCreateStatus');
const publicRoomList = document.getElementById('publicRoomList');
const callController = createNetworkCallController();
const params = new URLSearchParams(location.search);

let currentConversationId = params.get('conversation') || '';
const initialSellerId = params.get('seller') || '';
const initialServiceId = params.get('service') || '';
const initialRequestId = params.get('request') || '';
let currentConversation = null;
let messageUnsubscribe = null;
let activeProfileUnsubscribe = null;
let conversationUnsubscribers = [];
let buyerConversations = [];
let sellerConversations = [];
let groupConversations = [];
let publicRoomDocuments = [];
let activeFilter = 'all';
let renderVersion = 0;
let isSending = false;
const profileCache = new Map();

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
  if (Array.isArray(conversation?.memberIds)) {
    return conversation.memberIds.find(id => id !== user.uid) || '';
  }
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
  if (currentConversationId) return;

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
  createGroupForm?.addEventListener('submit', createNetworkGroup);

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

function renderPublicRooms(user) {
  if (!publicRoomList) return;
  const rooms = publicRoomDocuments.filter(item => item.isPublicRoom === true);
  if (!rooms.length) {
    publicRoomList.innerHTML = '<p class="network-group-hint">لا توجد غرف عامة الآن. أنشئ أول غرفة وادعُ الأعضاء.</p>';
    return;
  }
  publicRoomList.innerHTML = rooms.map(room => {
    const members = Array.isArray(room.memberIds) ? room.memberIds : [];
    const joined = members.includes(user.uid);
    const full = members.length >= 16;
    const action = joined ? 'فتح الغرفة' : (full ? 'الغرفة مكتملة' : 'انضمام');
    return '<div class="public-room-row"><span><strong>' + esc(room.groupName || 'غرفة العوامي') +
      '</strong><small>' + members.length + ' / 16 عضو</small></span>' +
      '<button type="button" data-public-room="' + esc(room.id) + '" ' +
      (full && !joined ? 'disabled' : '') + '>' + action + '</button></div>';
  }).join('');
  publicRoomList.querySelectorAll('[data-public-room]').forEach(button => {
    button.addEventListener('click', async () => {
      const room = rooms.find(item => item.id === button.dataset.publicRoom);
      if (!room) return;
      try {
        if (!room.memberIds?.includes(user.uid)) {
          if (room.memberIds.length >= 16) throw new Error('الغرفة وصلت للحد الأقصى وهو 16 عضوًا.');
          await updateDoc(doc(db, 'conversations', room.id), {
            memberIds: [...room.memberIds, user.uid],
            updatedAt: serverTimestamp()
          });
        }
        await openConversation(room.id, user);
      } catch (error) {
        if (groupCreateStatus) groupCreateStatus.textContent = error.message || 'تعذر الانضمام إلى الغرفة.';
      }
    });
  });
}

async function renderConversations(user) {
  const version = ++renderVersion;
  const map = new Map();
  [...buyerConversations, ...sellerConversations, ...groupConversations].forEach(item => map.set(item.id, item));
  const allItems = [...map.values()].sort((a, b) => timestampMs(b.updatedAt) - timestampMs(a.updatedAt));

  if (!allItems.length) {
    renderConversationEmpty('لسه مفيش محادثات. افتح شبكة الأعضاء أو أنشئ مجموعة جديدة.', true);
    return;
  }

  const hydrated = await Promise.all(allItems.map(async item => {
    const isGroup = Array.isArray(item.memberIds);
    const profile = isGroup ? null : await getMemberProfile(otherMemberId(item, user));
    const fallback = item.buyerId === user.uid ? 'البائع' : 'المشتري';
    return {
      ...item,
      profile,
      isGroup,
      displayName: isGroup ? String(item.groupName || 'مجموعة العوامي') : memberName(profile, fallback)
    };
  }));
  if (version !== renderVersion) return;

  const needle = normalizeNetworkSearch(searchInput?.value || '');
  const filtered = hydrated.filter(item => {
    const mineAsBuyer = item.buyerId === user.uid;
    const roleMatches = activeFilter === 'all'
      || (activeFilter === 'groups' && item.isGroup)
      || (activeFilter === 'buyer' && !item.isGroup && mineAsBuyer)
      || (activeFilter === 'seller' && !item.isGroup && !mineAsBuyer);
    if (!roleMatches) return false;
    if (!needle) return true;
    const searchText = normalizeNetworkSearch([item.displayName, item.serviceName, item.lastMessage].filter(Boolean).join(' '));
    return searchText.includes(needle);
  });

  if (!filtered.length) {
    renderConversationEmpty('مفيش محادثات مطابقة للبحث أو التصفية.');
    return;
  }

  listEl.innerHTML = filtered.map(item => {
    const presence = item.isGroup ? { online: false } : presenceFor(item.profile);
    const preview = String(item.lastMessage || item.serviceName || (item.isGroup ? 'ابدأ المحادثة الجماعية' : 'ابدأ المحادثة')).slice(0, 86);
    const sentByMe = item.lastSenderId === user.uid;
    const meta = formatConversationTime(item.updatedAt);
    const subtitle = item.isGroup
      ? (item.kind === 'room' ? 'غرفة عامة • ' : 'مجموعة • ') + (item.memberIds?.length || 0) + ' أعضاء'
      : (item.serviceName || (item.buyerId === user.uid ? 'محادثة مع بائع' : 'محادثة مع مشتري'));
    return '<button type="button" class="conversation-item ' + (item.id === currentConversationId ? 'active' : '') +
      '" data-conversation-id="' + esc(item.id) + '">' +
      '<span class="conversation-avatar">' + esc(memberInitial(item.displayName)) + '<i class="' +
      (presence.online ? 'online' : '') + '" aria-label="' + (presence.online ? 'متصل الآن' : (item.isGroup ? 'مجموعة' : 'غير متصل')) + '"></i></span>' +
      '<span class="conversation-copy"><span class="conversation-row-top"><strong>' + esc(item.displayName) +
      '</strong><time>' + esc(meta) + '</time></span><span class="conversation-row-bottom"><small>' +
      (sentByMe ? 'أنت: ' : '') + esc(preview) + '</small><em>' + esc(subtitle) + '</em></span></span></button>';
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
  groupConversations = [];
  publicRoomDocuments = [];

  const buyerQuery = query(collection(db, 'conversations'), where('buyerId', '==', user.uid), orderBy('updatedAt', 'desc'));
  const sellerQuery = query(collection(db, 'conversations'), where('sellerId', '==', user.uid), orderBy('updatedAt', 'desc'));
  const groupQuery = query(collection(db, 'conversations'), where('memberIds', 'array-contains', user.uid));
  const publicRoomQuery = query(collection(db, 'conversations'), where('isPublicRoom', '==', true), limit(50));

  const stream = (source, assign, label) => conversationUnsubscribers.push(onSnapshot(source, snapshot => {
    assign(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
    renderConversations(user);
    renderPublicRooms(user);
  }, error => {
    console.error(label + ' CONVERSATIONS STREAM ERROR:', error);
    listEl.innerHTML = '<div class="conversation-empty"><span>⚠️</span><p>تعذر تحديث قائمة المحادثات. تحقق من اتصال الإنترنت.</p></div>';
  }));

  stream(buyerQuery, docs => { buyerConversations = docs; }, 'BUYER');
  stream(sellerQuery, docs => { sellerConversations = docs; }, 'SELLER');
  stream(groupQuery, docs => { groupConversations = docs; }, 'GROUP');
  conversationUnsubscribers.push(onSnapshot(publicRoomQuery, snapshot => {
    publicRoomDocuments = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    renderPublicRooms(user);
  }, error => console.error('PUBLIC ROOMS STREAM ERROR:', error)));
}

async function loadGroupMemberChoices(user) {
  if (!groupMemberChoices) return;
  try {
    const membersQuery = query(collection(db, 'networkMembers'), where('discoverable', '==', true), limit(100));
    const snapshot = await getDocs(membersQuery);
    const members = snapshot.docs.map(item => ({ id: item.id, ...item.data() })).filter(item => item.id !== user.uid);
    if (!members.length) {
      groupMemberChoices.innerHTML = '<p class="network-group-hint">لا يوجد أعضاء آخرون ظاهرون الآن. يمكنك إنشاء غرفة عامة.</p>';
      return;
    }
    groupMemberChoices.innerHTML = members.map(member =>
      '<label class="network-group-member"><input type="checkbox" value="' + esc(member.id) + '"><span>' +
      esc(member.displayName || 'عضو في العوامي') + '</span></label>'
    ).join('');
  } catch (error) {
    console.error('GROUP MEMBER PICKER ERROR:', error);
    groupMemberChoices.textContent = 'تعذر تحميل الأعضاء. يمكنك المحاولة مرة أخرى.';
  }
}

async function createNetworkGroup(event) {
  event.preventDefault();
  const user = auth.currentUser;
  const name = String(groupNameInput?.value || '').trim();
  const kind = groupTypeInput?.value === 'room' ? 'room' : 'group';
  const selected = [...(groupMemberChoices?.querySelectorAll('input[type="checkbox"]:checked') || [])].map(input => input.value);
  const memberIds = [...new Set([user?.uid, ...(kind === 'group' ? selected : [])].filter(Boolean))];
  if (!user || name.length < 2 || name.length > 60) {
    groupCreateStatus.textContent = 'اكتب اسمًا من حرفين إلى 60 حرفًا.';
    return;
  }
  if (kind === 'group' && memberIds.length < 2) {
    groupCreateStatus.textContent = 'اختار عضوًا واحدًا على الأقل للمجموعة الخاصة.';
    return;
  }
  if (memberIds.length > 16) {
    groupCreateStatus.textContent = 'الحد الأقصى للمجموعة أو الغرفة هو 16 عضوًا.';
    return;
  }
  const button = createGroupForm.querySelector('button[type="submit"]');
  button.disabled = true;
  groupCreateStatus.textContent = 'جاري إنشاء المساحة...';
  try {
    const ref = doc(collection(db, 'conversations'));
    await setDoc(ref, {
      kind,
      groupName: name,
      memberIds,
      createdBy: user.uid,
      isPublicRoom: kind === 'room',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    createGroupForm.reset();
    groupCreateStatus.textContent = kind === 'room'
      ? 'تم إنشاء الغرفة العامة. يمكن للأعضاء الانضمام إليها.'
      : 'تم إنشاء المجموعة وإضافتها إلى محادثاتك.';
    await openConversation(ref.id, user);
  } catch (error) {
    console.error('CREATE NETWORK GROUP ERROR:', error);
    groupCreateStatus.textContent = 'تعذر إنشاء المساحة. تأكد من الاتصال وحاول مرة أخرى.';
  } finally {
    button.disabled = false;
  }
}


async function openConversation(id, user) {
  if (!id) return;
  currentConversationId = id;
  history.replaceState(null, '', location.pathname + '?conversation=' + encodeURIComponent(id));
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
  const isGroup = Array.isArray(convo.memberIds);
  const allowed = isGroup
    ? convo.memberIds.includes(user.uid)
    : (convo.buyerId === user.uid || convo.sellerId === user.uid);
  if (!allowed) {
    headerEl.hidden = true;
    form.hidden = true;
    if (placeholder) placeholder.hidden = false;
    statusEl.textContent = 'انضم إلى الغرفة أولًا أو تحقق من صلاحية المحادثة.';
    currentConversation = null;
    return;
  }

  currentConversation = convo;
  if (activeProfileUnsubscribe) activeProfileUnsubscribe();
  activeProfileUnsubscribe = null;
  const otherId = isGroup ? '' : otherMemberId(convo, user);
  const profile = isGroup ? null : await getMemberProfile(otherId);
  const fallback = convo.buyerId === user.uid ? 'البائع' : 'المشتري';
  const name = isGroup ? String(convo.groupName || 'مجموعة العوامي') : memberName(profile, fallback);
  const presence = isGroup
    ? { online: false, label: (convo.kind === 'room' ? 'غرفة عامة' : 'مجموعة خاصة') + ' • ' + convo.memberIds.length + ' أعضاء' }
    : presenceFor(profile);
  placeholder.hidden = true;
  headerEl.hidden = false;
  const callActions = isGroup ? '' :
    '<div class="conversation-call-actions">' +
    '<button type="button" data-network-call-mode="audio" aria-label="مكالمة صوتية" title="مكالمة صوتية">📞</button>' +
    '<button type="button" data-network-call-mode="video" aria-label="مكالمة فيديو" title="مكالمة فيديو">📹</button></div>';
  headerEl.innerHTML =
    '<button class="message-back-button" type="button" data-back-conversations aria-label="العودة إلى المحادثات">‹</button>' +
    '<span class="chat-avatar">' + esc(memberInitial(name)) + '<i class="' + (presence.online ? 'online' : '') + '" aria-hidden="true"></i></span>' +
    '<span class="chat-person"><strong>' + esc(name) + '</strong><small>' + esc(presence.label) + '</small></span>' +
    '<span class="chat-context">' + esc(isGroup ? (convo.kind === 'room' ? 'غرفة العوامي' : 'مجموعة العوامي') : (convo.serviceName || 'محادثة عامة')) + '</span>' +
    callActions;
  headerEl.querySelector('[data-back-conversations]')?.addEventListener('click', () => setChatVisibility(false));
  headerEl.querySelectorAll('[data-network-call-mode]').forEach(button => {
    button.addEventListener('click', () => {
      callController.start(otherId, button.dataset.networkCallMode, name)
        .catch(error => { if (statusEl) statusEl.textContent = error.message || 'تعذر بدء المكالمة.'; });
    });
  });

  if (!isGroup && otherId) {
    activeProfileUnsubscribe = onSnapshot(doc(db, 'networkMembers', otherId), snapshot => {
      const latestProfile = snapshot.exists() ? (snapshot.data() || {}) : null;
      profileCache.set(otherId, Promise.resolve(latestProfile));
      const latestPresence = presenceFor(latestProfile);
      const status = headerEl.querySelector('.chat-person small');
      const dot = headerEl.querySelector('.chat-avatar i');
      if (status) status.textContent = latestPresence.label;
      if (dot) dot.classList.toggle('online', latestPresence.online);
    }, error => {
      console.info('CHAT MEMBER PRESENCE NOT AVAILABLE:', error?.code || 'unavailable');
    });
  }

  form.hidden = false;
  form.dataset.conversationId = id;
  if (offerForm) offerForm.hidden = isGroup || !(convo.sellerId === user.uid && convo.buyerId !== user.uid);
  if (statusEl) statusEl.textContent = '';
  setChatVisibility(true);

  listEl.querySelectorAll('.conversation-item').forEach(item => {
    item.classList.toggle('active', item.dataset.conversationId === id);
  });

  if (messageUnsubscribe) messageUnsubscribe();
  messagesEl.innerHTML = '<div class="messages-loading"><span class="messages-spinner" aria-hidden="true"></span> جاري تحميل الرسائل...</div>';
  const messageQuery = query(collection(db, 'conversations', id, 'messages'), orderBy('createdAt', 'asc'));
  messageUnsubscribe = onSnapshot(messageQuery, async snapshot => {
    const messageDocs = snapshot.docs;
    if (!messageDocs.length) {
      messagesEl.innerHTML = '<div class="chat-empty-note">أهلًا بيك 👋<br>ابدأ المحادثة برسالة بسيطة.</div>';
      return;
    }
    const bubbles = await Promise.all(messageDocs.map(async item => {
      const message = item.data() || {};
      const mine = message.senderId === user.uid;
      const senderProfile = isGroup && !mine ? await getMemberProfile(message.senderId) : null;
      const senderName = isGroup ? (mine ? 'أنت' : memberName(senderProfile, 'عضو')) : '';
      return '<article class="message-bubble ' + (mine ? 'mine' : 'theirs') + '">' +
        (isGroup ? '<strong class="message-sender-name">' + esc(senderName) + '</strong>' : '') +
        '<p>' + esc(message.text || '') + '</p><time>' +
        esc(formatTime(message.createdAt) || 'جارٍ الإرسال') + '</time></article>';
    }));
    if (currentConversationId !== id) return;
    messagesEl.innerHTML = bubbles.join('');
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }, error => {
    console.error('MESSAGE STREAM ERROR:', error);
    messagesEl.innerHTML = '<div class="chat-empty-note">تعذر تحميل الرسائل. حاول تحديث الصفحة.</div>';
  });
}

filterButtons.forEach(button => {
  button.addEventListener('click', () => {
    activeFilter = ['buyer', 'seller', 'groups'].includes(button.dataset.conversationFilter)
      ? button.dataset.conversationFilter
      : 'all';
    updateFilterButtons();
    if (auth.currentUser) renderConversations(auth.currentUser);
  });
});

searchInput?.addEventListener('input', () => {
  if (auth.currentUser) renderConversations(auth.currentUser);
});

form?.addEventListener('submit', async event => {
  event.preventDefault();
  const user = auth.currentUser;
  const text = String(input.value || '').trim();
  const conversationId = currentConversationId;
  if (!user || !conversationId || !text || text.length > 3000 || isSending) return;

  isSending = true;
  const sendButton = form.querySelector('button[type="submit"]');
  sendButton.disabled = true;
  statusEl.textContent = 'جاري الإرسال...';
  try {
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

window.ElaWamyMessages = { ensureConversation };

onAuthStateChanged(auth, async user => {
  if (!user) {
    location.href = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }

  callController.initialize(user);
  loadGroupMemberChoices(user).catch(error => console.warn('GROUP MEMBER LIST FAILED:', error));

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

  watchConversations(user);
  if (currentConversationId) {
    await openConversation(currentConversationId, user);
  } else {
    setChatVisibility(false);
  }
});

window.addEventListener('beforeunload', () => {
  if (messageUnsubscribe) messageUnsubscribe();
  if (activeProfileUnsubscribe) activeProfileUnsubscribe();
  conversationUnsubscribers.forEach(unsubscribe => unsubscribe());
});
