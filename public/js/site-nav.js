import { auth, onAuthStateChanged, getIdTokenResult } from './firebase.js';
import { connectNetworkRealtime } from './network-realtime.js';

let globalRealtimeClient = null;
let globalRealtimeUid = '';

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
