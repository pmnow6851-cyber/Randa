const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'hq.html'), 'utf8');
const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('Sync HQ starts locked and only opens after a paid check', () => {
  assert.match(page, /<div id="hub" hidden>/);
  const enter = page.match(/async function enter\(\)[\s\S]*?\n enter\(\);|async function enter\(\)[\s\S]*?\nenter\(\);/)[0];
  assert.ok(enter.indexOf("e.status!=='active'") < enter.indexOf('open=true'));
  assert.equal(page.match(/open=true/g).length, 1);
});

test('Sync HQ gets values from the protected engines, not a local formula', () => {
  assert.match(page, /functions\/v1\/calculate-aim-sync/);
  assert.match(page, /functions\/v1\/generate-gunsmith/);
  assert.doesNotMatch(page, /camScale|fireScale|gyroScale|sample numbers|preview/i);
});

test('Sync HQ shares the shop sign-in keys and account deletion clears it', () => {
  for (const key of ['RANDA_AUTH_TOKEN_V1', 'RANDA_REFRESH_TOKEN_V1', 'RANDA_AIM_PROFILE_V5', 'RANDA_SYNC_HQ_V1']) {
    assert.ok(page.includes(key) && home.includes(key), key);
  }
  assert.match(home, /localStorage\.removeItem\(HQ_KEY\)/);
  assert.match(home, /href="\.\/hq\.html"/);
});
