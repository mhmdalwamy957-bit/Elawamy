const assert = require('node:assert/strict');

(async () => {
  const rules = await import('../server/network-messaging.js');
  const normalize = rules.normalizeChatAttachment;
  const pathOk = rules.isChatAttachmentPath;

  assert.deepEqual(normalize({ name: 'صورة قط.png', contentType: 'image/png', size: 1200 }), {
    name: '_.png', contentType: 'image/png', size: 1200, type: 'image'
  });
  assert.equal(normalize({ name: 'bad.svg', contentType: 'image/svg+xml', size: 100 }), null);
  assert.equal(normalize({ name: 'large.mp4', contentType: 'video/mp4', size: 21 * 1024 * 1024 }), null);
  assert.equal(normalize({ name: 'voice.webm', contentType: 'audio/webm', size: 2 * 1024 * 1024 }).type, 'audio');
  assert.equal(normalize({ name: 'doc.pdf', contentType: 'application/pdf', size: 2 * 1024 * 1024 }).type, 'file');
  assert.equal(normalize({ name: 'x.txt', contentType: 'text/plain', size: 0 }), null);

  const valid = 'chat-attachments/direct/alice__bob/alice/550e8400-e29b-41d4-a716-446655440000-photo.png';
  assert.equal(pathOk(valid, 'direct', 'alice__bob'), true);
  assert.equal(pathOk(valid, 'group', 'alice__bob'), false);
  assert.equal(pathOk('chat-attachments/direct/alice__bob/outsider/../secret', 'direct', 'alice__bob'), false);
  assert.equal(pathOk('chat-attachments/direct/other/alice/550e8400-e29b-41d4-a716-446655440000-photo.png', 'direct', 'alice__bob'), false);

  process.stdout.write('Network messaging tests passed: allowlisted media types, bounded sizes, safe names and conversation-scoped upload paths.\\n');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
