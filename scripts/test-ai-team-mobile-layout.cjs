'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const htmlPath = path.join(__dirname, '..', 'public', 'ai-team-admin.html');
const html = fs.readFileSync(htmlPath, 'utf8');

assert.match(html, /name="viewport" content="width=device-width,initial-scale=1"/, 'admin page must use the device viewport');
assert.match(html, /Oppo A15 \/ compact Android phones/, 'dedicated compact-phone responsive rules must be present');

const mobileBlock = html.match(/@media\s*\(max-width:\s*600px\)\s*\{([\s\S]*?)\n\s*\}\s*@media\s*\(max-width:\s*380px\)/);
assert.ok(mobileBlock, 'mobile layout rules for screens up to 600px must exist');
const css = mobileBlock[1];

for (const [pattern, message] of [
  [/overflow-x:\s*clip/, 'the page must not scroll horizontally'],
  [/\.site-header nav\s*\{[\s\S]*?display:\s*flex\s*!important/, 'mobile navigation must remain visible and usable'],
  [/\.team-shell\s*\{[\s\S]*?width:\s*100%/, 'the dashboard shell must fit the phone width'],
  [/\.team-row,[\s\S]*?\.team-card-actions,[\s\S]*?\.team-account-search\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/, 'actions and search controls must stack on phones'],
  [/\.team-form input,[\s\S]*?min-height:\s*48px/, 'form controls must have comfortable touch height'],
  [/\.team-insights-grid\s*\{[\s\S]*?repeat\(2,\s*minmax\(0,\s*1fr\)\)/, 'insight cards must use a compact two-column grid'],
  [/\.team-code\s*\{[\s\S]*?overflow-x:\s*auto/, 'long code must scroll inside its own panel'],
  [/\.team-account-row\s*\{[\s\S]*?flex-direction:\s*column/, 'account cards must stack vertically']
]) {
  assert.match(css, pattern, message);
}

console.log('AI Team Oppo A15 mobile layout tests passed.');
