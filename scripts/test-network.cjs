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
  const chatServer = read('server/server.js');
  const chatPolicy = read('server/network-messaging.js');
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
  assert.match(siteNav, /setInterval\(pulseNetworkPresence, 30000\)/, 'opted-in member presence must refresh across site pages');
  assert.match(siteNav, /discoverable === true/, 'global heartbeat must require explicit directory visibility consent');
  assert.match(pageScript, /navigator\.share/, 'mobile native sharing must be supported');
  assert.match(pageScript, /copyNetworkInvite/, 'clipboard fallback must be available');
  assert.match(pageScript, /escapeNetworkText/, 'member supplied text must be escaped before rendering');

  const start = rules.indexOf('match /networkMembers/{userId}');
  const end = rules.indexOf('match /networkMapLocations/{userId}', start);
  assert.ok(start >= 0 && end > start, 'network member rules must exist');
  const networkRules = rules.slice(start, end);
  assert.match(networkRules, /request\.auth\.uid == userId/, 'only the profile owner may write a network profile');
  assert.match(networkRules, /resource\.data\.discoverable == true/, 'other signed-in members may read opted-in profiles only');
  assert.doesNotMatch(networkRules, /(?:'email'|'phone'|'telephone'|'latitude'|'longitude'|'location')/i, 'network profiles must not accept contact or precise location fields');

  assert.match(html, /id="networkWorldMap"/, 'consented world map container must exist');
  assert.match(html, /id="networkMapConsent"/, 'map sharing consent checkbox must exist');
  assert.match(html, /id="shareApproximateLocation"/, 'map sharing must require a separate explicit action');
  assert.match(html, /id="hideMapLocation"/, 'member must be able to delete map sharing');
  assert.match(html, /leaflet@1\.9\.4/, 'world map must load Leaflet');
  assert.match(pageScript, /where\('mapVisible', '==', true\)/, 'map directory must query only opted-in location records');
  assert.match(pageScript, /Math\.round\(Number\(position\.coords\.latitude\) \* 10\)/, 'latitude must be rounded before storage');
  assert.match(pageScript, /Math\.round\(Number\(position\.coords\.longitude\) \* 10\)/, 'longitude must be rounded before storage');
  assert.match(pageScript, /navigator\.geolocation\.getCurrentPosition/, 'location is requested only after member action');
  assert.match(pageScript, /if \(!mapConsentInput\?\.checked\)/, 'map sharing must require explicit consent');
  assert.match(pageScript, /await deleteDoc\(mapLocationRef\(\)\)/, 'members must be able to remove map location data');
  assert.doesNotMatch(pageScript, /geolocation\.watchPosition/, 'map must not track a member continuously');
  assert.ok(pageScript.indexOf("shareMapButton?.addEventListener('click'") < pageScript.indexOf("navigator.geolocation.getCurrentPosition"), 'browser location prompt must only be invoked from the explicit share button handler');

  const mapRuleStart = rules.indexOf('match /networkMapLocations/{userId}');
  const mapRuleEnd = rules.indexOf('match /communityPosts/{postId}', mapRuleStart);
  assert.ok(mapRuleStart >= 0 && mapRuleEnd > mapRuleStart, 'dedicated map location rules must exist');
  const mapRules = rules.slice(mapRuleStart, mapRuleEnd);
  assert.match(mapRules, /request\.auth\.uid == userId/, 'only the owner may create/update/delete their map location');
  assert.match(mapRules, /get\(\/databases\/\$\(database\)\/documents\/networkMembers\/\$\(userId\)\)\.data\.discoverable == true/, 'map location requires directory visibility opt-in');
  assert.match(mapRules, /lat10/, 'map stores rounded latitude');
  assert.match(mapRules, /lng10/, 'map stores rounded longitude');
  assert.match(mapRules, /request\.resource\.data\.lat10 <= 900/, 'map latitude must be bounded');
  assert.match(mapRules, /request\.resource\.data\.lng10 <= 1800/, 'map longitude must be bounded');
  assert.match(mapRules, /allow delete: if signedIn\(\) && request\.auth\.uid == userId/, 'members can delete their own map location');
  assert.doesNotMatch(networkRules, /(?:'lat10'|'lng10'|'latitude'|'longitude'|'location')/i, 'map coordinates must remain outside the public profile collection');

  const messagesHtml = read('public/messages.html');
  const messagesScript = read('public/js/messages.js');
  const messagesCss = read('public/css/messages.css');
  assert.match(html, /href="\/messages"[^>]*>💬 محادثات العوامي/, 'network hub must provide a direct chat entry');
  assert.match(messagesHtml, /href="\/css\/messages\.css"/, 'messaging workspace must load its dedicated WhatsApp-style layout');
  assert.match(messagesHtml, /id="conversationSearch"/, 'chat list must support conversation search');
  assert.match(messagesHtml, /data-conversation-filter="all"/, 'all-conversations filter must exist');
  assert.match(messagesHtml, /data-conversation-filter="buyer"/, 'buyer conversation filter must exist');
  assert.match(messagesHtml, /data-conversation-filter="seller"/, 'seller conversation filter must exist');
  assert.match(messagesHtml, /id="messageList"/, 'live chat history container must exist');
  assert.match(messagesHtml, /id="messageAttachmentInput"/, 'chat must offer secure file and media attachments');
  assert.match(messagesHtml, /id="recordVoiceMessage"/, 'chat must offer voice-note recording');
  assert.match(messagesHtml, /id="chatTypingIndicator"/, 'chat must show live typing status');
  assert.match(messagesScript, /sendChatAttachment/, 'chat must upload image, video, audio and document messages');
  assert.match(messagesScript, /new MediaRecorder/, 'voice notes must be recorded in the browser');
  assert.match(messagesScript, /data-message-react/, 'messages must support reactions');
  assert.match(messagesScript, /data-message-edit/, 'message authors must be able to edit text messages');
  assert.match(messagesScript, /data-message-delete/, 'message authors must be able to delete their messages');
  assert.match(messagesScript, /markChatRead/, 'chat must update read receipts');
  assert.match(messagesScript, /markDirectMessageDelivered/, 'chat must update delivery receipts');
  assert.match(messagesScript, /setTypingTarget/, 'chat must use participant-scoped live typing indicators');
  assert.match(chatServer, /\/api\/messages\/attachment-upload-url/, 'server must issue signed chat upload URLs');
  assert.match(chatServer, /\/api\/messages\/attachment-download-urls/, 'server must issue participant-only signed download URLs');
  assert.match(chatServer, /isChatAttachmentPath/, 'server must validate attachment paths');
  assert.match(chatPolicy, /MAX_ATTACHMENT_BYTES/, 'chat attachment size limits must be defined');
  assert.match(chatPolicy, /image\/gif/, 'chat attachment MIME types must be explicitly allowlisted');
  assert.match(messagesCss, /\.message-attachment-video/, 'video messages need responsive media styling');
  assert.match(messagesCss, /\.message-composer\s*\{\s*display:\s*grid/, 'chat composer tools must fit a stable responsive grid');
  assert.match(messagesCss, /\.message-receipt\.seen/, 'read receipts need a visible seen state');
  assert.match(messagesHtml, /id="toggleCreateGroup"/, 'members must be able to create a group conversation');
  assert.match(messagesHtml, /id="groupMemberChoices"/, 'group creation must allow selecting network members');
  assert.match(messagesHtml, /id="groupList"/, 'group conversations must have their own live list');
  assert.match(messagesHtml, /id="callPanel"/, 'direct WebRTC calls need an active call panel');
  assert.match(messagesScript, /data-call-kind="audio"/, 'direct conversations must expose an audio call action');
  assert.match(messagesScript, /data-call-kind="video"/, 'direct conversations must expose a video call action');
  assert.match(messagesHtml, /id="acceptIncomingCall"/, 'incoming calls must be answerable');
  assert.match(messagesHtml, /id="enableCallAudio"/, 'mobile browsers must have an explicit audio playback fallback');
  assert.match(messagesScript, /remoteCallVideo\.muted = true/, 'remote video should autoplay silently while audio uses its own element');
  assert.match(messagesScript, /enableCallAudioButton\?\.addEventListener/, 'users must be able to unlock remote audio after mobile autoplay restrictions');
  assert.match(messagesHtml, /id="endActiveCall"/, 'active calls must be terminable');
  assert.match(messagesScript, /watchGroups\(user\)/, 'the signed-in user must receive live group updates');
  assert.match(messagesScript, /collection\(db, 'chatGroups'/, 'group data must be stored in Firestore');
  assert.match(messagesScript, /activeChatType === 'group'/, 'the message composer must route messages to group history');
  assert.match(messagesScript, /callController\.call\(otherId, kind, name\)/, 'direct chat call buttons must start WebRTC calls');
  const callScript = read('public/js/messages-calls.js');
  assert.match(callScript, /getUserMedia/, 'audio/video calls must ask for device permission only when started');
  assert.match(callScript, /createOffer\(\)/, 'outgoing calls must create WebRTC offers');
  assert.match(callScript, /createAnswer\(\)/, 'incoming calls must create WebRTC answers');
  assert.match(callScript, /onicecandidate/, 'WebRTC ICE candidates must be exchanged');
  assert.match(callScript, /STUN_CONFIGURATION/, 'WebRTC must configure a STUN server');
  assert.match(callScript, /stun\.cloudflare\.com:3478/, 'WebRTC must include a second independent STUN provider');
  assert.match(callScript, /iceCandidatePoolSize: 8/, 'WebRTC should pre-gather ICE candidates to reduce setup delay');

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

  const conversationStart = rules.indexOf('match /conversations/{conversationId}');
  const messagesStart = rules.indexOf('match /conversations/{conversationId}/messages/{messageId}', conversationStart);
  const messagesEnd = rules.indexOf('    match /customOffers/{offerId}', messagesStart);
  assert.ok(conversationStart >= 0 && messagesStart > conversationStart && messagesEnd > messagesStart, 'chat Firestore rules must exist');
  const chatRules = rules.slice(conversationStart, messagesEnd);
  assert.match(chatRules, /request\.resource\.data\.senderId == request\.auth\.uid/, 'only the signed-in user may send a message as themselves');
  assert.match(chatRules, /request\.resource\.data\.text\.size\(\) <= 3000/, 'Firestore must enforce the 3000-character message limit');
  assert.match(chatRules, /resource\.data\.senderId == request\.auth\.uid/, 'only the message author may edit or remove their own message');
  assert.match(chatRules, /reactions\.diff/, 'message reactions must be scoped to the reacting participant');
  assert.match(chatRules, /match \/conversations\/\{conversationId\}\/typing\/\{userId\}/, 'direct typing indicators must be scoped to the authenticated participant');
  assert.match(chatRules, /attachmentPath\.matches/, 'attachments must stay within the owning conversation and sender path');
  assert.match(chatRules, /readBy\.diff/, 'read receipts must only update the active member map entry');
  assert.match(chatRules, /deliveredTo\.diff/, 'delivery receipts must only update the active member map entry');
  const groupStart = rules.indexOf('match /chatGroups/{groupId}');
  const callStart = rules.indexOf('match /calls/{callId}');
  assert.ok(groupStart >= 0 && callStart > groupStart, 'group and WebRTC rules must be declared');
  const groupRules = rules.slice(groupStart, callStart);
  const callRules = rules.slice(callStart, rules.indexOf('match /networkMembers/{userId}', callStart));
  assert.match(groupRules, /request\.auth\.uid in resource\.data\.memberIds/, 'only group members may read group chats');
  assert.match(groupRules, /request\.resource\.data\.senderId == request\.auth\.uid/, 'group messages must bind sender to authenticated user');
  assert.match(groupRules, /memberIds\.size\(\) <= 30/, 'group membership must be bounded');
  assert.match(groupRules, /match \/typing\/{userId}/, 'group typing indicators must stay under the group and be participant-owned');
  assert.match(callRules, /resource\.data\.callerId == request\.auth\.uid/, 'only call participants may read call signaling');
  assert.match(callRules, /request\.auth\.uid == resource\.data\.calleeId/, 'call answers must be written by the callee');
  assert.match(callRules, /candidate\.candidate\.size\(\) <= 4096/, 'ICE candidate payloads must be bounded');
  assert.match(callRules, /status in \['accepted', 'rejected'\]/, 'only the invited callee may accept or reject');
  assert.match(callRules, /allow update: if false/, 'ICE candidate documents must be immutable');



  const realtimeClient = read('public/js/network-realtime.js');
  const realtimeServer = read('cpp/server.cpp');
  const realtimeDocker = read('cpp/Dockerfile');
  const renderBlueprint = read('render.yaml');
  assert.match(siteNav, /pulseNetworkPresence/, 'signed-in opted-in members must update presence across site pages');
  assert.doesNotMatch(siteNav, /connectNetworkRealtime/, 'unavailable C++ host must not be retried from every page');
  assert.match(realtimeClient, /user\.getIdToken\(\)/, 'realtime socket must authenticate with a Firebase ID token');
  assert.match(realtimeClient, /type: 'ping'/, 'realtime socket must keep its WebSocket session active');
  assert.match(realtimeClient, /Math\.min\(30000/, 'realtime client reconnect delay must be bounded');
  assert.match(realtimeServer, /verifyFirebaseIdToken/, 'C++ server must verify Firebase ID tokens');
  assert.match(realtimeServer, /EVP_DigestVerify/, 'C++ server must validate Firebase token signatures');
  assert.match(realtimeServer, /securetoken\.google\.com/, 'C++ server must validate Firebase token issuer');
  assert.match(realtimeServer, /ELAWAMY_ALLOWED_ORIGINS/, 'C++ server must restrict browser origins');
  assert.match(realtimeServer, /kMaxMessageBytes = 64 \* 1024/, 'C++ server must bound incoming message size');
  assert.match(realtimeServer, /kMaxRoomMembers = 8/, 'C++ server must limit room participants');
  assert.match(realtimeServer, /gOpenSockets\.fetch_add/, 'C++ server must cap unauthenticated TCP sessions');
  assert.match(realtimeServer, /kMaxConnectionsPerUser = 4/, 'C++ server must cap per-account device sessions');
  assert.match(realtimeServer, /kMaxRooms = 500/, 'C++ server must cap total in-memory rooms');
  assert.match(realtimeServer, /for \(const auto& session : sessions->second\) session->rooms\.insert\(roomId\)/, 'multi-device users must share room membership state');
  assert.match(realtimeServer, /USER_OFFLINE/, 'C++ server must report offline call recipients');
  assert.match(realtimeDocker, /cmake --build/, 'Render image must compile the C++ executable');
  assert.match(renderBlueprint, /runtime: docker/, 'Render must deploy the C++ Docker service');
  assert.match(renderBlueprint, /plan: free/, 'Render service must start on the free compute plan');
  assert.match(renderBlueprint, /healthCheckPath: \/health/, 'Render service must use its health endpoint');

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

  assert.ok(packageJson.scripts['test:network'].startsWith('node scripts/test-network.cjs'), 'network suite must retain its original checks before running story tests');
  assert.match(ci, /npm run test:network/, 'pull request CI must run network tests');
  assert.match(deploy, /npm run test:network/, 'production deploy must run network tests');
  assert.match(deploy, /NETWORK_CODE=.*\/network/, 'production verification must request the network page');
  assert.match(deploy, /NETWORK_CORE_CODE=.*network-core\.js/, 'production verification must request the network core module');
  assert.ok(deploy.includes('MESSAGES_CODE=') && deploy.includes('https://elawamy-8d7e9.web.app/messages || true'), 'production verification must request the chat page');
  assert.ok(deploy.includes('MESSAGES_JS_CODE=') && deploy.includes('/js/messages.js || true'), 'production verification must request the live chat script');
  assert.ok(deploy.includes('MESSAGES_CSS_CODE=') && deploy.includes('/css/messages.css || true'), 'production verification must request the responsive chat stylesheet');

  process.stdout.write('Network tests passed: opt-in profiles and world map, approximate location rounding and deletion, Firestore presence, authenticated C++ WebSocket presence and signaling, bounded rooms, Arabic search, live direct messages, mobile layout, escaping, and participant-only chat permissions.\n');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
