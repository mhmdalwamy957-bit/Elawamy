const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const root = path.join(__dirname, '..');
  const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
  const html = read('public/network.html');
  const client = read('public/js/network.js');
  const css = read('public/css/network.css');
  const server = read('server/server.js');
  const rules = read('firestore.rules');
  const indexes = JSON.parse(read('firestore.indexes.json'));
  const firestoreTests = read('scripts/test-firestore-rules.cjs');
  const packageJson = JSON.parse(read('package.json'));
  const ci = read('.github/workflows/ai-team-ci.yml');
  const deploy = read('.github/workflows/deploy-approved-merge.yml');
  const stories = await import(pathToFileURL(path.join(root, 'server/network-stories.js')).href);

  const validCases = [
    ['hours', 1, 1],
    ['hours', 24, 24],
    ['days', 1, 24],
    ['days', 30, 720],
    ['months', 1, 720],
    ['months', 12, 8640]
  ];
  for (const [unit, value, expectedHours] of validCases) {
    const normalized = stories.normalizeNetworkStory({
      text: '  حالة اختبار  ',
      durationUnit: unit,
      durationValue: value,
      background: 'ocean'
    });
    assert.ok(normalized, unit + ' duration should be accepted');
    assert.equal(normalized.text, 'حالة اختبار');
    assert.equal(normalized.durationHours, expectedHours);
  }

  assert.equal(stories.normalizeNetworkStory({ text: '', durationUnit: 'hours', durationValue: 1 }), null);
  assert.equal(stories.normalizeNetworkStory({ text: 'x'.repeat(501), durationUnit: 'hours', durationValue: 1 }), null);
  assert.equal(stories.normalizeNetworkStory({ text: 'حالة', durationUnit: 'hours', durationValue: 0 }), null);
  assert.equal(stories.normalizeNetworkStory({ text: 'حالة', durationUnit: 'hours', durationValue: 25 }), null);
  assert.equal(stories.normalizeNetworkStory({ text: 'حالة', durationUnit: 'days', durationValue: 31 }), null);
  assert.equal(stories.normalizeNetworkStory({ text: 'حالة', durationUnit: 'months', durationValue: 13 }), null);
  assert.equal(stories.normalizeNetworkStory({ text: 'حالة', durationUnit: 'weeks', durationValue: 1 }), null);
  assert.equal(stories.normalizeNetworkStory({ text: 'حالة', durationUnit: 'days', durationValue: 2, background: 'script-onerror' }).background, 'emerald');
  assert.equal(stories.networkStoryExpiryMs(24, 1000), 86401000);
  assert.throws(() => stories.networkStoryExpiryMs(0, 1000), /INVALID_NETWORK_STORY_DURATION/);
  assert.throws(() => stories.networkStoryExpiryMs(8641, 1000), /INVALID_NETWORK_STORY_DURATION/);
  const removedStoryRefs = [];
  let cleanupCommitted = false;
  const fakeDb = {
    collection(name) {
      assert.equal(name, 'networkStories');
      return {
        where(field, operator, value) {
          assert.equal(field, 'expiresAt');
          assert.equal(operator, '<=');
          assert.ok(value instanceof Date);
          return {
            limit(value) {
              assert.equal(value, 500);
              return {
                async get() {
                  return {
                    size: 2,
                    docs: [{ ref: 'expired-a' }, { ref: 'expired-b' }]
                  };
                }
              };
            }
          };
        }
      };
    },
    batch() {
      return {
        delete(ref) { removedStoryRefs.push(ref); },
        async commit() { cleanupCommitted = true; }
      };
    }
  };
  const removedCount = await stories.cleanupExpiredNetworkStories(fakeDb, 999);
  assert.equal(removedCount, 2);
  assert.deepEqual(removedStoryRefs, ['expired-a', 'expired-b']);
  assert.equal(cleanupCommitted, true);
  assert.equal(await stories.cleanupExpiredNetworkStories({
    collection() { return { where() { return { limit() { return { get: async () => ({ size: 0, docs: [] }) }; } }; } }; },
    batch() { throw new Error('Empty cleanup must not create a batch'); }
  }), 0);

  assert.match(html, /id="networkStories"/, 'story rail section must exist');
  assert.match(html, /id="networkStoryForm"/, 'story composer form must exist');
  assert.match(html, /id="networkStoryDurationUnit"/, 'hours/days/months selection must exist');
  assert.match(html, /option value="hours"/, 'hour duration option must exist');
  assert.match(html, /option value="days"/, 'day duration option must exist');
  assert.match(html, /option value="months"/, 'month duration option must exist');
  assert.match(html, /id="networkStoryDurationValue"/, 'duration amount control must exist');
  assert.match(html, /id="networkStoryViewer"/, 'story viewer must exist');
  assert.match(client, /where\('expiresAt', '>', Timestamp\.now\(\)\)/, 'client feed must query unexpired stories only');
  assert.match(client, /deleteOwnActiveStories/, 'hiding a member profile must remove their active stories');
  assert.ok(client.includes('/api/network/stories'), 'story creation must use the trusted API');
  assert.match(client, /limit\(300\)/, 'story feed must be bounded');
  assert.match(client, /limit\(1000\)/, 'owner story cleanup query must be bounded without a composite index');
  assert.match(server, /activeStoryCount >= 10/, 'each member must still be capped at ten active stories');
  assert.ok(client.includes("storyViewer?.addEventListener('close'"), 'story viewer must clear its local state when closed');
  assert.match(client, /refreshStoryViewer/, 'expired stories must be removed from an open viewer');
  assert.match(css, /\.network-story-viewer-content/, 'story content must have a dedicated viewer style');
  assert.match(css, /data-background="emerald"/, 'story viewer must support themed backgrounds');

  assert.match(server, /app\.post\('\/api\/network\/stories'/, 'authenticated network story API must exist');
  assert.match(server, /requireUserPermission\('community'\)/, 'story creation must honor the community permission');
  assert.match(server, /networkStoryExpiryMs/, 'server must calculate expiry rather than trust the browser');
  assert.match(server, /NETWORK_STORY_LIMIT/, 'server must cap each member at ten active stories');
  assert.match(server, /networkMembers/ , 'story API must verify network membership');
  assert.ok(rules.includes('match /networkStories/{storyId}'), 'dedicated story rules must exist');
  const ruleStart = rules.indexOf('match /networkStories/{storyId}');
  const ruleEnd = rules.indexOf('match /communityPosts/{postId}', ruleStart);
  assert.ok(ruleStart >= 0 && ruleEnd > ruleStart);
  const storyRules = rules.slice(ruleStart, ruleEnd);
  assert.match(storyRules, /allow read: if signedIn\(\)/, 'only signed-in members may read story records');
  assert.match(storyRules, /allow create, update: if false/, 'clients must not forge or extend story expiry');
  assert.match(storyRules, /resource\.data\.authorId == request\.auth\.uid/, 'only each story owner may delete it');
  assert.ok(!indexes.indexes.some(index => index.collectionGroup === 'networkStories'
    && index.fields?.some(field => field.fieldPath === 'authorId')
    && index.fields?.some(field => field.fieldPath === 'expiresAt')),
  'story creation and owner cleanup must not require a composite Firestore index.');
  assert.match(server, /where\('authorId', '==', authorId\)[\s\S]*?limit\(1000\)/,
    'story publish cap must use a single-field owner query.');
  assert.match(client, /where\('authorId', '==', uid\)[\s\S]*?limit\(1000\)/,
    'profile privacy cleanup must use a single-field owner query.');
  assert.match(firestoreTests, /networkStories\/story-active/, 'Firestore rules tests must seed an active story');
  assert.match(firestoreTests, /networkStories\/story-expired/, 'Firestore rules tests must seed an expired story');
  assert.match(firestoreTests, /Network story feed must return only active stories/, 'Firestore rules tests must query active stories');
  assert.match(server, /cleanupExpiredNetworkStories/, 'scheduled cleanup must purge expired story records');
  assert.equal(packageJson.scripts['test:network'], 'node scripts/test-network.cjs && node scripts/test-network-stories.cjs && node scripts/test-network-messaging.cjs');
  assert.match(ci, /npm run test:network/, 'CI must run network story tests');
  assert.match(deploy, /npm run test:network/, 'production deploy must run network story tests');

  process.stdout.write('Network story tests passed: duration limits (hours, days, 30-day months), server expiry, active-feed filtering, bounded creation, themed text stories, profile cleanup, and owner-only deletion.\n');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
