'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
const start = source.indexOf('function filterTeamTaskItems(');
assert.ok(start >= 0, 'The admin UI must define its pure task-filter function.');

let depth = 0;
let end = -1;
let inSingle = false;
let inDouble = false;
let inTemplate = false;
let escaped = false;
let opened = false;
for (let i = start; i < source.length; i += 1) {
  const ch = source[i];
  if (escaped) { escaped = false; continue; }
  if (ch === '\\' && (inSingle || inDouble || inTemplate)) { escaped = true; continue; }
  if (!inDouble && !inTemplate && ch === "'" ) { inSingle = !inSingle; continue; }
  if (!inSingle && !inTemplate && ch === '"') { inDouble = !inDouble; continue; }
  if (!inSingle && !inDouble && ch === '`') { inTemplate = !inTemplate; continue; }
  if (inSingle || inDouble || inTemplate) continue;
  if (ch === '{') { depth += 1; opened = true; }
  if (ch === '}') {
    depth -= 1;
    if (opened && depth === 0) { end = i + 1; break; }
  }
}
assert.ok(end > start, 'The filter function must have a complete body.');
const filterTeamTaskItems = Function('return (' + source.slice(start, end) + ');')();

const items = [
  { id: 'task-1', task: 'تطوير صفحة الدخول', status: 'pending_review', source: 'admin_request' },
  { id: 'task-2', proposal: { title: 'تحسين الإشعارات' }, status: 'pending_review', source: 'scheduled_proposal' },
  { id: 'task-3', task: 'إصلاح الدفع', status: 'rejected', source: 'admin_request' },
  { id: 'task-4', task: 'صيانة الموقع', status: 'deployed', source: 'scheduled_proposal' }
];

assert.deepEqual(filterTeamTaskItems(items, { query: 'الإشعارات' }).map(x => x.id), ['task-2']);
assert.deepEqual(filterTeamTaskItems(items, { query: 'TASK-3' }).map(x => x.id), ['task-3']);
assert.deepEqual(filterTeamTaskItems(items, { status: 'pending_review' }).map(x => x.id), ['task-1', 'task-2']);
assert.deepEqual(filterTeamTaskItems(items, { source: 'scheduled_proposal' }).map(x => x.id), ['task-2', 'task-4']);
assert.deepEqual(filterTeamTaskItems(items, { status: 'pending_review', source: 'scheduled_proposal' }).map(x => x.id), ['task-2']);
assert.deepEqual(filterTeamTaskItems(items, { query: 'not-found' }), []);
assert.deepEqual(filterTeamTaskItems(null), []);

assert.match(source, /allTeamTasks = Array\.isArray\(tasks\) \? tasks\.slice\(\) : \[\]/);
assert.match(source, /filterAndRenderTeamTasks\(\);/);
console.log('AI Team task filtering tests passed: Arabic title, task ID, status, source, combined filters and empty states.');
