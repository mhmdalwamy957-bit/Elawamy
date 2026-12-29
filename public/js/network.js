import {
  auth, db, onAuthStateChanged, collection, doc, getDoc, setDoc, updateDoc, deleteDoc,
  query, where, limit, onSnapshot, serverTimestamp, getDocs, Timestamp
} from './firebase.js';
import {
  filterNetworkMembers,
  isNetworkMemberOnline,
  networkPresenceLabel,
  escapeNetworkText
} from './network-core.js';

const API_BASE = 'https://elawamy-file-server.vercel.app';
const profileForm = document.getElementById('networkProfileForm');
const storiesContainer = document.getElementById('networkStoriesList');
const storiesCount = document.getElementById('networkStoriesCount');
const storiesStatus = document.getElementById('networkStoriesStatus');
const addStoryButton = document.getElementById('addNetworkStory');
const addStoryLabel = document.getElementById('addNetworkStoryLabel');
const storyComposer = document.getElementById('networkStoryComposer');
const storyForm = document.getElementById('networkStoryForm');
const storyTextInput = document.getElementById('networkStoryText');
const storyTextCount = document.getElementById('networkStoryTextCount');
const storyDurationUnit = document.getElementById('networkStoryDurationUnit');
const storyDurationValue = document.getElementById('networkStoryDurationValue');
const storyDurationHint = document.getElementById('networkStoryDurationHint');
const storyExpiryPreview = document.getElementById('networkStoryExpiryPreview');
const storyBackgroundInput = document.getElementById('networkStoryBackground');
const storyMessage = document.getElementById('networkStoryMessage');
const publishStoryButton = document.getElementById('publishNetworkStory');
const storyViewer = document.getElementById('networkStoryViewer');
const storyProgress = document.getElementById('networkStoryProgress');
const storyViewerAuthor = document.getElementById('networkStoryViewerAuthor');
const storyViewerExpiry = document.getElementById('networkStoryViewerExpiry');
const storyViewerContent = document.getElementById('networkStoryViewerContent');
const storyPreviousButton = document.getElementById('previousNetworkStory');
const storyNextButton = document.getElementById('nextNetworkStory');
const storyDeleteButton = document.getElementById('deleteNetworkStory');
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
let storiesUnsubscribe = null;
let latestStoryDocuments = [];
let viewingStoryGroup = [];
let viewingStoryIndex = 0;
const STORY_BACKGROUNDS = ['emerald', 'ocean', 'sunset', 'violet', 'rose', 'midnight'];
const STORY_DURATION_SETTINGS = {
  hours: { min: 1, max: 24, defaultValue: 24, hoursPerUnit: 1, hint: 'من ساعة واحدة إلى 24 ساعة.' },
  days: { min: 1, max: 30, defaultValue: 1, hoursPerUnit: 24, hint: 'من يوم واحد إلى 30 يومًا.' },
  months: { min: 1, max: 12, defaultValue: 1, hoursPerUnit: 720, hint: 'من شهر واحد إلى 12 شهرًا. الشهر الواحد محسوب 30 يومًا.' }
};


function storyTimestampMs(value) {
  if (value?.toMillis) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (Number.isFinite(Number(value?.seconds))) return Number(value.seconds) * 1000;
  return 0;
}

function storyBackground(value) {
  return STORY_BACKGROUNDS.includes(String(value || '')) ? String(value) : 'emerald';
}

function storyRemainingLabel(expiresAt, now = Date.now()) {
  const remaining = Math.max(0, storyTimestampMs(expiresAt) - now);
  if (!remaining) return 'انتهت';
  if (remaining < 60 * 60 * 1000) return 'أقل من ساعة';
  const hours = Math.ceil(remaining / 3600000);
  if (hours < 24) return 'باقي ' + hours + (hours === 1 ? ' ساعة' : ' ساعات');
  const days = Math.ceil(hours / 24);
  if (days < 30) return 'باقي ' + days + (days === 1 ? ' يوم' : ' أيام');
  const months = Math.ceil(days / 30);
  return 'باقي ' + months + (months === 1 ? ' شهر' : ' أشهر');
}

