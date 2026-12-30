'use strict';

const assert = require('node:assert/strict');

(async () => {
  process.env.GITHUB_TOKEN = 'unit-test-token';
  process.env.GITHUB_REPOSITORY = 'owner/repo';
  process.env.GITHUB_BASE_BRANCH = 'ai-team-bootstrap-20261125';

  const {
    getElaWamyGitHubConnectionStatus,
    getElaWamyGitHubRepositorySnapshot,
    createElaWamyGitHubDraftPullRequest,
    getElaWamyGitHubPullRequestChecks,
    applyTextReplacements,
    redactSecrets
  } = await import('../server/ai-team-github.js');

  const source = 'const flag = false;\nexport { flag };\n';
  const publicContextSample = 'Contact: sample@example.com\nMobile: 01012345678\nWhatsApp: +20 100 123 4567\nAPI key: sk-or-v1-abcdefghijklmnop1234567890';
  const sanitizedPublicContext = redactSecrets(publicContextSample);
  assert.doesNotMatch(sanitizedPublicContext, /sample@example\.com|01012345678|\+20 100 123 4567|sk-or-v1-/i,
    'free-tier prompt context must redact personal email, Egyptian/international phone numbers, and provider secrets');
  assert.match(sanitizedPublicContext, /REDACTED_EMAIL/);
  assert.match(sanitizedPublicContext, /REDACTED_PHONE/);
  assert.match(sanitizedPublicContext, /REDACTED_PROVIDER_KEY/);
  const samplePrivateKey = '-----BEGIN PRIVATE KEY-----\\nunit-test-material\\n-----END PRIVATE KEY-----';
  assert.equal(redactSecrets(samplePrivateKey), '[REDACTED_PRIVATE_KEY]',
    'private key blocks must remain redacted after the new personal-data filters');
  assert.ok(applyTextReplacements(source, [{ old: 'const flag = false;', new: 'const flag = true;' }]).startsWith('const flag = true;'));
  assert.throws(() => applyTextReplacements(source, [{ old: 'const missing = false;', new: 'x' }]), /replacement anchor was not found exactly once/);
  assert.throws(() => applyTextReplacements(source + source, [{ old: 'const flag = false;', new: 'x' }]), /replacement anchor was not found exactly once/);
  const blob = Buffer.from(source, 'utf8').toString('base64');
  const creatorSource = '<!doctype html>\n<html><body>Creator profile</body></html>\n';
  const creatorBlob = Buffer.from(creatorSource, 'utf8').toString('base64');
  const targetSource = '<!doctype html>\n<html><body>Target page</body></html>\n';
  const targetBlob = Buffer.from(targetSource, 'utf8').toString('base64');
  const cppMainSource = '#include <iostream>\nint main() { std::cout << "native ok\\n"; return 0; }\n';
  const cppHeaderSource = '#pragma once\nint nativeValue();\n';
  const cppCmakeSource = 'cmake_minimum_required(VERSION 3.20)\nproject(ElawamyNative LANGUAGES CXX)\n';
  const cppMakefileSource = 'all:\n\tg++ -std=c++20 -fsyntax-only src/main.cpp\n';
  const cppMainBlob = Buffer.from(cppMainSource, 'utf8').toString('base64');
  const cppHeaderBlob = Buffer.from(cppHeaderSource, 'utf8').toString('base64');
  const cppCmakeBlob = Buffer.from(cppCmakeSource, 'utf8').toString('base64');
  const cppMakefileBlob = Buffer.from(cppMakefileSource, 'utf8').toString('base64');
  const targetEntries = Array.from({ length: 16 }, (_, index) => {
    const suffix = String(index + 1).padStart(2, '0');
    return { path: 'public/d-target-' + suffix + '.html', type: 'blob', sha: 'target-sha-' + suffix, size: Buffer.byteLength(targetSource) };
  });
  const calls = [];
  let mockedCheckRuns = [];
  const openPullRequests = [];
  let nextPullRequestNumber = 7;
  let nextCommitNumber = 0;
  let latestCommitSha = '0'.repeat(40);

  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url);
    const path = parsed.pathname;
    const method = options.method || 'GET';
    calls.push({ path, method });
    let payload;
    if (path === '/repos/owner/repo' && method === 'GET') {
      payload = { full_name: 'owner/repo', private: true, visibility: 'private' };
    } else if (path === '/repos/owner/repo/git/ref/heads/main' && method === 'GET') {
      payload = { object: { sha: 'base-sha', url: 'https://api.github.test/ref' } };
    } else if (path === '/repos/owner/repo/git/commits/base-sha' && method === 'GET') {
      payload = { tree: { sha: 'tree-sha' } };
    } else if (path === '/repos/owner/repo/git/trees/tree-sha' && method === 'GET') {
      payload = { truncated: false, tree: [
        { path: 'public/js/example.js', type: 'blob', sha: 'blob-sha', size: Buffer.byteLength(source) },
        ...targetEntries,
        { path: 'public/creator.html', type: 'blob', sha: 'creator-sha', size: Buffer.byteLength(creatorSource) },
        { path: 'cpp/main.cpp', type: 'blob', sha: 'cpp-main-sha', size: Buffer.byteLength(cppMainSource) },
        { path: 'cpp/include/native.hpp', type: 'blob', sha: 'cpp-header-sha', size: Buffer.byteLength(cppHeaderSource) },
        { path: 'cpp/CMakeLists.txt', type: 'blob', sha: 'cpp-cmake-sha', size: Buffer.byteLength(cppCmakeSource) },
        { path: 'cpp/Makefile', type: 'blob', sha: 'cpp-makefile-sha', size: Buffer.byteLength(cppMakefileSource) },
        { path: 'firebase-config.generated.json', type: 'blob', sha: 'config-sha', size: 469 },
        { path: 'firestore.rules', type: 'blob', sha: 'rules-sha', size: 300 }
      ] };
    } else if (path === '/repos/owner/repo/git/blobs/blob-sha' && method === 'GET') {
      payload = { encoding: 'base64', content: blob };
    } else if (path === '/repos/owner/repo/git/blobs/creator-sha' && method === 'GET') {
      payload = { encoding: 'base64', content: creatorBlob };
    } else if (path === '/repos/owner/repo/git/blobs/cpp-main-sha' && method === 'GET') {
      payload = { encoding: 'base64', content: cppMainBlob };
    } else if (path === '/repos/owner/repo/git/blobs/cpp-header-sha' && method === 'GET') {
      payload = { encoding: 'base64', content: cppHeaderBlob };
    } else if (path === '/repos/owner/repo/git/blobs/cpp-cmake-sha' && method === 'GET') {
      payload = { encoding: 'base64', content: cppCmakeBlob };
    } else if (path === '/repos/owner/repo/git/blobs/cpp-makefile-sha' && method === 'GET') {
      payload = { encoding: 'base64', content: cppMakefileBlob };
    } else if (path === '/repos/owner/repo/git/blobs/rules-sha' && method === 'GET') {
      payload = { encoding: 'base64', content: Buffer.from("rules_version = '2';").toString('base64') };
    } else if (path.startsWith('/repos/owner/repo/git/blobs/target-sha-') && method === 'GET') {
      payload = { encoding: 'base64', content: targetBlob };
    } else if (path === '/repos/owner/repo/git/refs' && method === 'POST') {
      const body = JSON.parse(options.body);
      payload = { ref: body.ref, object: { sha: body.sha } };
    } else if (path === '/repos/owner/repo/contents/public/js/example.js' && method === 'PUT') {
      const updated = Buffer.from(JSON.parse(options.body).content, 'base64').toString('utf8');
      assert.match(updated, /const flag = true;/);
      latestCommitSha = (++nextCommitNumber).toString(16).padStart(40, '0');
      payload = { commit: { sha: latestCommitSha } };
    } else if (path === '/repos/owner/repo/contents/public/creator.html' && method === 'PUT') {
      const body = JSON.parse(options.body);
      const updated = Buffer.from(body.content, 'base64').toString('utf8');
      assert.equal(body.sha, 'creator-sha');
      assert.match(updated, /Creator (?:page|layout) updated/);
      latestCommitSha = (++nextCommitNumber).toString(16).padStart(40, '0');
      payload = { commit: { sha: latestCommitSha } };
    } else if (path.startsWith('/repos/owner/repo/contents/cpp/') && method === 'PUT') {
      const body = JSON.parse(options.body);
      const updated = Buffer.from(body.content, 'base64').toString('utf8');
      assert.match(path, /\.cpp$/);
      assert.match(updated, /int main\s*\(/);
      latestCommitSha = (++nextCommitNumber).toString(16).padStart(40, '0');
      payload = { commit: { sha: latestCommitSha } };
    } else if (
      path.startsWith('/repos/owner/repo/commits/') &&
      path.endsWith('/check-runs') &&
      method === 'GET'
    ) {
      payload = { check_runs: mockedCheckRuns };
    } else if (path === '/repos/owner/repo/pulls' && method === 'GET') {
      payload = openPullRequests;
    } else if (path === '/repos/owner/repo/pulls' && method === 'POST') {
      const body = JSON.parse(options.body);
      assert.equal(body.base, 'main');
      assert.equal(body.draft, true);
      assert.match(body.body, /لم تُشغّل الاختبارات/);
      const number = nextPullRequestNumber++;
      payload = {
        number,
        html_url: `https://github.com/owner/repo/pull/${number}`,
        state: 'open',
        draft: true,
        body: body.body,
        base: { ref: body.base, sha: 'base-sha' },
        head: {
          ref: body.head,
          sha: latestCommitSha,
          repo: { full_name: 'owner/repo' }
        },
        updated_at: '2026-11-30T00:00:00Z'
      };
      openPullRequests.push(payload);
    } else if (path.startsWith('/repos/owner/repo/pulls/') && path.split('/').length === 6 && method === 'GET') {
      const number = Number(path.split('/').at(-1));
      payload = openPullRequests.find(item => Number(item.number) === number);
    } else if (path.startsWith('/repos/owner/repo/pulls/') && path.split('/').length === 6 && method === 'PATCH') {
      const number = Number(path.split('/').at(-1));
      const item = openPullRequests.find(entry => Number(entry.number) === number);
      Object.assign(item, JSON.parse(options.body));
      payload = item;
    } else {
      throw new Error(`Unexpected mocked GitHub request: ${method} ${path}`);
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const status = await getElaWamyGitHubConnectionStatus();
  assert.equal(status.connected, true);
  assert.equal(status.totalFiles, 24);
  assert.equal(status.textFiles, 23);
  assert.equal(status.baseBranch, 'main');

  const snapshot = await getElaWamyGitHubRepositorySnapshot({ task: 'change flag and inspect C++ native module', includeContents: true, maxFiles: 16 });
  assert.equal(snapshot.reviewedFiles, 16);
  assert.ok(snapshot.contextText.includes('public/js/example.js'));
  assert.ok(snapshot.contextText.includes('public/creator.html'));
  assert.ok(snapshot.contextText.includes('cpp/main.cpp'));
  assert.ok(snapshot.contextText.includes('cpp/include/native.hpp'));
  assert.ok(snapshot.contextText.includes('cpp/CMakeLists.txt'));
  assert.ok(snapshot.contextText.includes('cpp/Makefile'));
  assert.ok(!snapshot.contextText.includes('firebase-config.generated.json'));

  const pr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'test-task-id',
    task: 'change flag',
    report: 'Approved test change',
    generateText: async () => JSON.stringify({
      summary: 'Enable the flag',
      test_plan: ['node --check public/js/example.js'],
      changes: [{
        path: 'public/js/example.js',
        summary: 'Turn flag on',
        replace: [{ old: 'const flag = false;', new: 'const flag = true;' }]
      }]
    })
  });
  assert.equal(pr.pullRequestNumber, 7);
  assert.equal(pr.pullRequestDraft, true);
  assert.equal(pr.baseBranch, 'main');
  assert.equal(pr.testsStatus, 'not_run');
  assert.ok(calls.some(call => call.path.endsWith('/pulls') && call.method === 'POST'));

  const cppPr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'cpp-source-create',
    task: 'Create a minimal C++20 source file in cpp/',
    report: 'The admin approved adding a native C++ source file.',
    generateText: async prompt => {
      assert.match(prompt, /C\+\+20/);
      assert.match(prompt, /cpp\//);
      return JSON.stringify({
        summary: 'Add a C++ native entry point',
        test_plan: ['npm run test:cpp'],
        changes: [{
          path: 'cpp/generated.cpp',
          summary: 'Add C++20 example source',
          create: '#include <iostream>\nint main() { std::cout << "ok\\n"; return 0; }\n'
        }]
      });
    }
  });
  assert.equal(cppPr.pullRequestDraft, true);
  assert.deepEqual(cppPr.changedFiles.map(file => file.path), ['cpp/generated.cpp']);

  // A create collision should trigger one corrective generation using current file contents.
  let existingFileAttempts = 0;
  const existingFilePr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'existing-file-collision-retry',
    task: 'update the creator page',
    report: 'The existing creator page needs a small update',
    generateText: async prompt => {
      existingFileAttempts++;
      if (existingFileAttempts === 1) {
        return JSON.stringify({
          summary: 'Update creator page',
          test_plan: ['Open /creator.html'],
          changes: [{ path: 'public/creator.html', summary: 'Update the creator page', create: '<!doctype html><html>new page</html>' }]
        });
      }
      assert.ok(prompt.includes('public/creator.html'));
      assert.ok(prompt.includes('Creator profile'));
      return JSON.stringify({
        summary: 'Update existing creator page',
        test_plan: ['Open /creator.html'],
        changes: [{ path: 'public/creator.html', summary: 'Update existing page', replace: [{ old: 'Creator profile', new: 'Creator page updated' }] }]
      });
    }
  });
  assert.equal(existingFileAttempts, 2, 'an existing-file create collision should trigger one corrective generation');
  assert.equal(existingFilePr.pullRequestDraft, true);
  assert.deepEqual(existingFilePr.changedFiles.map(file => file.path), ['public/creator.html']);



  // An existing text file omitted by the first 16-file snapshot must be fetched on demand.
  let missingSourceAttempts = 0;
  const missingSourcePr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'missing-source-context-retry',
    task: 'update target layout',
    report: 'Update the existing creator page without duplicating it',
    generateText: async prompt => {
      missingSourceAttempts++;
      if (missingSourceAttempts === 1) {
        assert.ok(!prompt.includes('Creator profile'));
        return JSON.stringify({
          summary: 'Update creator page',
          test_plan: ['Open /creator.html'],
          changes: [{ path: 'public/creator.html', summary: 'Update existing creator page', replace: [{ old: 'Creator profile', new: 'Creator layout updated' }] }]
        });
      }
      assert.ok(prompt.includes('EXISTING FILE: public/creator.html'));
      assert.ok(prompt.includes('Creator profile'));
      return JSON.stringify({
        summary: 'Update creator page from current source',
        test_plan: ['Open /creator.html'],
        changes: [{ path: 'public/creator.html', summary: 'Update the existing creator page', replace: [{ old: 'Creator profile', new: 'Creator layout updated' }] }]
      });
    }
  });
  assert.equal(missingSourceAttempts, 2, 'an existing file omitted from the first snapshot should trigger a source-context retry');
  assert.deepEqual(missingSourcePr.changedFiles.map(file => file.path), ['public/creator.html']);

  // Invalid exact anchors are corrected once against the current file before any Git write.
  let anchorCorrectionAttempts = 0;
  const anchorCorrectionPr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'exact-anchor-correction-retry',
    task: 'change flag',
    report: 'Enable the test flag using a precise source replacement',
    generateText: async prompt => {
      anchorCorrectionAttempts++;
      if (anchorCorrectionAttempts === 1) {
        return JSON.stringify({
          summary: 'Enable the flag',
          test_plan: ['node --check public/js/example.js'],
          changes: [{
            path: 'public/js/example.js',
            summary: 'Enable the flag',
            replace: [{ old: 'const flag = false; // stale context', new: 'const flag = true;' }]
          }]
        });
      }
      assert.ok(prompt.includes('CURRENT ORIGINAL SOURCE: public/js/example.js'));
      assert.ok(prompt.includes('const flag = false;'));
      return JSON.stringify({
        summary: 'Enable the flag using the current exact source',
        test_plan: ['node --check public/js/example.js'],
        changes: [{
          path: 'public/js/example.js',
          summary: 'Enable the flag',
          replace: [{ old: 'const flag = false;', new: 'const flag = true;' }]
        }]
      });
    }
  });
  assert.equal(anchorCorrectionAttempts, 2, 'a missing exact anchor should trigger one correction against current source');
  assert.equal(anchorCorrectionPr.pullRequestDraft, true);
  assert.deepEqual(anchorCorrectionPr.changedFiles.map(file => file.path), ['public/js/example.js']);

  // Invalid Gemini JSON is regenerated once rather than failing the whole task.
  let malformedJsonAttempts = 0;
  const malformedJsonPr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'malformed-json-retry',
    task: 'change flag',
    report: 'Enable the test flag',
    generateText: async prompt => {
      malformedJsonAttempts++;
      if (malformedJsonAttempts === 1) return '{"summary":"incomplete response","changes":[';
      assert.ok(prompt.includes('المخرجات السابقة'));
      return JSON.stringify({
        summary: 'Recover malformed plan',
        test_plan: ['node --check public/js/example.js'],
        changes: [{ path: 'public/js/example.js', summary: 'Enable flag', replace: [{ old: 'const flag = false;', new: 'const flag = true;' }] }]
      });
    }
  });
  assert.equal(malformedJsonAttempts, 2, 'malformed JSON should trigger one regeneration');
  assert.equal(malformedJsonPr.pullRequestDraft, true);

  // An empty plan is also regenerated once before the task is marked as failed.
  let emptyPlanAttempts = 0;
  const emptyPlanPr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'empty-plan-retry',
    task: 'change flag',
    report: 'Enable the test flag',
    generateText: async prompt => {
      emptyPlanAttempts++;
      if (emptyPlanAttempts === 1) return JSON.stringify({ summary: 'No changes', test_plan: [], changes: [] });
      assert.ok(prompt.includes('changes فارغة'));
      return JSON.stringify({
        summary: 'Recover empty plan',
        test_plan: ['node --check public/js/example.js'],
        changes: [{ path: 'public/js/example.js', summary: 'Enable flag', replace: [{ old: 'const flag = false;', new: 'const flag = true;' }] }]
      });
    }
  });
  assert.equal(emptyPlanAttempts, 2, 'an empty changes array should trigger one regeneration');
  assert.equal(emptyPlanPr.pullRequestDraft, true);

  // إعادة المهمة نفسها تسترجع PR السابق ولا تنشئ فرعًا أو PR جديدًا.
  const refsBeforeRetry = calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length;
  const pullsBeforeRetry = calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length;

  const recoveredPr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'test-task-id',
    task: 'change flag',
    report: 'Approved test change'
  });

  assert.equal(recoveredPr.pullRequestNumber, pr.pullRequestNumber);
  assert.equal(recoveredPr.lastCommitSha, pr.lastCommitSha);
  assert.equal(
    calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length,
    refsBeforeRetry,
    'retry must not create another branch'
  );
  assert.equal(
    calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length,
    pullsBeforeRetry,
    'retry must not create another pull request'
  );

  // A retry skips only the superseded PR and creates a fresh draft from main.
  const replacementPr = await createElaWamyGitHubDraftPullRequest({
    taskId: 'test-task-id',
    task: 'change flag',
    report: 'Rebuild the same task on the latest main branch',
    supersededPullRequestNumber: pr.pullRequestNumber,
    generateText: async () => JSON.stringify({
      summary: 'Rebuild the flag change on main',
      test_plan: ['node --check public/js/example.js'],
      changes: [{
        path: 'public/js/example.js',
        summary: 'Apply change on current main',
        replace: [{ old: 'const flag = false;', new: 'const flag = true;' }]
      }]
    })
  });
  assert.notEqual(replacementPr.pullRequestNumber, pr.pullRequestNumber);
  assert.notEqual(replacementPr.branch, pr.branch);
  assert.equal(replacementPr.baseBranch, 'main');
  assert.equal(replacementPr.pullRequestDraft, true);
  const { closeElaWamyGitHubSupersededDraftPullRequest } = await import('../server/ai-team-github.js');
  const closedOldPr = await closeElaWamyGitHubSupersededDraftPullRequest({
    pullRequestNumber: pr.pullRequestNumber,
    expectedHeadSha: pr.lastCommitSha,
    expectedBranch: pr.branch
  });
  assert.equal(closedOldPr.state, 'closed');

  // مهمتان تتشابهان في أول 12 حرفًا يجب أن تبقيا منفصلتين.
  const collisionGenerator = async () => JSON.stringify({
    summary: 'Enable the flag',
    test_plan: [],
    changes: [{
      path: 'public/js/example.js',
      summary: 'Turn flag on',
      replace: [{ old: 'const flag = false;', new: 'const flag = true;' }]
    }]
  });

  const collisionPrA = await createElaWamyGitHubDraftPullRequest({
    taskId: 'abcdefghijkl-one',
    task: 'change flag',
    report: 'First task',
    generateText: collisionGenerator
  });

  assert.match(collisionPrA.branch, /^ai-team\/task-[a-f0-9]{64}-/);

  const refsAfterA = calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length;
  const pullsAfterA = calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length;

  const collisionPrB = await createElaWamyGitHubDraftPullRequest({
    taskId: 'abcdefghijkl-two',
    task: 'change flag',
    report: 'Second task',
    generateText: collisionGenerator
  });

  assert.match(collisionPrB.branch, /^ai-team\/task-[a-f0-9]{64}-/);
  assert.notEqual(collisionPrA.branch, collisionPrB.branch);
  assert.notEqual(collisionPrA.pullRequestNumber, collisionPrB.pullRequestNumber);

  assert.equal(
    calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length,
    refsAfterA + 1
  );
  assert.equal(
    calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length,
    pullsAfterA + 1
  );

  const beforeUnsafeRefs = calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length;
  const beforeUnsafePulls = calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length;
  await assert.rejects(() => createElaWamyGitHubDraftPullRequest({
    taskId: 'unsafe-task-id',
    task: 'change security rules',
    report: 'Approved test change',
    generateText: async () => JSON.stringify({
      summary: 'Change Firestore rules',
      test_plan: [],
      changes: [{ path: 'firestore.rules', summary: 'Unsafe change', replace: [{ old: "rules_version = '2';", new: "rules_version = '3';" }] }]
    })
  }), /explicitly requests a Firestore rules task/);
  assert.equal(calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length, beforeUnsafeRefs, 'unsafe changes must not create a branch');
  assert.equal(calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length, beforeUnsafePulls, 'unsafe changes must not create a pull request');

  const refsBeforeWorkflow = calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length;
  const pullsBeforeWorkflow = calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length;
  await assert.rejects(() => createElaWamyGitHubDraftPullRequest({
    taskId: 'workflow-task-id',
    task: 'add an automatic deployment workflow',
    report: 'Approved test change',
    generateText: async () => JSON.stringify({
      summary: 'Add workflow',
      test_plan: [],
      changes: [{ path: '.github/workflows/deploy.yml', summary: 'Workflow', create: 'name: deploy\n' }]
    })
  }), /blocked or duplicate file path/);
  assert.equal(calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length, refsBeforeWorkflow, 'AI must never create or change GitHub Actions workflows');
  assert.equal(calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length, pullsBeforeWorkflow, 'blocked workflows must not create a pull request');

  const refsBeforeApprovedScope = calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length;
  const pullsBeforeApprovedScope = calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length;
  await assert.rejects(() => createElaWamyGitHubDraftPullRequest({
    taskId: 'approved-proposal-scope',
    task: 'change public/js/example.js for this approved proactive proposal',
    report: 'The admin approved only public/creator.html.',
    allowedPaths: ['public/creator.html'],
    generateText: async () => JSON.stringify({
      summary: 'Change a file outside the approved scope',
      test_plan: ['Run the UI tests'],
      changes: [{
        path: 'public/js/example.js',
        summary: 'Unapproved path',
        replace: [{ old: 'const flag = false;', new: 'const flag = true;' }]
      }]
    })
  }), /outside the admin-approved proactive proposal scope/);
  assert.equal(calls.filter(call => call.path.endsWith('/git/refs') && call.method === 'POST').length, refsBeforeApprovedScope, 'an out-of-scope proposal must not create a branch');
  assert.equal(calls.filter(call => call.path.endsWith('/pulls') && call.method === 'POST').length, pullsBeforeApprovedScope, 'an out-of-scope proposal must not create a pull request');



  // فحص ناجح على SHA نفسه يُقبل حتى لو بدأ قبل طلب المراجعة النهائية.
  const checkSha = 'a'.repeat(40);
  mockedCheckRuns = [
    {
      id: 101,
      name: 'Project and AI Team Checks',
      head_sha: checkSha,
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-01T08:00:00Z',
      completed_at: '2026-12-01T08:03:00Z',
      app: { id: 1, slug: 'github-actions' }
    },
    {
      id: 102,
      name: 'Additional Check',
      head_sha: checkSha,
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-01T08:01:00Z',
      completed_at: '2026-12-01T08:04:00Z',
      app: { id: 1, slug: 'github-actions' }
    },
    {
      id: 999,
      name: 'Project and AI Team Checks',
      head_sha: 'b'.repeat(40),
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-01T08:05:00Z',
      app: { id: 1, slug: 'github-actions' }
    }
  ];

  const passedChecks = await getElaWamyGitHubPullRequestChecks({
    headSha: checkSha,
    baselineCheckIds: ['101', '102']
  });
  assert.equal(passedChecks.status, 'passed');
  assert.equal(passedChecks.requiredCheck, 'Project and AI Team Checks');
  assert.deepEqual(passedChecks.checkRunIds, ['101', '102']);

  // أحدث محاولة ما زالت تعمل؛ لا يجوز اعتبار المحاولة القديمة نجاحًا نهائيًا.
  mockedCheckRuns = [
    {
      id: 103,
      name: 'Project and AI Team Checks',
      head_sha: checkSha,
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-01T08:00:00Z',
      app: { id: 1, slug: 'github-actions' }
    },
    {
      id: 104,
      name: 'Project and AI Team Checks',
      head_sha: checkSha,
      status: 'in_progress',
      conclusion: null,
      started_at: '2026-12-01T09:00:00Z',
      app: { id: 1, slug: 'github-actions' }
    }
  ];

  const pendingChecks = await getElaWamyGitHubPullRequestChecks({ headSha: checkSha });
  assert.equal(pendingChecks.status, 'pending');
  assert.deepEqual(pendingChecks.checkRunIds, ['104']);

  // فشل الفحص الأساسي يجب أن يمنع الموافقة النهائية.
  mockedCheckRuns = [
    {
      id: 105,
      name: 'Project and AI Team Checks',
      head_sha: checkSha,
      status: 'completed',
      conclusion: 'failure',
      started_at: '2026-12-01T09:10:00Z',
      app: { id: 1, slug: 'github-actions' }
    }
  ];

  const failedChecks = await getElaWamyGitHubPullRequestChecks({ headSha: checkSha });
  assert.equal(failedChecks.status, 'failed');
  assert.equal(failedChecks.failedCheck, 'Project and AI Team Checks');

  // نجاح فحص على SHA مختلف لا يثبت نجاح النسخة المطلوبة.
  mockedCheckRuns = [
    {
      id: 106,
      name: 'Project and AI Team Checks',
      head_sha: 'b'.repeat(40),
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-01T09:20:00Z',
      app: { id: 1, slug: 'github-actions' }
    }
  ];

  const wrongShaChecks = await getElaWamyGitHubPullRequestChecks({ headSha: checkSha });
  assert.equal(wrongShaChecks.status, 'pending');
  assert.equal(wrongShaChecks.requiredCheck, '');

  console.log('AI Team CI check-run tests passed: same-SHA success, latest attempt pending, failure, and different-SHA rejection.');

  // نجاح أحدث إعادة تشغيل يجب أن يتجاوز فشل المحاولة الأقدم.
  mockedCheckRuns = [
    {
      id: 107,
      name: 'Project and AI Team Checks',
      head_sha: checkSha,
      status: 'completed',
      conclusion: 'failure',
      started_at: '2026-12-01T08:00:00Z',
      app: { id: 1, slug: 'github-actions' }
    },
    {
      id: 108,
      name: 'Project and AI Team Checks',
      head_sha: checkSha,
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-01T09:00:00Z',
      app: { id: 1, slug: 'github-actions' }
    }
  ];

  const rerunChecks = await getElaWamyGitHubPullRequestChecks({ headSha: checkSha });
  assert.equal(rerunChecks.status, 'passed');
  assert.deepEqual(rerunChecks.checkRunIds, ['108']);

  console.log('AI team GitHub checks passed: repository indexing, secret-config exclusion, protected security/workflow paths, exact text replacement, isolated branch, and draft PR only.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
