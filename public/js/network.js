import {
  auth, db, onAuthStateChanged, collection, doc, getDoc, setDoc, updateDoc, getIdToken,
  query, where, limit, onSnapshot, serverTimestamp
} from './firebase.js';
import {
  filterNetworkMembers,
  isNetworkMemberOnline,
  networkPresenceLabel,
  escapeNetworkText
} from './network-core.js';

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
const memberSearchInput = document.getElementById('networkMemberSearch');
const resultCount = document.getElementById('networkResultCount');
const filterButtons = [...document.querySelectorAll('[data-network-filter]')];
const shareButton = document.getElementById('shareNetworkInvite');
const shareMessage = document.getElementById('networkShareMessage');
const settingsToggle = document.getElementById('toggleNetworkSettings');
const settingsPanel = document.getElementById('networkSettingsPanel');
const locationConsent = document.getElementById('networkLocationConsent');
const shareLocationButton = document.getElementById('shareCurrentLocation');
const stopLocationButton = document.getElementById('stopLocationSharing');
const locationStatus = document.getElementById('networkLocationStatus');
const worldMapElement = document.getElementById('networkWorldMap');
const mapCount = document.getElementById('networkMapCount');
const NETWORK_API = 'https://elawamy-file-server.vercel.app';

settingsToggle?.addEventListener('click', () => {
  const isOpen = settingsToggle.getAttribute('aria-expanded') === 'true';
  settingsToggle.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
  settingsToggle.textContent = isOpen ? '⚙️ إعدادات الشبكة' : '✕ إغلاق الإعدادات';
  if (settingsPanel) settingsPanel.hidden = isOpen;
  if (!isOpen) settingsPanel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});


let currentUser = null;
let profileSaved = false;
let heartbeatTimer = null;
let membersUnsubscribe = null;
let latestMemberDocuments = [];
let activeMemberFilter = 'all';
let locationsUnsubscribe = null;
let worldMap = null;
let worldMarkers = null;

function profileRef(uid = currentUser?.uid) {
  return doc(db, 'networkMembers', uid);
}

function stopHeartbeat() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = null;
}

function renderMembers(documents) {
  const members = documents
    .filter(item => item.id !== currentUser?.uid)
    .map(item => ({ id: item.id, ...item.data() }));
  const now = Date.now();
  const onlineTotal = members.filter(member => isNetworkMemberOnline(member, now)).length;
  const visibleMembers = filterNetworkMembers(members, {
    search: memberSearchInput?.value || '',
    onlineOnly: activeMemberFilter === 'online',
    now
  });

  memberCount.textContent = String(members.length);
  onlineCount.textContent = String(onlineTotal);
  if (resultCount) resultCount.textContent = 'عرض ' + visibleMembers.length + ' من ' + members.length + ' عضو';

  if (!members.length) {
    membersContainer.innerHTML = '<div class="empty">لسه مفيش أعضاء ظاهرين غيرك. ادعُ أصحابك للانضمام إلى الشبكة.</div>';
    return;
  }

  if (!visibleMembers.length) {
    membersContainer.innerHTML = '<div class="empty">مفيش أعضاء مطابقين للبحث أو الفلتر الحالي. جرّب كلمة تانية أو اعرض كل الأعضاء.</div>';
    return;
  }

  membersContainer.innerHTML = visibleMembers.map(member => {
    const online = isNetworkMemberOnline(member, now);
    const initial = String(member.displayName || 'ع').trim().slice(0, 1) || 'ع';
    return `
      <article class="network-member">
        <div class="network-member-top">
          <div class="network-avatar" aria-hidden="true">${escapeNetworkText(initial)}</div>
          <div>
            <h3 class="network-member-name">${escapeNetworkText(member.displayName || 'عضو في العوامي')}</h3>
            <span class="network-presence">
              <span class="network-dot ${online ? 'online' : ''}" aria-hidden="true"></span>
              ${escapeNetworkText(networkPresenceLabel(member, now))}
            </span>
          </div>
        </div>
        <p class="network-member-bio">${escapeNetworkText(member.bio || 'عضو في شبكة العوامي العالمية.')}</p>
        <a class="network-message-link" href="/messages?seller=${encodeURIComponent(member.id)}">ابدأ محادثة</a>
      </article>`;
  }).join('');
}

