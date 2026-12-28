import {
  auth, db, onAuthStateChanged, collection, doc, getDoc, setDoc, updateDoc, deleteDoc,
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
const mapContainer = document.getElementById('networkWorldMap');
const mapCount = document.getElementById('networkMapCount');
const mapConsentInput = document.getElementById('networkMapConsent');
const shareMapButton = document.getElementById('shareApproximateLocation');
const hideMapButton = document.getElementById('hideMapLocation');
const mapMessage = document.getElementById('networkMapMessage');

settingsToggle?.addEventListener('click', () => {
  const isOpen = settingsToggle.getAttribute('aria-expanded') === 'true';
  settingsToggle.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
  settingsToggle.textContent = isOpen ? '⚙️ إعدادات الشبكة' : '✕ إغلاق الإعدادات';
  if (settingsPanel) settingsPanel.hidden = isOpen;
  if (!isOpen) settingsPanel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});


let currentUser = null;
let profileSaved = false;
let membersUnsubscribe = null;
let latestMemberDocuments = [];
let activeMemberFilter = 'all';
let mapInstance = null;
let mapMarkersLayer = null;
let mapLocationsUnsubscribe = null;
function mapLocationRef(uid = currentUser?.uid) {
  return doc(db, 'networkMapLocations', uid);
}
function profileRef(uid = currentUser?.uid) {
  return doc(db, 'networkMembers', uid);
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


function ensureWorldMap() {
  if (!mapContainer || mapInstance) return;
  if (!window.L) {
    if (mapMessage) {
      mapMessage.textContent = 'تعذر تحميل الخريطة. تأكد من اتصال الإنترنت ثم حدّث الصفحة.';
      mapMessage.dataset.state = 'error';
    }
    return;
  }
  mapInstance = window.L.map(mapContainer, { scrollWheelZoom: false }).setView([20, 0], 2);
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 8,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(mapInstance);
  mapMarkersLayer = window.L.layerGroup().addTo(mapInstance);
  window.setTimeout(() => mapInstance?.invalidateSize(), 150);
}

function renderMapLocations(snapshot) {
  if (!mapMarkersLayer || !window.L) return;
  mapMarkersLayer.clearLayers();
  const bounds = [];
  let count = 0;

  snapshot.docs.forEach(locationDocument => {
    const data = locationDocument.data() || {};
    if (data.mapVisible !== true || !Number.isInteger(data.lat10) || !Number.isInteger(data.lng10)) return;
    if (data.lat10 < -900 || data.lat10 > 900 || data.lng10 < -1800 || data.lng10 > 1800) return;

    const point = [data.lat10 / 10, data.lng10 / 10];
    const marker = window.L.circleMarker(point, {
      radius: 8,
      weight: 2,
      color: '#087d70',
      fillColor: '#15947f',
      fillOpacity: 0.72
    });
    const popup = document.createElement('div');
    popup.className = 'network-map-popup';
    const title = document.createElement('strong');
    title.textContent = locationDocument.id === currentUser?.uid
      ? 'أنت — منطقتك التقريبية'
      : 'عضو يشارك منطقة تقريبية';
    popup.appendChild(title);

    if (locationDocument.id !== currentUser?.uid) {
      const link = document.createElement('a');
      link.href = '/messages?seller=' + encodeURIComponent(locationDocument.id);
      link.textContent = 'ابدأ محادثة';
      popup.appendChild(link);
    }

    marker.bindPopup(popup).addTo(mapMarkersLayer);
    bounds.push(point);
    count += 1;
  });

  if (mapCount) mapCount.textContent = count + ' موقع ظاهر';
  if (count === 1) mapInstance.setView(bounds[0], 3);
  else if (count > 1) mapInstance.fitBounds(bounds, { padding: [24, 24], maxZoom: 5 });
  if (mapMessage && count === 0) {
    mapMessage.textContent = 'لا توجد مواقع مشاركة حاليًا. لن يظهر أي عضو هنا دون موافقته.';
    mapMessage.dataset.state = '';
  }
}

function watchMapLocations() {
  if (!mapContainer) return;
  ensureWorldMap();
  if (mapLocationsUnsubscribe) mapLocationsUnsubscribe();
  const mapQuery = query(
    collection(db, 'networkMapLocations'),
    where('mapVisible', '==', true),
    limit(100)
  );
  mapLocationsUnsubscribe = onSnapshot(mapQuery, renderMapLocations, error => {
    console.error('NETWORK MAP READ ERROR:', error);
    if (mapMessage) {
      mapMessage.textContent = 'تعذر تحميل المواقع المشاركة. حدّث الصفحة وحاول مرة أخرى.';
      mapMessage.dataset.state = 'error';
    }
  });
}

async function loadOwnMapSettings(user) {
  if (!mapConsentInput) return;
  const snapshot = await getDoc(mapLocationRef(user.uid));
  const active = snapshot.exists() && snapshot.data()?.mapVisible === true;
  mapConsentInput.checked = active;
  if (hideMapButton) hideMapButton.hidden = !active;
  if (mapMessage) {
    mapMessage.textContent = active
      ? 'موقعك التقريبي ظاهر للأعضاء. يمكنك إخفاؤه وحذفه في أي وقت.'
      : 'الموقع غير مشارك.';
    mapMessage.dataset.state = active ? 'success' : '';
  }
}

mapConsentInput?.addEventListener('change', async () => {
  if (mapConsentInput.checked || !currentUser || !hideMapButton || hideMapButton.hidden) return;
  hideMapButton.disabled = true;
  try {
    await deleteDoc(mapLocationRef());
    hideMapButton.hidden = true;
    if (mapMessage) {
      mapMessage.textContent = 'ألغيت الموافقة وتم حذف موقعك من الخريطة.';
      mapMessage.dataset.state = 'success';
    }
  } catch (error) {
    console.error('NETWORK MAP CONSENT REVOKE ERROR:', error);
    mapConsentInput.checked = true;
    if (mapMessage) {
      mapMessage.textContent = 'تعذر إيقاف المشاركة الآن. حاول مرة أخرى.';
      mapMessage.dataset.state = 'error';
    }
  } finally {
    hideMapButton.disabled = false;
  }
});

shareMapButton?.addEventListener('click', () => {
  if (!currentUser) return;
  if (!mapConsentInput?.checked) {
    if (mapMessage) {
      mapMessage.textContent = 'فعّل الموافقة أولًا قبل طلب موقعك.';
      mapMessage.dataset.state = 'error';
    }
    return;
  }
  if (!profileSaved || !discoverableInput?.checked) {
    if (mapMessage) {
      mapMessage.textContent = 'فعّل ظهور ملفك في الشبكة أولًا، ثم يمكنك مشاركة المنطقة التقريبية بشكل منفصل.';
      mapMessage.dataset.state = 'error';
    }
    return;
  }
  if (!navigator.geolocation?.getCurrentPosition) {
    if (mapMessage) {
      mapMessage.textContent = 'المتصفح لا يتيح تحديد الموقع. يمكنك استخدام الشبكة دون مشاركة موقعك.';
      mapMessage.dataset.state = 'error';
    }
    return;
  }

  shareMapButton.disabled = true;
  if (mapMessage) {
    mapMessage.textContent = 'بعد موافقتك، يطلب المتصفح موقع الجهاز الآن لتقريبه قبل الحفظ.';
    mapMessage.dataset.state = '';
  }

  navigator.geolocation.getCurrentPosition(async position => {
    try {
      const lat10 = Math.round(Number(position.coords.latitude) * 10);
      const lng10 = Math.round(Number(position.coords.longitude) * 10);
      if (!Number.isInteger(lat10) || !Number.isInteger(lng10)
        || lat10 < -900 || lat10 > 900 || lng10 < -1800 || lng10 > 1800) {
        throw new Error('LOCATION_COORDINATES_INVALID');
      }
      await setDoc(mapLocationRef(), {
        lat10,
        lng10,
        mapVisible: true,
        updatedAt: serverTimestamp()
      });
      if (hideMapButton) hideMapButton.hidden = false;
      if (mapMessage) {
        mapMessage.textContent = 'تم نشر منطقتك التقريبية فقط. الإحداثيات الدقيقة لم تُحفظ.';
        mapMessage.dataset.state = 'success';
      }
    } catch (error) {
      console.error('NETWORK MAP SAVE ERROR:', error);
      if (mapMessage) {
        mapMessage.textContent = 'تعذر حفظ المشاركة. حاول مرة أخرى.';
        mapMessage.dataset.state = 'error';
      }
    } finally {
      shareMapButton.disabled = false;
    }
  }, error => {
    console.warn('NETWORK MAP LOCATION PERMISSION:', error?.code);
    if (mapMessage) {
      mapMessage.textContent = error?.code === 1
        ? 'لم تسمح بمشاركة الموقع. تظل الخريطة مخفية عنك وعن الآخرين.'
        : 'تعذر تحديد موقعك. حاول مرة أخرى أو استمر دون مشاركة موقعك.';
      mapMessage.dataset.state = 'error';
    }
    shareMapButton.disabled = false;
  }, {
    enableHighAccuracy: false,
    maximumAge: 300000,
    timeout: 15000
  });
});

hideMapButton?.addEventListener('click', async () => {
  if (!currentUser) return;
  hideMapButton.disabled = true;
  try {
    await deleteDoc(mapLocationRef());
    if (mapConsentInput) mapConsentInput.checked = false;
    hideMapButton.hidden = true;
    if (mapMessage) {
      mapMessage.textContent = 'تم إيقاف مشاركة موقعك وحذف بياناته من الخريطة.';
      mapMessage.dataset.state = 'success';
    }
  } catch (error) {
    console.error('NETWORK MAP DELETE ERROR:', error);
    if (mapMessage) {
      mapMessage.textContent = 'تعذر حذف الموقع. حاول مرة أخرى.';
      mapMessage.dataset.state = 'error';
    }
  } finally {
    hideMapButton.disabled = false;
  }
});

// Refresh local presence labels as the server timestamps age.
setInterval(() => {
  if (currentUser && latestMemberDocuments.length) renderMembers(latestMemberDocuments);
}, 15000);

hideButton.addEventListener('click', async () => {
  if (!currentUser || !profileSaved) return;
  hideButton.disabled = true;
  try {
    await deleteDoc(mapLocationRef());
    await updateDoc(profileRef(), {
      discoverable: false,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    discoverableInput.checked = false;
    if (mapConsentInput) mapConsentInput.checked = false;
    if (hideMapButton) hideMapButton.hidden = true;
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
    if (!discoverableInput.checked) {
      await deleteDoc(mapLocationRef());
      if (mapConsentInput) mapConsentInput.checked = false;
      if (hideMapButton) hideMapButton.hidden = true;
    }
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
    await loadOwnMapSettings(user);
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
  await loadOwnMapSettings(user);
}

onAuthStateChanged(auth, async user => {
  if (!user) {
    currentUser = null;
    profileSaved = false;
    if (membersUnsubscribe) membersUnsubscribe();
    if (mapLocationsUnsubscribe) mapLocationsUnsubscribe();
    location.replace('/login?redirect=' + encodeURIComponent('/network'));
    return;
  }

  currentUser = user;
  statusLabel.textContent = 'تم تسجيل الدخول إلى شبكة العوامي';
  watchMembers();
  watchMapLocations();

  try {
    await loadOwnProfile(user);
  } catch (error) {
    console.error('NETWORK PROFILE LOAD ERROR:', error);
    statusLabel.textContent = 'تعذر قراءة إعدادات الشبكة. حاول تحديث الصفحة.';
  }
});
