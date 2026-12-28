import { auth, db, onAuthStateChanged, getIdTokenResult, doc, onSnapshot, updateDoc, serverTimestamp } from './firebase.js';
import { connectNetworkRealtime } from './network-realtime.js';

let globalRealtimeClient = null;
let globalRealtimeUid = '';
let networkProfileUnsubscribe = null;
let networkPresenceTimer = null;
let networkPresenceUid = '';
let networkPresenceVisible = false;
let lastNetworkPresenceWrite = 0;

function stopNetworkPresence() {
  if (networkProfileUnsubscribe) networkProfileUnsubscribe();
  if (networkPresenceTimer) window.clearInterval(networkPresenceTimer);
  networkProfileUnsubscribe = null;
  networkPresenceTimer = null;
  networkPresenceUid = '';
  networkPresenceVisible = false;
  lastNetworkPresenceWrite = 0;
}

function pulseNetworkPresence() {
  if (!networkPresenceVisible || !networkPresenceUid || document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - lastNetworkPresenceWrite < 25000) return;
  lastNetworkPresenceWrite = now;
  updateDoc(doc(db, 'networkMembers', networkPresenceUid), {
    lastSeen: serverTimestamp(),
    updatedAt: serverTimestamp()
  }).catch(error => {
    lastNetworkPresenceWrite = 0;
    console.warn('GLOBAL NETWORK PRESENCE UPDATE ERROR:', error);
  });
}

function syncNetworkPresence(user) {
  if (!user) {
    stopNetworkPresence();
    return;
  }
  if (networkPresenceUid === user.uid && networkProfileUnsubscribe) return;
  stopNetworkPresence();
  networkPresenceUid = user.uid;
  const profileRef = doc(db, 'networkMembers', user.uid);
  networkProfileUnsubscribe = onSnapshot(profileRef, snapshot => {
    const wasVisible = networkPresenceVisible;
    networkPresenceVisible = snapshot.exists() && snapshot.data()?.discoverable === true;
    if (networkPresenceVisible && !wasVisible) pulseNetworkPresence();
    if (!networkPresenceVisible) lastNetworkPresenceWrite = 0;
  }, error => {
    networkPresenceVisible = false;
    console.warn('GLOBAL NETWORK PROFILE WATCH ERROR:', error);
  });
  networkPresenceTimer = window.setInterval(pulseNetworkPresence, 30000);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') pulseNetworkPresence();
});

function syncGlobalRealtime(user) {
  if (!user) {
    if (globalRealtimeClient) globalRealtimeClient.close();
    globalRealtimeClient = null;
    globalRealtimeUid = '';
    return;
  }
  if (globalRealtimeClient && globalRealtimeUid === user.uid) return;
  if (globalRealtimeClient) globalRealtimeClient.close();
  globalRealtimeUid = user.uid;
  globalRealtimeClient = connectNetworkRealtime(user, {
    onStatus(status) {
      const node = document.getElementById('networkRealtimeStatus');
      if (!node) return;
      const labels = {
        connecting: 'جاري الاتصال بالخادم العالمي...',
        connected: 'متصل بالخادم العالمي ✓',
        reconnecting: 'الاتصال بالخادم متوقف مؤقتًا؛ جاري إعادة المحاولة...',
        'authentication-error': 'تعذر التحقق من اتصال حسابك بالخادم.',
        unsupported: 'المتصفح لا يدعم الاتصال اللحظي.',
        closed: 'تم إغلاق الاتصال بالخادم.'
      };
      node.textContent = labels[status] || 'حالة الاتصال: ' + status;
      node.dataset.status = status;
    },
    onPresence(count) {
      const node = document.getElementById('networkRealtimeCount');
      if (node) node.textContent = String(count);
    },
    onError(message) {
      console.warn('GLOBAL REALTIME EVENT ERROR:', message.reason || message.type);
    }
  });
}

function addLink(nav, href, text, key) {
  if (!nav || nav.querySelector(`[data-nav-key="${key}"]`)) return;
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  a.dataset.navKey = key;
  nav.appendChild(a);
}

function injectNav(user, isAdmin = false) {
  document.querySelectorAll('header nav').forEach(nav => {
    addLink(nav, '/category', 'التصنيفات', 'categories');
    addLink(nav, '/messages', 'الرسائل', 'messages');
    addLink(nav, '/offers', 'العروض', 'offers');
    addLink(nav, '/community', 'المجتمع', 'community');
    addLink(nav, '/network', '🌐 شبكة العوامي', 'network');
    addLink(nav, '/service-requests', 'طلبات الخدمات', 'requests');
    addLink(nav, '/cart', '🛒 السلة', 'cart');
    if (user) {
      addLink(nav, '/ai', '🤖 العوامي AI', 'ai');
      addLink(nav, '/favorites', 'المفضلة', 'favorites');
      addLink(nav, '/favorite-groups', 'مجموعات المفضلة', 'groups');
      addLink(nav, '/notification-settings', 'الإشعارات', 'notification-settings');
      addLink(nav, '/verification', 'توثيق الحساب', 'verification');
      addLink(nav, '/affiliate', 'التسويق بالعمولة', 'affiliate');
      addLink(nav, '/portfolio', 'معرض أعمالي', 'portfolio');
      addLink(nav, '/wallet', 'أرباحي', 'wallet');
    }
    if (isAdmin) addLink(nav, '/admin', '⚙️ الإدارة', 'admin');
  });
}

onAuthStateChanged(auth, async user => {
  syncGlobalRealtime(user);
  syncNetworkPresence(user);
  let isAdmin = false;
  if (user) {
    try {
      const token = await getIdTokenResult(user);
      isAdmin = token.claims?.admin === true;
    } catch (error) {
      console.warn('NAV ADMIN CLAIM ERROR:', error);
    }
  }
  injectNav(user, isAdmin);
});
