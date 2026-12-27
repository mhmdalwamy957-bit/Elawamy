import {
  auth, db, onAuthStateChanged, collection, doc, getDoc, setDoc, updateDoc,
  query, where, limit, onSnapshot, serverTimestamp
} from './firebase.js';

const profileForm = document.getElementById('networkProfileForm');
const displayNameInput = document.getElementById('networkDisplayName');
const bioInput = document.getElementById('networkBio');
const discoverableInput = document.getElementById('networkDiscoverable');
const profileMessage = document.getElementById('networkProfileMessage');
const hideButton = document.getElementById('hideNetworkProfile');
const saveButton = document.getElementById('saveNetworkProfile');
const statusLabel = document.getElementById('networkStatus');
const membersContainer = document.getElementById('networkMembers');
const memberCount = document.getElementById('networkMemberCount');
const onlineCount = document.getElementById('networkOnlineCount');

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

let currentUser = null;
let profileSaved = false;
let heartbeatTimer = null;
let membersUnsubscribe = null;
let latestMemberDocuments = [];

function profileRef(uid = currentUser?.uid) {
  return doc(db, 'networkMembers', uid);
}

function timestampMs(value) {
  if (value?.toMillis) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return 0;
}

function isRecentlyActive(member) {
  const seenAt = timestampMs(member.lastSeen);
  return seenAt > 0 && Date.now() - seenAt <= 100000;
}

function lastSeenLabel(member) {
  const seenAt = timestampMs(member.lastSeen);
  if (!seenAt) return 'لم يتصل بعد';
  const age = Math.max(0, Date.now() - seenAt);
  if (age <= 100000) return 'متصل الآن';
  if (age < 3600000) return `آخر ظهور منذ ${Math.max(1, Math.floor(age / 60000))} دقيقة`;
  if (age < 86400000) return `آخر ظهور منذ ${Math.floor(age / 3600000)} ساعة`;
  return `آخر ظهور ${new Date(seenAt).toLocaleDateString('ar-EG')}`;
}

function renderMembers(documents) {
  const members = documents
    .filter(item => item.id !== currentUser?.uid)
    .map(item => ({ id: item.id, ...item.data() }))
    .sort((a, b) => Number(isRecentlyActive(b)) - Number(isRecentlyActive(a))
      || timestampMs(b.lastSeen) - timestampMs(a.lastSeen));

  memberCount.textContent = String(members.length);
  onlineCount.textContent = String(members.filter(isRecentlyActive).length);

  if (!members.length) {
    membersContainer.innerHTML = '<div class="empty">لسه مفيش أعضاء ظاهرين غيرك. شارك رابط الشبكة مع أصحابك عشان ينضموا.</div>';
    return;
  }

  membersContainer.innerHTML = members.map(member => {
    const online = isRecentlyActive(member);
    const initial = String(member.displayName || 'ع').trim().slice(0, 1) || 'ع';
    return `
      <article class="network-member">
        <div class="network-member-top">
          <div class="network-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
          <div>
            <h3 class="network-member-name">${escapeHtml(member.displayName || 'عضو في العوامي')}</h3>
            <span class="network-presence">
              <span class="network-dot ${online ? 'online' : ''}" aria-hidden="true"></span>
              ${escapeHtml(lastSeenLabel(member))}
            </span>
          </div>
        </div>
        <p class="network-member-bio">${escapeHtml(member.bio || 'عضو في شبكة العوامي العالمية.')}</p>
        <a class="network-message-link" href="/messages?seller=${encodeURIComponent(member.id)}">ابدأ محادثة</a>
      </article>`;
  }).join('');
}

function watchMembers() {
  if (membersUnsubscribe) membersUnsubscribe();
  const membersQuery = query(
    collection(db, 'networkMembers'),
    where('discoverable', '==', true),
    limit(100)
  );

  membersUnsubscribe = onSnapshot(membersQuery, snapshot => {
    latestMemberDocuments = snapshot.docs;
    renderMembers(latestMemberDocuments);
  }, error => {
    console.error('NETWORK DIRECTORY ERROR:', error);
    membersContainer.innerHTML = '<div class="empty">تعذر تحميل أعضاء الشبكة حاليًا. حدّث الصفحة وحاول مرة أخرى.</div>';
  });
}

