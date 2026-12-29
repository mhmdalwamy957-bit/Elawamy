import {
  auth, db, onAuthStateChanged, collection, query, where, orderBy, limit,
  addDoc, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp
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
const API_BASE = 'https://elawamy-file-server.vercel.app';
const attachmentInput = document.getElementById('messageAttachmentInput');
const attachButton = document.getElementById('attachMessageButton');
const recordButton = document.getElementById('recordVoiceMessage');
const recordingStatus = document.getElementById('voiceRecordingStatus');
const typingIndicator = document.getElementById('chatTypingIndicator');
const CHAT_ATTACHMENT_LIMIT = 20 * 1024 * 1024;
const CHAT_AUDIO_LIMIT = 12 * 1024 * 1024;
const CHAT_ALLOWED_MIME = new Set([
  'image/jpeg','image/png','image/webp','image/gif',
  'video/mp4','video/webm',
  'audio/webm','audio/ogg','audio/mpeg','audio/mp4','audio/wav',
  'application/pdf','text/plain'
]);
const attachmentUrlCache = new Map();
const MESSAGE_REACTIONS = ['👍','❤️','😂','😮','😢','🙏','🔥','👏'];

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
let typingUnsubscribe = null;
let activeConversationMetaUnsubscribe = null;
let typingClearTimer = null;
let typingWriteTimer = null;
let typingLastWriteAt = 0;
let activeMessageDocs = [];
let activeGroupData = null;
let messageRenderVersion = 0;
let activeTypingTarget = null;
let voiceRecorder = null;
let voiceRecorderStream = null;
let voiceRecorderChunks = [];
let voiceRecordingStartedAt = 0;
let voiceRecordingLimitTimer = null;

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


function activeChatTarget() {
  if (activeChatType === 'group' && currentGroupId) return { type: 'group', id: currentGroupId };
  if (currentConversationId) return { type: 'direct', id: currentConversationId };
  return null;
}

function chatParentRef(target) {
  return doc(db, target.type === 'group' ? 'chatGroups' : 'conversations', target.id);
}

function chatMessagesRef(target) {
  return collection(db, target.type === 'group' ? 'chatGroups' : 'conversations', target.id, 'messages');
}

async function authenticatedApi(path, body) {
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولًا.');
  const token = await user.getIdToken();
  const response = await fetch(API_BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) {
    throw new Error(data.message || data.error || 'تعذر تنفيذ الطلب.');
  }
  return data;
}

async function getMessageAttachmentUrls(messages, target) {
  const now = Date.now();
  const paths = [...new Set(messages.map(item => item.data?.().attachmentPath || item.attachmentPath).filter(Boolean))];
  const urls = {};
  const missing = [];
  paths.forEach(path => {
    const cached = attachmentUrlCache.get(path);
    if (cached && cached.expiresAt > now) urls[path] = cached.url;
    else missing.push(path);
  });
  if (missing.length) {
    try {
      const result = await authenticatedApi('/api/messages/attachment-download-urls', {
        targetType: target.type, targetId: target.id, paths: missing.slice(0, 30)
      });
      Object.entries(result.urls || {}).forEach(([path, url]) => {
        urls[path] = url;
        attachmentUrlCache.set(path, { url, expiresAt: now + 25 * 60 * 1000 });
      });
    } catch (error) {
      console.warn('MESSAGE ATTACHMENT URL ERROR:', error?.message || error);
    }
  }
  return urls;
}

function renderMessageAttachment(message, urls) {
  const path = String(message.attachmentPath || '');
  const url = urls[path] || '';
  const name = esc(message.attachmentName || 'ملف مرفق');
  if (!url) return '<span class="message-file-link">📎 ' + name + ' — الرابط غير متاح</span>';
  if (message.type === 'image') {
    return '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer"><img class="message-attachment-image" src="' + esc(url) + '" alt="' + name + '" loading="lazy"></a>';
  }
  if (message.type === 'video') {
    return '<video class="message-attachment-video" controls preload="metadata" playsinline src="' + esc(url) + '"></video>';
  }
  if (message.type === 'audio') {
    return '<audio class="message-attachment-audio" controls preload="metadata" src="' + esc(url) + '"></audio>';
  }
  return '<a class="message-file-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" download="' + name + '">📄 ' + name + '</a>';
}

function messageReceipt(message, user, target) {
  if (message.senderId !== user.uid) return '';
  const createdAt = timestampMs(message.createdAt);
  let delivered = false;
  let seen = false;
  if (target.type === 'direct') {
    const otherId = otherMemberId(currentConversation || {}, user);
    delivered = timestampMs(currentConversation?.deliveredTo?.[otherId]) >= createdAt && createdAt > 0;
    seen = timestampMs(currentConversation?.readBy?.[otherId]) >= createdAt && createdAt > 0;
  } else {
    const otherIds = (activeGroupData?.memberIds || []).filter(uid => uid !== user.uid);
    delivered = otherIds.some(uid => timestampMs(activeGroupData?.deliveredTo?.[uid]) >= createdAt && createdAt > 0);
    seen = otherIds.some(uid => timestampMs(activeGroupData?.readBy?.[uid]) >= createdAt && createdAt > 0);
  }
  return '<span class="message-receipt ' + (seen ? 'seen' : '') + '" title="' +
    (seen ? 'تمت القراءة' : delivered ? 'تم التسليم' : 'تم الإرسال') + '">' +
    (delivered ? '✓✓' : '✓') + '</span>';
}

function renderMessageMarkup(item, user, target, urls) {
  const message = item.data ? item.data() || {} : item;
  const mine = message.senderId === user.uid;
  const sender = mine ? 'أنت' : String(message.senderName || '');
  const deleted = message.deleted === true;
  const type = String(message.type || 'text');
  const body = deleted
    ? '<p class="message-deleted-text">تم حذف هذه الرسالة</p>'
    : message.attachmentPath
      ? renderMessageAttachment(message, urls)
      : '<p>' + esc(message.text || '') + (message.editedAt ? '<small class="message-edited-label">تم التعديل</small>' : '') + '</p>';
  const reactionCounts = Object.values(message.reactions || {}).filter(Boolean).reduce((counts, emoji) => {
    counts[emoji] = (counts[emoji] || 0) + 1;
    return counts;
  }, {});
  const reactions = Object.entries(reactionCounts).map(([emoji, count]) =>
    '<span class="message-reaction-chip">' + esc(emoji) + ' ' + count + '</span>'
  ).join('');
  const actions = MESSAGE_REACTIONS.slice(0, 4).map(emoji =>
    '<button class="message-action" type="button" data-message-react="' + esc(emoji) + '" data-message-id="' + esc(item.id) + '" aria-label="تفاعل ' + esc(emoji) + '">' + esc(emoji) + '</button>'
  ).join('');
  const ownerActions = mine && !deleted && type === 'text'
    ? '<button class="message-action" type="button" data-message-edit data-message-id="' + esc(item.id) + '">تعديل</button><button class="message-action" type="button" data-message-delete data-message-id="' + esc(item.id) + '">حذف</button>'
    : '';
  return '<article class="message-bubble ' + (mine ? 'mine' : 'theirs') + (deleted ? ' deleted' : '') + '" data-message-id="' + esc(item.id) + '">' +
    (!mine && target.type === 'group' ? '<strong class="group-message-sender">' + esc(sender || 'عضو') + '</strong>' : '') +
    body +
    '<div class="message-meta-row"><time>' + esc(formatTime(message.createdAt) || 'جارٍ الإرسال') + '</time>' +
    (mine ? messageReceipt(message, user, target) : '') + '</div>' +
    (reactions ? '<div class="message-reactions">' + reactions + '</div>' : '') +
    (!deleted ? '<div class="message-actions">' + actions + ownerActions + '</div>' : '') +
    '</article>';
}

async function renderActiveMessages(user, target) {
  const version = ++messageRenderVersion;
  const docs = activeMessageDocs;
  if (!docs.length) {
    messagesEl.innerHTML = '<div class="chat-empty-note">أهلًا بيك 👋<br>ابدأ المحادثة برسالة بسيطة.</div>';
    return;
  }
  const urls = await getMessageAttachmentUrls(docs, target);
  if (version !== messageRenderVersion || activeChatTarget()?.id !== target.id) return;
  messagesEl.innerHTML = docs.map(item => renderMessageMarkup(item, user, target, urls)).join('');
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function markChatRead(target, user, docs) {
  const lastOtherMessage = [...docs].reverse().find(item => item.data()?.senderId !== user.uid);
  if (!lastOtherMessage) return;
  const createdAt = timestampMs(lastOtherMessage.data()?.createdAt);
  const currentRead = target.type === 'group'
    ? timestampMs(activeGroupData?.readBy?.[user.uid])
    : timestampMs(currentConversation?.readBy?.[user.uid]);
  if (createdAt > 0 && createdAt > currentRead) {
    await updateDoc(chatParentRef(target), { ['readBy.' + user.uid]: serverTimestamp() }).catch(error => {
      console.warn('CHAT READ RECEIPT ERROR:', error?.code || error);
    });
  }
}

function clearTypingState() {
  if (typingClearTimer) window.clearTimeout(typingClearTimer);
  if (typingWriteTimer) window.clearTimeout(typingWriteTimer);
  typingClearTimer = null;
  typingWriteTimer = null;
  if (typingUnsubscribe) typingUnsubscribe();
  typingUnsubscribe = null;
  const previous = activeTypingTarget;
  activeTypingTarget = null;
  if (previous && auth.currentUser) {
    deleteDoc(doc(chatParentRef(previous), 'typing', auth.currentUser.uid)).catch(() => undefined);
  }
  if (typingIndicator) {
    typingIndicator.hidden = true;
    typingIndicator.textContent = '';
  }
}

function setTypingTarget(target, user) {
  clearTypingState();
  activeTypingTarget = target;
  typingLastWriteAt = 0;
  typingUnsubscribe = onSnapshot(collection(chatParentRef(target), 'typing'), snapshot => {
    const now = Date.now();
    const writers = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      .filter(item => item.id !== user.uid && item.typing === true
        && now - timestampMs(item.updatedAt) < 12000)
      .slice(0, 3);
    if (typingIndicator) {
      typingIndicator.hidden = !writers.length;
      typingIndicator.textContent = writers.length
        ? (writers.length === 1 ? String(writers[0].displayName || 'العضو') + ' يكتب الآن…' : 'أعضاء يكتبون الآن…')
        : '';
    }
  }, error => console.info('CHAT TYPING STREAM:', error?.code || 'unavailable'));
}

function updateTypingFromInput() {
  const user = auth.currentUser;
  const target = activeChatTarget();
  if (!user || !target || !activeTypingTarget || activeTypingTarget.id !== target.id) return;
  const now = Date.now();
  if (now - typingLastWriteAt >= 1800) {
    typingLastWriteAt = now;
    setDoc(doc(chatParentRef(target), 'typing', user.uid), {
      typing: true,
      displayName: String(user.displayName || 'عضو في العوامي').slice(0, 60),
      updatedAt: serverTimestamp()
    }).catch(error => console.info('CHAT TYPING UPDATE:', error?.code || 'unavailable'));
  }
  if (typingClearTimer) window.clearTimeout(typingClearTimer);
  typingClearTimer = window.setTimeout(() => {
    deleteDoc(doc(chatParentRef(target), 'typing', user.uid)).catch(() => undefined);
  }, 4500);
}

async function markDirectMessageDelivered(item, user) {
  if (!item || item.lastSenderId === user.uid) return;
  const lastSent = timestampMs(item.updatedAt);
  const delivered = timestampMs(item.deliveredTo?.[user.uid]);
  if (lastSent > 0 && lastSent > delivered) {
    await updateDoc(doc(db, 'conversations', item.id), {
      ['deliveredTo.' + user.uid]: serverTimestamp()
    }).catch(error => console.info('CHAT DELIVERY RECEIPT:', error?.code || 'unavailable'));
  }
}

async function markGroupMessageDelivered(group, user) {
  if (!group || group.lastSenderId === user.uid) return;
  const lastSent = timestampMs(group.updatedAt);
  const delivered = timestampMs(group.deliveredTo?.[user.uid]);
  if (lastSent > 0 && lastSent > delivered) {
    await updateDoc(doc(db, 'chatGroups', group.id), {
      ['deliveredTo.' + user.uid]: serverTimestamp()
    }).catch(error => console.info('GROUP DELIVERY RECEIPT:', error?.code || 'unavailable'));
  }
}

function activeMessageRef(messageId, target = activeChatTarget()) {
  if (!target || !messageId) return null;
  return doc(chatMessagesRef(target), messageId);
}

async function sendChatMessage(payload, previewText) {
  const user = auth.currentUser;
  const target = activeChatTarget();
  if (!user || !target) throw new Error('افتح محادثة أولًا.');
  const record = {
    senderId: user.uid,
    text: String(payload.text || ''),
    type: payload.type || 'text',
    createdAt: serverTimestamp(),
    ...(payload.attachmentPath ? {
      attachmentPath: payload.attachmentPath,
      attachmentName: payload.attachmentName,
      attachmentMime: payload.attachmentMime,
      attachmentSize: payload.attachmentSize
    } : {}),
    ...(payload.durationMs ? { durationMs: payload.durationMs } : {}),
    ...(target.type === 'group' ? { senderName: String(user.displayName || 'عضو في العوامي').slice(0, 60) } : {})
  };
  await addDoc(chatMessagesRef(target), record);
  const label = String(previewText || payload.text || ({
    image: '📷 صورة',
    video: '🎬 فيديو',
    audio: '🎤 رسالة صوتية',
    file: '📎 ملف'
  }[payload.type] || 'رسالة')).slice(0, 240);
  await updateDoc(chatParentRef(target), {
    lastMessage: label,
    lastSenderId: user.uid,
    updatedAt: serverTimestamp()
  });
}

async function sendChatAttachment(file, durationMs = 0) {
  const contentType = String(file?.type || '').split(';')[0].toLowerCase();
  const max = contentType.startsWith('audio/') ? CHAT_AUDIO_LIMIT : CHAT_ATTACHMENT_LIMIT;
  if (!file || !CHAT_ALLOWED_MIME.has(contentType) || file.size < 1 || file.size > max) {
    throw new Error('الملف غير مدعوم أو حجمه أكبر من المسموح (20 ميجابايت، والصوت 12 ميجابايت).');
  }
  const target = activeChatTarget();
  if (!target) throw new Error('افتح محادثة أولًا.');
  const signed = await authenticatedApi('/api/messages/attachment-upload-url', {
    targetType: target.type, targetId: target.id,
    name: file.name || 'attachment', contentType, size: file.size
  });
  const upload = await fetch(signed.signedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
    body: file
  });
  if (!upload.ok) throw new Error('فشل رفع الملف. حاول مرة أخرى.');
  await sendChatMessage({
    type: signed.type,
    text: '',
    attachmentPath: signed.path,
    attachmentName: signed.name,
    attachmentMime: signed.contentType,
    attachmentSize: signed.size,
    durationMs
  });
}

async function handleMessageAction(event) {
  const button = event.target.closest('[data-message-react],[data-message-edit],[data-message-delete]');
  if (!button) return;
  const user = auth.currentUser;
  const target = activeChatTarget();
  const messageId = button.dataset.messageId;
  const ref = activeMessageRef(messageId, target);
  if (!user || !target || !ref) return;

  if (button.hasAttribute('data-message-react')) {
    const emoji = button.dataset.messageReact;
    if (!MESSAGE_REACTIONS.includes(emoji)) return;
    const existing = activeMessageDocs.find(item => item.id === messageId)?.data()?.reactions?.[user.uid] || '';
    await updateDoc(ref, { ['reactions.' + user.uid]: existing === emoji ? '' : emoji }).catch(error => {
      console.warn('MESSAGE REACTION ERROR:', error);
      statusEl.textContent = 'تعذر تسجيل التفاعل.';
    });
    return;
  }
  const item = activeMessageDocs.find(entry => entry.id === messageId);
  const message = item?.data() || {};
  if (!item || message.senderId !== user.uid || message.type && message.type !== 'text' || message.deleted) return;

  if (button.hasAttribute('data-message-edit')) {
    const next = window.prompt('عدّل رسالتك:', String(message.text || ''));
    if (next === null) return;
    const text = next.trim();
    if (!text || text.length > 3000) {
      statusEl.textContent = 'اكتب رسالة من حرف واحد إلى 3000 حرف.';
      return;
    }
    await updateDoc(ref, { text, editedAt: serverTimestamp() }).catch(error => {
      console.warn('MESSAGE EDIT ERROR:', error);
      statusEl.textContent = 'تعذر تعديل الرسالة.';
    });
  } else if (button.hasAttribute('data-message-delete')) {
    if (!window.confirm('تحذف الرسالة من المحادثة؟')) return;
    await updateDoc(ref, { text: '', deleted: true, deletedAt: serverTimestamp() }).catch(error => {
      console.warn('MESSAGE DELETE ERROR:', error);
      statusEl.textContent = 'تعذر حذف الرسالة.';
    });
  }
}

async function startOrStopVoiceRecording() {
  if (voiceRecorder && voiceRecorder.state !== 'inactive') {
    voiceRecorder.stop();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    statusEl.textContent = 'تسجيل الصوت غير مدعوم على هذا الجهاز أو المتصفح.';
    return;
  }
  try {
    voiceRecorderStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceRecorderChunks = [];
    const mimeTypes = ['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'];
    const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported?.(type));
    voiceRecorder = new MediaRecorder(voiceRecorderStream, mimeType ? { mimeType } : undefined);
    voiceRecordingStartedAt = Date.now();
    voiceRecorder.ondataavailable = event => { if (event.data?.size) voiceRecorderChunks.push(event.data); };
    voiceRecorder.onerror = () => {
      if (recordingStatus) recordingStatus.textContent = 'حدث خطأ أثناء التسجيل.';
    };
    voiceRecorder.onstop = async () => {
      const durationMs = Math.max(1, Math.min(5 * 60 * 1000, Date.now() - voiceRecordingStartedAt));
      const blob = new Blob(voiceRecorderChunks, { type: voiceRecorder.mimeType || 'audio/webm' });
      voiceRecorderStream?.getTracks().forEach(track => track.stop());
      voiceRecorderStream = null;
      voiceRecorder = null;
      if (recordButton) { recordButton.textContent = '🎙️'; recordButton.classList.remove('recording'); }
      if (voiceRecordingLimitTimer) window.clearTimeout(voiceRecordingLimitTimer);
      voiceRecordingLimitTimer = null;
      if (recordingStatus) recordingStatus.textContent = 'جاري رفع الرسالة الصوتية...';
      try {
        const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], 'voice-note-' + Date.now() + '.' + ext, { type: blob.type });
        await sendChatAttachment(file, durationMs);
        if (recordingStatus) recordingStatus.textContent = 'تم إرسال الرسالة الصوتية.';
      } catch (error) {
        statusEl.textContent = error?.message || 'تعذر إرسال التسجيل الصوتي.';
        if (recordingStatus) recordingStatus.textContent = '';
      }
    };
    voiceRecorder.start(250);
    if (recordButton) { recordButton.textContent = '⏹'; recordButton.classList.add('recording'); }
    if (recordingStatus) recordingStatus.textContent = 'التسجيل جارٍ… اضغط لإيقافه وإرساله (حتى 5 دقائق).';
    voiceRecordingLimitTimer = window.setTimeout(() => {
      if (voiceRecorder && voiceRecorder.state !== 'inactive') voiceRecorder.stop();
    }, 5 * 60 * 1000);
  } catch (error) {
    voiceRecorderStream?.getTracks().forEach(track => track.stop());
    voiceRecorderStream = null;
    statusEl.textContent = 'لم يتم السماح باستخدام الميكروفون.';
  }
}

