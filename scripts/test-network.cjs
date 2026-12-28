const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const root = path.join(__dirname, '..');
  const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
  const html = read('public/network.html');
  const pageScript = read('public/js/network.js');
  const coreSource = read('public/js/network-core.js');
  const rules = read('firestore.rules');
  const siteNav = read('public/js/site-nav.js');
  const packageJson = JSON.parse(read('package.json'));
  const ci = read('.github/workflows/ai-team-ci.yml');
  const deploy = read('.github/workflows/deploy-approved-merge.yml');

  assert.match(html, /id="networkMemberSearch"/, 'directory search input must exist');
  assert.match(html, /data-network-filter="all"/, 'all-members filter must exist');
  assert.match(html, /data-network-filter="online"/, 'online-members filter must exist');
  assert.match(html, /id="shareNetworkInvite"/, 'network invitation button must exist');
  assert.match(html, /id="networkResultCount"/, 'directory result count must exist');
  assert.match(siteNav, /addLink\(nav, '\/network', '🌐 شبكة العوامي'/, 'site navigation must expose the network');

  assert.match(pageScript, /where\('discoverable', '==', true\)/, 'directory must only query members who opted in');
  assert.match(pageScript, /limit\(100\)/, 'directory reads must remain bounded');
  assert.match(pageScript, /setInterval\(updateOwnStatus, 30000\)/, 'presence heartbeat must stay bounded');
  assert.match(pageScript, /navigator\.share/, 'mobile native sharing must be supported');
  assert.match(pageScript, /copyNetworkInvite/, 'clipboard fallback must be available');
  assert.match(pageScript, /escapeNetworkText/, 'member supplied text must be escaped before rendering');

  const start = rules.indexOf('match /networkMembers/{userId}');
  const end = rules.indexOf('match /communityPosts/{postId}', start);
  assert.ok(start >= 0 && end > start, 'network member rules must exist');
  const networkRules = rules.slice(start, end);
  assert.match(networkRules, /request\.auth\.uid == userId/, 'only the profile owner may write a network profile');
  assert.match(networkRules, /resource\.data\.discoverable == true/, 'other signed-in members may read opted-in profiles only');
  assert.doesNotMatch(networkRules, /email|phone|telephone|latitude|longitude|location/i, 'network profiles must not accept contact or precise location fields');

  const globalNetworkApi = read('server/global-network.js');
  const cppCore = read('cpp/global-network/core.cpp');
  const cppHeader = read('cpp/global-network/core.hpp');
  const cppTest = read('cpp/global-network/test.cpp');
  const callsScript = read('public/js/network-calls.js');
  assert.ok(html.includes('id="networkLocationConsent"'), 'map sharing needs a separate consent checkbox');
  assert.ok(html.includes('id="shareCurrentLocation"'), 'map sharing must require an explicit button click');
  assert.ok(html.includes('id="stopLocationSharing"'), 'members must be able to stop location sharing');
  assert.ok(html.includes('id="networkWorldMap"'), 'world map container must exist');
  assert.ok(pageScript.includes('getCurrentPosition'), 'browser location is requested only after the share button is pressed');
  assert.ok(pageScript.includes('/api/network/location'), 'location writes must use the authenticated API');
  assert.ok(pageScript.includes('/api/network/locations'), 'map reads must use the privacy-filtered API');
  assert.ok(globalNetworkApi.includes('Math.round(latitude * 10) / 10'), 'server must round latitude before storage');
  assert.ok(globalNetworkApi.includes('Math.round(longitude * 10) / 10'), 'server must round longitude before storage');
  assert.ok(globalNetworkApi.includes('profile.discoverable !== true'), 'server must require an opted-in public network profile');
  assert.ok(rules.includes("match /networkLocations/{userId}"), 'network location security rules must exist');
  assert.ok(rules.includes('allow read, create, update, delete: if false'), 'browser clients must not read or forge location documents directly');
  assert.ok(messagesHtml.includes('id="createNetworkGroupForm"'), 'group and room creation form must exist');
  assert.ok(messagesHtml.includes('id="networkGroupType"'), 'users must choose private group or public room');
  assert.ok(messagesHtml.includes('id="publicRoomList"'), 'public rooms must be discoverable');
  assert.ok(messagesScript.includes("where('memberIds', 'array-contains', user.uid)"), 'group chats must stream only for members');
  assert.ok(messagesScript.includes('memberIds: [...room.memberIds, user.uid]'), 'joining a room must add only the current member');
  assert.ok(messagesScript.includes('data-network-call-mode'), 'direct chats must expose voice and video call actions');
  assert.ok(callsScript.includes('getUserMedia'), 'calls must request microphone or camera permission on demand');
  assert.ok(callsScript.includes('RTCPeerConnection'), 'calls must use WebRTC peer connections');
  assert.ok(callsScript.includes('stun:stun.l.google.com:19302'), 'WebRTC must configure a STUN server');
  assert.ok(rules.includes('match /networkCalls/{callId}'), 'WebRTC signaling rules must exist');
  assert.ok(rules.includes('validCallConversation(request.resource.data)'), 'calls must be restricted to existing conversation participants');
  assert.ok(cppCore.includes('bool is_online'), 'C++ core must evaluate online status');
  assert.ok(cppCore.includes('coarse_coordinate'), 'C++ core must contain approximate-coordinate logic');
  assert.ok(cppCore.includes('valid_room_members'), 'C++ core must validate room membership');
  assert.ok(cppHeader.includes('namespace elawamy::network'), 'C++ core must use the ElaWamy namespace');
  assert.ok(cppTest.includes('valid_call_pair'), 'C++ tests must cover caller/callee validation');
  assert.ok(packageJson.scripts['test:cpp'].includes('test-global-network-cpp.cjs'), 'CI must compile and execute the C++ network tests');
  const messagesHtml = read('public/messages.html');
  const messagesScript = read('public/js/messages.js');
  const messagesCss = read('public/css/messages.css');
  assert.match(html, /href="\/messages"[^>]*>💬 محادثات العوامي/, 'network hub must provide a direct chat entry');
  assert.match(messagesHtml, /href="\/css\/messages\.css"/, 'messaging workspace must load its dedicated WhatsApp-style layout');
  assert.match(messagesHtml, /id="conversationSearch"/, 'chat list must support conversation search');
  assert.match(messagesHtml, /data-conversation-filter="all"/, 'all-conversations filter must exist');
  assert.match(messagesHtml, /data-conversation-filter="buyer"/, 'buyer conversation filter must exist');
  assert.match(messagesHtml, /data-conversation-filter="seller"/, 'seller conversation filter must exist');
  assert.match(messagesHtml, /data-conversation-filter="groups"/, 'group conversation filter must exist');
  assert.match(messagesHtml, /id="messageList"/, 'live chat history container must exist');
  assert.match(messagesScript, /onSnapshot\(messageQuery/, 'messages must update live through Firestore snapshots');
  assert.match(messagesScript, /onSnapshot\(buyerQuery/,'buyer conversation list must stay live');
  assert.match(messagesScript, /onSnapshot\(sellerQuery/,'seller conversation list must stay live');
  assert.match(messagesScript, /normalizeNetworkSearch\(\[\s*item\.displayName, item\.serviceName, item\.lastMessage/s, 'conversation search must include the other member name');
  assert.match(messagesScript, /message\.senderId === user\.uid/, 'message bubbles must distinguish the current sender');
  assert.match(messagesScript, /senderId: user\.uid/, 'new messages must always use the signed-in sender');
  assert.match(messagesScript, /text\.length > 3000/, 'client-side text length must respect the Firestore rule limit');
  assert.match(messagesScript, /escapeNetworkText|const esc =/, 'untrusted message and member text must be escaped');
  assert.match(messagesCss, /grid-template-columns: minmax\(300px, 360px\)/, 'desktop must show a conversation rail beside the chat');
  assert.match(messagesCss, /\.messages-chat-pane\.show-chat/, 'mobile must switch between chat list and active chat');
  assert.match(messagesCss, /body\.conversation-open \.messages-sidebar/, 'mobile back navigation must return to the list');
  assert.match(messagesCss, /\.message-bubble\.mine/, 'own messages need a distinct bubble style');
  assert.match(messagesCss, /\.message-bubble\.theirs/, 'received messages need a distinct bubble style');
  assert.match(messagesCss, /\.network-call-panel/, 'call panel must have responsive styling');
  assert.match(messagesCss, /\.public-room-row/, 'public room list must have responsive styling');

  const conversationStart = rules.indexOf('match /conversations/{conversationId}');
  const messagesStart = rules.indexOf('match /conversations/{conversationId}/messages/{messageId}', conversationStart);
  const messagesEnd = rules.indexOf('    match /customOffers/{offerId}', messagesStart);
  assert.ok(conversationStart >= 0 && messagesStart > conversationStart && messagesEnd > messagesStart, 'chat Firestore rules must exist');
  const chatRules = rules.slice(conversationStart, messagesEnd);
  assert.match(chatRules, /request\.resource\.data\.senderId == request\.auth\.uid/, 'only the signed-in user may send a message as themselves');
  assert.match(chatRules, /request\.resource\.data\.text\.size\(\) <= 3000/, 'Firestore must enforce the 3000-character message limit');
  assert.match(chatRules, /allow update, delete: if false/, 'messages must not be edited or deleted by client-side writes');

  const core = await import('../public/js/network-core.js');
  const now = Date.now();
  const members = [
    { id: 'a', displayName: 'أحمدٌ', bio: 'مصمم واجهات', lastSeen: new Date(now - 20000) },
    { id: 'b', displayName: 'إيمان', bio: 'برمجة مواقع', lastSeen: new Date(now - 180000) },
    { id: 'c', displayName: 'محمود', bio: 'تسويق رقمي', lastSeen: new Date(now - 40000) }
  ];

  assert.equal(core.normalizeNetworkSearch('أَحْمَد'), core.normalizeNetworkSearch('احمد'));
  assert.deepEqual(core.filterNetworkMembers(members, { search: 'احمد', now }).map(x => x.id), ['a']);
  assert.deepEqual(core.filterNetworkMembers(members, { onlineOnly: true, now }).map(x => x.id), ['a', 'c']);
  assert.deepEqual(core.filterNetworkMembers(members, { search: 'مواقع', now }).map(x => x.id), ['b']);
  assert.equal(core.isNetworkMemberOnline({ lastSeen: new Date(now - 90000) }, now), true);
  assert.equal(core.isNetworkMemberOnline({ lastSeen: new Date(now - 130000) }, now), false);
  assert.equal(core.networkPresenceLabel({ lastSeen: new Date(now - 20000) }, now), 'متصل الآن');
  assert.equal(core.escapeNetworkText('<script>'), '&lt;script&gt;');

  assert.equal(packageJson.scripts['test:network'], 'node scripts/test-network.cjs');
  assert.match(ci, /npm run test:network/, 'pull request CI must run network tests');
  assert.match(deploy, /npm run test:network/, 'production deploy must run network tests');
  assert.match(deploy, /NETWORK_CODE=.*\/network/, 'production verification must request the network page');
  assert.match(deploy, /NETWORK_CORE_CODE=.*network-core\.js/, 'production verification must request the network core module');
  assert.ok(deploy.includes('MESSAGES_CODE=') && deploy.includes('https://elawamy-8d7e9.web.app/messages || true'), 'production verification must request the chat page');
  assert.ok(deploy.includes('MESSAGES_JS_CODE=') && deploy.includes('/js/messages.js || true'), 'production verification must request the live chat script');
  assert.ok(deploy.includes('MESSAGES_CSS_CODE=') && deploy.includes('/css/messages.css || true'), 'production verification must request the responsive chat stylesheet');

  process.stdout.write('Network and WhatsApp-style chat tests passed: opt-in profiles, bounded presence, Arabic search, live conversations, live messages, mobile layout, escaping, and Firestore chat permissions.\n');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
