'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'ai-team-admin.html'),
  'utf8'
);

assert.match(html, /name="viewport" content="width=device-width,initial-scale=1"/);
const marker = '/* Oppo A15 / compact Android phones';
const markerIndex = html.indexOf(marker);
assert.notEqual(markerIndex, -1, 'dedicated compact-phone responsive rules must be present');

const mediaStart = html.indexOf('@media (max-width: 600px)', markerIndex);
const mediaOpen = html.indexOf('{', mediaStart);
assert.ok(mediaStart > markerIndex && mediaOpen > mediaStart, 'mobile media query must exist');

function readBalancedBlock(source, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex + 1, index);
    }
  }
  throw new Error('Unclosed CSS block');
}

function readRule(css, selector) {
  const index = css.indexOf(selector);
  assert.notEqual(index, -1, 'Missing responsive rule: ' + selector);
  const open = css.indexOf('{', index);
  assert.ok(open > index, 'Missing declaration block for: ' + selector);
  return readBalancedBlock(css, open);
}

const css = readBalancedBlock(html, mediaOpen);
assert.match(readRule(css, 'html,\n      body'), /overflow-x:\s*clip/);
assert.match(readRule(css, '.site-header nav'), /display:\s*flex\s*!important/);
assert.match(readRule(css, '.team-shell'), /width:\s*100%/);
assert.match(
  readRule(css, '.team-row,\n      .team-card-actions,\n      .team-account-search'),
  /grid-template-columns:\s*minmax\(0,\s*1fr\)/
);
assert.match(readRule(css, '.team-form input'), /min-height:\s*48px/);
assert.match(readRule(css, '.team-insights-grid'), /repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
assert.match(readRule(css, '.team-code {'), /overflow-x:\s*auto/);
assert.match(readRule(css, '.team-account-row {'), /flex-direction:\s*column/);

console.log('AI Team Oppo A15 mobile layout tests passed.');