function updateOwnStatus() {
  if (!currentUser || !profileSaved || document.visibilityState !== 'visible') return;
  updateDoc(profileRef(), {
    lastSeen: serverTimestamp(),
    updatedAt: serverTimestamp()
  }).catch(error => console.warn('NETWORK PRESENCE HEARTBEAT FAILED:', error));
}

function startHeartbeat() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  updateOwnStatus();
  heartbeatTimer = setInterval(updateOwnStatus, 30000);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') updateOwnStatus();
});

// Recompute presence labels as heartbeats age, even when no new snapshot arrives.
setInterval(() => {
  if (currentUser && latestMemberDocuments.length) renderMembers(latestMemberDocuments);
}, 15000);

hideButton.addEventListener('click', async () => {
  if (!currentUser || !profileSaved) return;
  hideButton.disabled = true;
  try {
    await updateDoc(profileRef(), {
      discoverable: false,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    discoverableInput.checked = false;
    hideButton.hidden = true;
    statusLabel.textContent = 'ملفك مخفي عن الأعضاء';
    profileMessage.textContent = 'تم إيقاف ظهور ملفك للأعضاء. تقدر ترجع تفعّله في أي وقت.';
  } catch (error) {
    console.error('NETWORK HIDE PROFILE ERROR:', error);
    profileMessage.textContent = 'تعذر إيقاف الظهور. حاول مرة أخرى.';
  } finally {
    hideButton.disabled = false;
  }
});

profileForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentUser) return;

  const displayName = displayNameInput.value.trim();
  const bio = bioInput.value.trim();
  if (displayName.length < 2 || displayName.length > 60) {
    profileMessage.textContent = 'اكتب اسمًا من حرفين إلى 60 حرفًا.';
    return;
  }
  if (bio.length > 240) {
    profileMessage.textContent = 'النبذة لا يمكن أن تزيد عن 240 حرفًا.';
    return;
  }

  saveButton.disabled = true;
  profileMessage.textContent = 'جاري حفظ إعداداتك...';
  try {
    const ref = profileRef();
    const existing = await getDoc(ref);
    const profile = {
      displayName,
      bio,
      discoverable: discoverableInput.checked,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    if (existing.exists()) {
      await updateDoc(ref, profile);
    } else {
      await setDoc(ref, { ...profile, createdAt: serverTimestamp() });
    }

    profileSaved = true;
    hideButton.hidden = !discoverableInput.checked;
    profileMessage.textContent = discoverableInput.checked
      ? '✅ تم حفظ ملفك وأصبحت ظاهرًا لأعضاء شبكة العوامي.'
      : '✅ تم حفظ ملفك بشكل خاص. لن يظهر اسمك للأعضاء.';
    statusLabel.textContent = discoverableInput.checked
      ? 'ملفك ظاهر للأعضاء المسجلين'
      : 'ملفك محفوظ بشكل خاص';
    startHeartbeat();
  } catch (error) {
    console.error('NETWORK PROFILE SAVE ERROR:', error);
    profileMessage.textContent = 'تعذر حفظ الملف. تأكد من اتصال الإنترنت ثم حاول مرة أخرى.';
  } finally {
    saveButton.disabled = false;
  }
});

async function loadOwnProfile(user) {
  const snapshot = await getDoc(profileRef(user.uid));
  if (!snapshot.exists()) {
    statusLabel.textContent = 'أنت لم تنضم إلى الشبكة بعد';
    return;
  }

  const profile = snapshot.data() || {};
  displayNameInput.value = String(profile.displayName || '');
  bioInput.value = String(profile.bio || '');
  discoverableInput.checked = profile.discoverable === true;
  profileSaved = true;
  hideButton.hidden = !discoverableInput.checked;
  statusLabel.textContent = discoverableInput.checked
    ? 'ملفك ظاهر للأعضاء المسجلين'
    : 'ملفك محفوظ بشكل خاص';
  startHeartbeat();
}

onAuthStateChanged(auth, async user => {
  if (!user) {
    location.replace(`/login?redirect=${encodeURIComponent('/network')}`);
    return;
  }

  currentUser = user;
  statusLabel.textContent = 'تم تسجيل الدخول إلى شبكة العوامي';
  watchMembers();

  try {
    await loadOwnProfile(user);
  } catch (error) {
    console.error('NETWORK PROFILE LOAD ERROR:', error);
    statusLabel.textContent = 'تعذر قراءة إعدادات الشبكة. حاول تحديث الصفحة.';
  }
});