function watchChatMessages(target, user) {
  if (messageUnsubscribe) messageUnsubscribe();
  messageUnsubscribe = null;
  activeMessageDocs = [];
  messagesEl.innerHTML = '<div class="messages-loading"><span class="messages-spinner" aria-hidden="true"></span> جاري تحميل الرسائل...</div>';
  const messageQuery = query(chatMessagesRef(target), orderBy('createdAt', 'asc'), limit(200));
  messageUnsubscribe = onSnapshot(messageQuery, snapshot => {
    activeMessageDocs = snapshot.docs;
    renderActiveMessages(user, target);
    markChatRead(target, user, snapshot.docs);
  }, error => {
    console.error('MESSAGE STREAM ERROR:', error);
    messagesEl.innerHTML = '<div class="chat-empty-note">تعذر تحميل الرسائل. حاول تحديث الصفحة.</div>';
  });
  setTypingTarget(target, user);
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
          <span class="conversation-row-bottom"><small>${sentByMe ? 'أنت: ' : ''}${esc(preview)}</small><em>${esc(item.serviceName || (item.buyerId === user.uid ? 'محادثة مع بائع' : 'محادثة مع مشتري'))}</em>${(!sentByMe && timestampMs(item.updatedAt) > timestampMs(item.readBy?.[user.uid])) ? '<i class="conversation-unread">جديد</i>' : ''}</span>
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
    buyerConversations.forEach(item => markDirectMessageDelivered(item, user));
    renderConversations(user);
  }, error => {
    console.error('BUYER CONVERSATIONS STREAM ERROR:', error);
    listEl.innerHTML = '<div class="conversation-empty"><span>⚠️</span><p>تعذر تحديث قائمة المحادثات. تحقق من اتصال الإنترنت.</p></div>';
  }));

  conversationUnsubscribers.push(onSnapshot(sellerQuery, snapshot => {
    sellerConversations = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    sellerConversations.forEach(item => markDirectMessageDelivered(item, user));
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

  clearTypingState();
  if (activeConversationMetaUnsubscribe) activeConversationMetaUnsubscribe();
  activeConversationMetaUnsubscribe = onSnapshot(ref, snapshot => {
    if (!snapshot.exists()) return;
    currentConversation = { id, ...snapshot.data() };
    if (activeChatType === 'direct' && currentConversationId === id) renderActiveMessages(user, { type: 'direct', id });
  }, error => console.info('CHAT META STREAM:', error?.code || 'unavailable'));
  const target = { type: 'direct', id };
  await updateDoc(ref, { ['readBy.' + user.uid]: serverTimestamp() }).catch(() => undefined);
  watchChatMessages(target, user);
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
    '</small></span>' +
    (group.lastSenderId !== user.uid && timestampMs(group.updatedAt) > timestampMs(group.readBy?.[user.uid]) ? '<i class="conversation-unread group-item-unread">جديد</i>' : '') +
    '</button>'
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
    groupDocuments.forEach(item => markGroupMessageDelivered(item, user));
    if (activeChatType === 'group' && currentGroupId) {
      activeGroupData = groupDocuments.find(item => item.id === currentGroupId) || activeGroupData;
      if (activeGroupData) renderActiveMessages(user, { type: 'group', id: currentGroupId });
    }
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
  clearTypingState();
  if (activeConversationMetaUnsubscribe) activeConversationMetaUnsubscribe();
  activeConversationMetaUnsubscribe = null;
  activeGroupData = group;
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

  const target = { type: 'group', id: groupId };
  activeConversationMetaUnsubscribe = onSnapshot(ref, latest => {
    if (!latest.exists()) return;
    activeGroupData = { id: groupId, ...latest.data() };
    if (activeChatType === 'group' && currentGroupId === groupId) renderActiveMessages(user, target);
  }, error => console.info('GROUP META STREAM:', error?.code || 'unavailable'));
  await updateDoc(ref, { ['readBy.' + user.uid]: serverTimestamp() }).catch(() => undefined);
  watchChatMessages(target, user);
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
  if (!user || !activeChatTarget() || !text || text.length > 3000 || isSending) return;
  isSending = true;
  const sendButton = form.querySelector('button[type="submit"]');
  sendButton.disabled = true;
  statusEl.textContent = 'جاري الإرسال...';
  try {
    await sendChatMessage({ type: 'text', text }, text);
    input.value = '';
    input.style.height = 'auto';
    statusEl.textContent = '';
    if (typingClearTimer) window.clearTimeout(typingClearTimer);
    deleteDoc(doc(chatParentRef(activeChatTarget()), 'typing', user.uid)).catch(() => undefined);
  } catch (error) {
    console.error('SEND MESSAGE ERROR:', error);
    statusEl.textContent = error?.message || 'تعذر إرسال الرسالة. تأكد من اتصال الإنترنت وحاول مرة أخرى.';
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
  updateTypingFromInput();
});
input?.addEventListener('blur', () => {
  const target = activeChatTarget();
  const user = auth.currentUser;
  if (target && user) deleteDoc(doc(chatParentRef(target), 'typing', user.uid)).catch(() => undefined);
});

attachButton?.addEventListener('click', () => attachmentInput?.click());
attachmentInput?.addEventListener('change', async () => {
  const file = attachmentInput.files?.[0];
  attachmentInput.value = '';
  if (!file || !activeChatTarget()) return;
  if (attachButton) attachButton.disabled = true;
  if (recordButton) recordButton.disabled = true;
  statusEl.textContent = 'جاري رفع الملف...';
  try {
    await sendChatAttachment(file);
    statusEl.textContent = 'تم إرسال المرفق.';
  } catch (error) {
    statusEl.textContent = error?.message || 'تعذر إرسال المرفق.';
  } finally {
    if (attachButton) attachButton.disabled = false;
    if (recordButton) recordButton.disabled = false;
  }
});
recordButton?.addEventListener('click', startOrStopVoiceRecording);

messagesEl?.addEventListener('click', handleMessageAction);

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
  clearTypingState();
  if (activeConversationMetaUnsubscribe) activeConversationMetaUnsubscribe();
  if (voiceRecorder && voiceRecorder.state !== 'inactive') voiceRecorder.stop();
  voiceRecorderStream?.getTracks().forEach(track => track.stop());
  if (activeProfileUnsubscribe) activeProfileUnsubscribe();
  conversationUnsubscribers.forEach(unsubscribe => unsubscribe());
  if (groupUnsubscribe) groupUnsubscribe();
  callController.destroy();
});