async function networkLocationRequest(path, method = 'GET', payload = null) {
  if (!currentUser) throw new Error('AUTH_REQUIRED');
  const token = await getIdToken(currentUser);
  const response = await fetch(NETWORK_API + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(payload ? { 'Content-Type': 'application/json' } : {})
    },
    ...(payload ? { body: JSON.stringify(payload) } : {})
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(data.message || data.error || 'NETWORK_LOCATION_REQUEST_FAILED');
  return data;
}

function initializeWorldMap() {
  if (!worldMapElement || worldMap) return worldMap;
  if (!window.L) {
    worldMapElement.innerHTML = '<p class="empty">تعذر تحميل الخريطة. تحقق من اتصال الإنترنت ثم حدّث الصفحة.</p>';
    return null;
  }
  worldMap = window.L.map(worldMapElement, { scrollWheelZoom: false }).setView([23, 10], 2);
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 17,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(worldMap);
  worldMarkers = window.L.layerGroup().addTo(worldMap);
  return worldMap;
}

function renderWorldLocations(snapshot) {
  const map = initializeWorldMap();
  if (!map || !worldMarkers) return;
  worldMarkers.clearLayers();
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let count = 0;
  snapshot.docs.forEach(item => {
    const data = item.data() || {};
    const updated = data.updatedAt?.toMillis?.() || 0;
    const lat = Number(data.latitude);
    const lng = Number(data.longitude);
    if (!data.consented || !data.discoverable || !updated || updated < cutoff
      || !Number.isFinite(lat) || !Number.isFinite(lng)
      || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
    const name = escapeNetworkText(data.displayName || 'عضو في العوامي');
    const marker = window.L.marker([lat, lng]).bindPopup(
      '<strong>' + name + '</strong><br><small>مكان تقريبي بموافقة العضو</small>'
    );
    marker.addTo(worldMarkers);
    count += 1;
  });
  if (mapCount) mapCount.textContent = 'عدد الأعضاء الذين شاركوا مكانًا تقريبيًا: ' + count;
}

function watchWorldLocations() {
  if (locationsUnsubscribe) locationsUnsubscribe();
  const locationsQuery = query(
    collection(db, 'networkLocations'),
    where('consented', '==', true),
    where('discoverable', '==', true),
    limit(100)
  );
  locationsUnsubscribe = onSnapshot(locationsQuery, renderWorldLocations, error => {
    console.error('NETWORK MAP LOCATIONS ERROR:', error);
    if (mapCount) mapCount.textContent = 'تعذر تحميل أماكن الأعضاء حاليًا.';
  });
}

async function loadOwnLocationSetting() {
  try {
    const state = await networkLocationRequest('/api/network/location/me');
    locationConsent.checked = state.shared === true;
    stopLocationButton.hidden = !state.shared;
  } catch (error) {
    console.warn('NETWORK LOCATION STATUS NOT AVAILABLE:', error.message || error);
  }
}

shareLocationButton?.addEventListener('click', async () => {
  if (!currentUser) return;
  if (!locationConsent?.checked) {
    locationStatus.textContent = 'فعّل مربع الموافقة أولًا، ثم اضغط مشاركة موقعي.';
    return;
  }
  if (!navigator.geolocation) {
    locationStatus.textContent = 'المتصفح لا يدعم تحديد الموقع.';
    return;
  }
  shareLocationButton.disabled = true;
  locationStatus.textContent = 'بانتظار إذن تحديد الموقع من جهازك...';
  try {
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 15000,
        maximumAge: 300000
      });
    });
    const result = await networkLocationRequest('/api/network/location', 'POST', {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude
    });
    stopLocationButton.hidden = false;
    locationStatus.textContent = 'تمت مشاركة المكان التقريبي فقط. ' + (result.precision || '');
  } catch (error) {
    console.error('NETWORK LOCATION SHARE ERROR:', error);
    locationStatus.textContent = error.code === 1
      ? 'لم تسمح بإذن الموقع. يمكنك تفعيله من إعدادات المتصفح.'
      : (error.message || 'تعذرت مشاركة المكان. حاول مرة أخرى.');
  } finally {
    shareLocationButton.disabled = false;
  }
});