function storyDurationText(unit, value) {
  const number = Number(value);
  if (unit === 'hours') {
    if (number === 1) return 'ساعة واحدة';
    if (number === 2) return 'ساعتين';
    if (number >= 3 && number <= 10) return number + ' ساعات';
    return number + ' ساعة';
  }
  if (unit === 'days') {
    if (number === 1) return 'يوم واحد';
    if (number === 2) return 'يومين';
    if (number >= 3 && number <= 10) return number + ' أيام';
    return number + ' يومًا';
  }
  if (unit === 'months') {
    if (number === 1) return 'شهر واحد';
    if (number === 2) return 'شهرين';
    if (number >= 3 && number <= 10) return number + ' أشهر';
    return number + ' شهرًا';
  }
  return '';
}

function updateStoryDurationControls(resetValue = false) {
  if (!storyDurationUnit || !storyDurationValue) return;
  const settings = STORY_DURATION_SETTINGS[storyDurationUnit.value] || STORY_DURATION_SETTINGS.hours;
  storyDurationValue.min = String(settings.min);
  storyDurationValue.max = String(settings.max);
  if (resetValue || Number(storyDurationValue.value) < settings.min || Number(storyDurationValue.value) > settings.max) {
    storyDurationValue.value = String(settings.defaultValue);
  }
  if (storyDurationHint) storyDurationHint.textContent = settings.hint;
  updateStoryExpiryPreview();
}

function updateStoryExpiryPreview() {
  if (!storyDurationUnit || !storyDurationValue || !storyExpiryPreview) return;
  const settings = STORY_DURATION_SETTINGS[storyDurationUnit.value] || STORY_DURATION_SETTINGS.hours;
  const value = Number(storyDurationValue.value);
  if (!Number.isSafeInteger(value) || value < settings.min || value > settings.max) {
    storyExpiryPreview.textContent = 'أدخل عددًا صحيحًا ضمن النطاق المحدد.';
    return;
  }
  const hours = value * settings.hoursPerUnit;
  const days = hours / 24;
  storyExpiryPreview.textContent = 'ستنتهي الحالة بعد ' + (
    storyDurationUnit.value === 'hours'
      ? storyDurationText('hours', value)
      : storyDurationUnit.value === 'days'
        ? storyDurationText('days', value)
        : storyDurationText('months', value)
  ) + ' من وقت النشر' + (storyDurationUnit.value === 'months' ? ' (بإجمالي ' + days + ' يومًا).' : '.');
}

function groupedActiveStories() {
  const now = Date.now();
  const groups = new Map();
  latestStoryDocuments.forEach(item => {
    const data = item.data();
    if (storyTimestampMs(data.expiresAt) <= now || data.status !== 'active') return;
    const authorId = String(data.authorId || '');
    if (!authorId) return;
    if (!groups.has(authorId)) groups.set(authorId, []);
    groups.get(authorId).push({ id: item.id, ...data });
  });
  return [...groups.entries()].map(([authorId, stories]) => ({
    authorId,
    stories: stories.sort((a, b) => storyTimestampMs(a.createdAt) - storyTimestampMs(b.createdAt)),
    latest: stories.reduce((best, item) => storyTimestampMs(item.createdAt) >= storyTimestampMs(best.createdAt) ? item : best)
  })).sort((a, b) => {
    if (a.authorId === currentUser?.uid) return -1;
    if (b.authorId === currentUser?.uid) return 1;
    return storyTimestampMs(b.latest.createdAt) - storyTimestampMs(a.latest.createdAt);
  });
}

