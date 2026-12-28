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

  process.stdout.write('Network directory tests passed: opt-in reads, bounded presence, Arabic search, online filter, sharing, escaping, and production route checks.\\n');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
