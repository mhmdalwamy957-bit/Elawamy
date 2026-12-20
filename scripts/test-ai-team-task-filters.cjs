'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
const start = source.indexOf('function filterTeamTaskItems(');
assert.ok(start >= 0, 'The admin UI must define its pure task-filter function.');
const endMarker = '\n}\n\nfunction filterAndRenderTeamTasks';
const markerIndex = source.indexOf(endMarker, start);
assert.ok(markerIndex > start, 'The filter function must have a complete body.');
const functionSource = source.slice(start, markerIndex + 2);
const filterTeamTaskItems = Function('return (' + functionSource + ')')();

const items = [
  { id: 'task-1', task: 'تطوير صفحة الدخول', status: 'pending_review', source: 'admin_request' },
  { id: 'task-2', proposal: { title: 'تحسين الإشعارات', priorityScore: { total: 91 } }, status: 'pending_review', source: 'scheduled_proposal', createdAt: '2026-12-20T10:00:00.000Z' },
  { id: 'task-3', task: 'إصلاح الدفع', status: 'rejected', source: 'admin_request' },
  { id: 'task-4', task: 'صيانة الموقع', status: 'deployed', source: 'scheduled_proposal' },
  { id: 'task-5', proposal: { title: 'تحديث مؤجل', priorityScore: { total: 70 } }, status: 'pending_review', source: 'scheduled_proposal', createdAt: '2026-12-18T12:00:00.000Z' }
];

assert.deepEqual(filterTeamTaskItems(items, { query: 'الإشعارات' }).map(x => x.id), ['task-2']);
assert.deepEqual(filterTeamTaskItems(items, { query: 'TASK-3' }).map(x => x.id), ['task-3']);
assert.deepEqual(filterTeamTaskItems(items, { status: 'pending_review' }).map(x => x.id), ['task-1', 'task-2', 'task-5']);
assert.deepEqual(filterTeamTaskItems(items, { source: 'scheduled_proposal' }).map(x => x.id), ['task-2', 'task-4', 'task-5']);
assert.deepEqual(filterTeamTaskItems(items, { status: 'pending_review', source: 'scheduled_proposal' }).map(x => x.id), ['task-2', 'task-5']);
assert.deepEqual(filterTeamTaskItems(items, { query: 'not-found' }), []);
assert.deepEqual(filterTeamTaskItems(null), []);
const now = Date.parse('2026-12-20T12:00:00.000Z');
assert.deepEqual(filterTeamTaskItems(items, { quickView: 'pending', now }).map(x => x.id), ['task-1', 'task-2', 'task-5']);
assert.deepEqual(filterTeamTaskItems(items, { quickView: 'high', now }).map(x => x.id), ['task-2']);
assert.deepEqual(filterTeamTaskItems(items, { quickView: 'overdue', now }).map(x => x.id), ['task-5']);
assert.deepEqual(filterTeamTaskItems(items, { quickView: 'published', now }).map(x => x.id), ['task-4']);
assert.deepEqual(filterTeamTaskItems(items, { quickView: 'rejected', now }).map(x => x.id), ['task-3']);

assert.match(source, /allTeamTasks = Array\.isArray\(tasks\) \? tasks\.slice\(\) : \[\]/);
assert.match(source, /filterAndRenderTeamTasks\(\);/);
console.log('AI Team task filtering tests passed: Arabic title, task ID, status, source, combined filters and empty states.');