function renderStories() {
  if (!storiesContainer) return;
  const groups = groupedActiveStories();
  const total = groups.reduce((sum, group) => sum + group.stories.length, 0);
  if (storiesCount) storiesCount.textContent = total + ' حالة نشطة';
  const canPublish = Boolean(currentUser && profileSaved && discoverableInput?.checked);
  if (addStoryButton) addStoryButton.disabled = !canPublish;
  if (addStoryLabel) addStoryLabel.textContent = canPublish ? 'أضف حالة جديدة' : 'فعّل ظهور ملفك أولًا';
  if (storiesStatus) storiesStatus.textContent = canPublish
    ? 'لديك حتى 10 حالات نشطة. اختر مدة كل حالة بنفسك.'
    : 'نشر الحالات متاح بعد حفظ ملفك وتفعيل ظهورك في الشبكة.';
  if (!groups.length) {
    storiesContainer.innerHTML = '<div class="network-stories-empty">لا توجد حالات نشطة الآن. كن أول من يشارك حالة مع شبكة العوامي.</div>';
    return;
  }
  const now = Date.now();
  storiesContainer.innerHTML = groups.map(group => {
    const latest = group.latest;
    const name = latest.authorName || (group.authorId === currentUser?.uid ? 'قصتك' : 'عضو في العوامي');
    const initial = String(name).trim().slice(0, 1) || 'ع';
    const theme = storyBackground(latest.background);
    const preview = String(latest.text || '').slice(0, 68);
    const ownLabel = group.authorId === currentUser?.uid ? 'قصتك' : name;
    return `
      <button class="network-story-card" type="button" data-story-author="${escapeNetworkText(group.authorId)}">
        <span class="network-story-ring" data-background="${theme}">
          <span class="network-story-avatar">${escapeNetworkText(initial)}</span>
          <span class="network-story-count">${group.stories.length}</span>
        </span>
        <strong>${escapeNetworkText(ownLabel)}</strong>
        <span class="network-story-card-preview">${escapeNetworkText(preview)}</span>
        <small>${escapeNetworkText(storyRemainingLabel(latest.expiresAt, now))}</small>
      </button>`;
  }).join('');
}

function watchNetworkStories() {
  if (storiesUnsubscribe) storiesUnsubscribe();
  const activeStoriesQuery = query(
    collection(db, 'networkStories'),
    where('expiresAt', '>', Timestamp.now()),
    limit(300)
  );
  storiesUnsubscribe = onSnapshot(activeStoriesQuery, snapshot => {
    latestStoryDocuments = snapshot.docs;
    renderStories();
    if (viewingStoryGroup.length) refreshStoryViewer();
  }, error => {
    console.error('NETWORK STORIES READ ERROR:', error);
    if (storiesStatus) storiesStatus.textContent = 'تعذر تحميل الحالات الآن. حاول تحديث الصفحة.';
    storiesContainer.innerHTML = '<div class="network-stories-empty">تعذر تحميل الحالات. حاول مرة أخرى.</div>';
  });
}

async function deleteOwnActiveStories(uid = currentUser?.uid) {
  if (!uid) return 0;
  // Query by author alone; filter active records locally to avoid a new composite index.
  const activeOwnStoriesQuery = query(
    collection(db, 'networkStories'),
    where('authorId', '==', uid),
    limit(1000)
  );
  const snapshot = await getDocs(activeOwnStoriesQuery);
  const activeOwnStories = snapshot.docs.filter(item => storyTimestampMs(item.data()?.expiresAt) > Date.now());
  await Promise.all(activeOwnStories.map(item => deleteDoc(item.ref)));
  return activeOwnStories.length;
}

function renderStoryViewer() {
  const story = viewingStoryGroup[viewingStoryIndex];
  if (!story || storyTimestampMs(story.expiresAt) <= Date.now()) {
    if (storyViewer?.open) storyViewer.close();
    viewingStoryGroup = [];
    return;
  }
  const name = story.authorName || 'عضو في العوامي';
  if (storyViewerAuthor) storyViewerAuthor.textContent = name;
  if (storyViewerExpiry) storyViewerExpiry.textContent = storyRemainingLabel(story.expiresAt);
  if (storyViewerContent) {
    storyViewerContent.dataset.background = storyBackground(story.background);
    storyViewerContent.textContent = String(story.text || '');
  }
  if (storyProgress) {
    storyProgress.innerHTML = viewingStoryGroup.map((item, index) => `
      <span class="network-story-progress-track"><span class="network-story-progress-fill ${index <= viewingStoryIndex ? 'done' : ''}"></span></span>
    `).join('');
  }
  if (storyPreviousButton) storyPreviousButton.disabled = viewingStoryIndex <= 0;
  if (storyNextButton) storyNextButton.disabled = viewingStoryIndex >= viewingStoryGroup.length - 1;
  if (storyDeleteButton) storyDeleteButton.hidden = story.authorId !== currentUser?.uid;
}