stopLocationButton?.addEventListener('click', async () => {
  stopLocationButton.disabled = true;
  try {
    await networkLocationRequest('/api/network/location', 'DELETE');
    locationConsent.checked = false;
    stopLocationButton.hidden = true;
    locationStatus.textContent = 'تم إيقاف مشاركة موقعك وحذف النقطة المحفوظة.';
  } catch (error) {
    locationStatus.textContent = 'تعذر إيقاف المشاركة الآن. حاول مرة أخرى.';
  } finally {
    stopLocationButton.disabled = false;
  }
});

function updateFilterButtons() {
  filterButtons.forEach(button => {
    const selected = button.dataset.networkFilter === activeMemberFilter;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
  });
}

filterButtons.forEach(button => {
  button.addEventListener('click', () => {
    activeMemberFilter = button.dataset.networkFilter === 'online' ? 'online' : 'all';
    updateFilterButtons();
    renderMembers(latestMemberDocuments);
  });
});

memberSearchInput?.addEventListener('input', () => renderMembers(latestMemberDocuments));

async function copyNetworkInvite(url) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(url);
    return;
  }
  const field = document.createElement('textarea');
  field.value = url;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('COPY_NOT_AVAILABLE');
}

shareButton?.addEventListener('click', async () => {
  const url = new URL('/network', window.location.origin).toString();
  shareButton.disabled = true;
  if (shareMessage) shareMessage.textContent = 'جاري تجهيز رابط الدعوة...';
  try {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'شبكة العوامي العالمية',
          text: 'انضم إلى شبكة العوامي وتواصل مع الأعضاء من أي مكان عبر الإنترنت.',
          url
        });
        if (shareMessage) shareMessage.textContent = 'تم فتح مشاركة رابط شبكة العوامي.';
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    await copyNetworkInvite(url);
    if (shareMessage) shareMessage.textContent = 'تم نسخ رابط الدعوة. ابعته لأصحابك عشان ينضموا.';
  } catch (error) {
    console.error('NETWORK INVITE SHARE ERROR:', error);
    if (shareMessage) shareMessage.textContent = 'تعذرت مشاركة الرابط. انسخ رابط الصفحة من شريط العنوان وابعته لأصحابك.';
  } finally {
    shareButton.disabled = false;
  }
});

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
  stopHeartbeat();
  updateOwnStatus();
  heartbeatTimer = setInterval(updateOwnStatus, 30000);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') updateOwnStatus();
});

// Refresh local presence labels as the server timestamps age.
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
    try { await networkLocationRequest('/api/network/location', 'DELETE'); } catch {}
    locationConsent.checked = false;
    stopLocationButton.hidden = true;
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
  profileSaved = false;
  const snapshot = await getDoc(profileRef(user.uid));
  if (!snapshot.exists()) {
    displayNameInput.value = '';
    bioInput.value = '';
    discoverableInput.checked = false;
    hideButton.hidden = true;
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
    currentUser = null;
    profileSaved = false;
    stopHeartbeat();
    if (membersUnsubscribe) membersUnsubscribe();
    if (locationsUnsubscribe) locationsUnsubscribe();
    location.replace('/login?redirect=' + encodeURIComponent('/network'));
    return;
  }

  currentUser = user;
  statusLabel.textContent = 'تم تسجيل الدخول إلى شبكة العوامي';
  watchMembers();
  watchWorldLocations();
  initializeWorldMap();
  loadOwnLocationSetting();

  try {
    await loadOwnProfile(user);
  } catch (error) {
    console.error('NETWORK PROFILE LOAD ERROR:', error);
    statusLabel.textContent = 'تعذر قراءة إعدادات الشبكة. حاول تحديث الصفحة.';
  }
});