function refreshStoryViewer() {
  if (!viewingStoryGroup.length) return;
  const ids = viewingStoryGroup.map(story => story.id);
  const refreshed = latestStoryDocuments
    .filter(item => ids.includes(item.id) && storyTimestampMs(item.data()?.expiresAt) > Date.now())
    .map(item => ({ id: item.id, ...item.data() }));
  if (!refreshed.length) {
    if (storyViewer?.open) storyViewer.close();
    viewingStoryGroup = [];
    return;
  }
  viewingStoryGroup = refreshed.sort((a, b) => storyTimestampMs(a.createdAt) - storyTimestampMs(b.createdAt));
  viewingStoryIndex = Math.min(viewingStoryIndex, viewingStoryGroup.length - 1);
  renderStoryViewer();
}

function openStoryGroup(authorId) {
  const group = groupedActiveStories().find(item => item.authorId === authorId);
  if (!group || !storyViewer) return;
  viewingStoryGroup = group.stories;
  viewingStoryIndex = 0;
  renderStoryViewer();
  if (!storyViewer.open) storyViewer.showModal();
}

addStoryButton?.addEventListener('click', () => {
  if (!currentUser) return;
  if (!profileSaved || !discoverableInput?.checked) {
    if (profileMessage) profileMessage.textContent = 'احفظ ملفك وفعّل ظهورك في الشبكة أولًا لنشر الحالات.';
    settingsPanel?.removeAttribute('hidden');
    settingsToggle?.setAttribute('aria-expanded', 'true');
    settingsToggle?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (storyMessage) storyMessage.textContent = '';
  if (storyForm) storyForm.reset();
  if (storyDurationUnit) storyDurationUnit.value = 'hours';
  if (storyDurationValue) storyDurationValue.value = '24';
  if (storyTextCount) storyTextCount.textContent = '0 / 500';
  updateStoryDurationControls();
  storyComposer?.showModal();
  storyTextInput?.focus();
});

document.getElementById('closeNetworkStoryComposer')?.addEventListener('click', () => storyComposer?.close());
document.getElementById('cancelNetworkStory')?.addEventListener('click', () => storyComposer?.close());
storyDurationUnit?.addEventListener('change', () => updateStoryDurationControls(true));
storyDurationValue?.addEventListener('input', updateStoryExpiryPreview);
storyTextInput?.addEventListener('input', () => {
  if (storyTextCount) storyTextCount.textContent = storyTextInput.value.length + ' / 500';
});

storiesContainer?.addEventListener('click', event => {
  const card = event.target.closest('[data-story-author]');
  if (card?.dataset.storyAuthor) openStoryGroup(card.dataset.storyAuthor);
});
storyPreviousButton?.addEventListener('click', () => {
  if (viewingStoryIndex > 0) {
    viewingStoryIndex -= 1;
    renderStoryViewer();
  }
});
storyNextButton?.addEventListener('click', () => {
  if (viewingStoryIndex < viewingStoryGroup.length - 1) {
    viewingStoryIndex += 1;
    renderStoryViewer();
  }
});
document.getElementById('closeNetworkStoryViewer')?.addEventListener('click', () => storyViewer?.close());
storyViewer?.addEventListener('close', () => {
  viewingStoryGroup = [];
  viewingStoryIndex = 0;
});
storyDeleteButton?.addEventListener('click', async () => {
  const story = viewingStoryGroup[viewingStoryIndex];
  if (!story || story.authorId !== currentUser?.uid) return;
  storyDeleteButton.disabled = true;
  try {
    await deleteDoc(doc(db, 'networkStories', story.id));
    const next = viewingStoryGroup.filter(item => item.id !== story.id);
    viewingStoryGroup = next;
    viewingStoryIndex = Math.min(viewingStoryIndex, Math.max(0, next.length - 1));
    if (!next.length) storyViewer?.close();
    else renderStoryViewer();
  } catch (error) {
    console.error('NETWORK STORY DELETE ERROR:', error);
    if (storiesStatus) storiesStatus.textContent = 'تعذر حذف الحالة الآن. حاول مرة أخرى.';
  } finally {
    storyDeleteButton.disabled = false;
  }
});

storyForm?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentUser || !profileSaved || !discoverableInput?.checked) {
    if (storyMessage) storyMessage.textContent = 'فعّل ظهور ملفك في الشبكة أولًا.';
    return;
  }
  const text = String(storyTextInput?.value || '').trim();
  const durationUnit = storyDurationUnit?.value || 'hours';
  const durationValue = Number(storyDurationValue?.value);
  const settings = STORY_DURATION_SETTINGS[durationUnit];
  if (!text || text.length > 500) {
    if (storyMessage) storyMessage.textContent = 'اكتب حالة من حرف واحد إلى 500 حرف.';
    return;
  }
  if (!settings || !Number.isSafeInteger(durationValue) || durationValue < settings.min || durationValue > settings.max) {
    if (storyMessage) storyMessage.textContent = 'اختر مدة صحيحة ضمن النطاق الموضح.';
    return;
  }
  publishStoryButton.disabled = true;
  storyMessage.textContent = 'جاري نشر الحالة...';
  try {
    const token = await currentUser.getIdToken(true);
    const response = await fetch(`${API_BASE}/api/network/stories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        text,
        durationUnit,
        durationValue,
        background: storyBackgroundInput?.value || 'emerald'
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        INVALID_NETWORK_STORY: 'محتوى الحالة أو مدتها غير صحيح.',
        NETWORK_PROFILE_NOT_PUBLIC: 'احفظ ملفك وفعّل ظهورك في شبكة العوامي قبل نشر حالة.',
        NETWORK_STORY_LIMIT: 'لديك 10 حالات نشطة. احذف حالة أو انتظر انتهاء إحداها.'
      };
      throw new Error(messages[result.error] || result.message || 'تعذر نشر الحالة.');
    }
    storyComposer?.close();
    storyTextInput.value = '';
    storyMessage.textContent = '';
    if (storiesStatus) storiesStatus.textContent = 'تم نشر حالتك. ستختفي تلقائيًا عند انتهاء المدة التي اخترتها.';
  } catch (error) {
    console.error('NETWORK STORY PUBLISH ERROR:', error);
    if (storyMessage) storyMessage.textContent = error?.message || 'تعذر نشر الحالة. حاول مرة أخرى.';
  } finally {
    publishStoryButton.disabled = false;
  }
});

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
  if (currentUser) renderStories();
  if (storyViewer?.open) refreshStoryViewer();
}, 15000);

hideButton.addEventListener('click', async () => {
  if (!currentUser || !profileSaved) return;
  hideButton.disabled = true;
  try {
    const deletedStories = await deleteOwnActiveStories();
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
    renderStories();
    statusLabel.textContent = 'ملفك مخفي عن الأعضاء';
    profileMessage.textContent = 'تم إيقاف ظهور ملفك وحذف ' + deletedStories + ' حالة نشطة. تقدر ترجع تفعّله في أي وقت.';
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
    let removedStories = 0;
    if (!discoverableInput.checked) {
      removedStories = await deleteOwnActiveStories();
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
    renderStories();
    hideButton.hidden = !discoverableInput.checked;
    profileMessage.textContent = discoverableInput.checked
      ? '✅ تم حفظ ملفك وأصبحت ظاهرًا لأعضاء شبكة العوامي.'
      : '✅ تم حفظ ملفك بشكل خاص. تم حذف ' + removedStories + ' حالة نشطة ولن يظهر اسمك للأعضاء.';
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
    renderStories();
    await loadOwnMapSettings(user);
    return;
  }

  const profile = snapshot.data() || {};
  displayNameInput.value = String(profile.displayName || '');
  bioInput.value = String(profile.bio || '');
  discoverableInput.checked = profile.discoverable === true;
  profileSaved = true;
  renderStories();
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
    if (storiesUnsubscribe) storiesUnsubscribe();
    latestStoryDocuments = [];
    location.replace('/login?redirect=' + encodeURIComponent('/network'));
    return;
  }

  currentUser = user;
  statusLabel.textContent = 'تم تسجيل الدخول إلى شبكة العوامي';
  watchMembers();
  watchMapLocations();
  watchNetworkStories();

  try {
    await loadOwnProfile(user);
  } catch (error) {
    console.error('NETWORK PROFILE LOAD ERROR:', error);
    statusLabel.textContent = 'تعذر قراءة إعدادات الشبكة. حاول تحديث الصفحة.';
  }
});
