const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const renderAccess = page.match(/  function renderAccess\(\).*$/m)[0];
const startCheckout = page.match(/  async function startCheckout\(event\).*$/m)[0];
const message = 'Sign in or create an account first — then tap UNLOCK AIM SYNC • £9.99 to pay';

function harness({ signedIn = false, paid = false, paymentReady = true } = {}) {
  const elements = {};
  const calls = [];
  function $(id) {
    if (!elements[id]) {
      const classes = new Set();
      elements[id] = {
        id, textContent: '', disabled: false,
        classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), contains: (name) => classes.has(name) },
        querySelector: () => ({}),
      };
    }
    return elements[id];
  }
  const context = {
    $, currentUser: signedIn ? { id: 'user', email: 'user@example.test' } : null,
    isPro: paid, paymentReady, sessionSequence: 0, accessToken: 'session',
    CHECKOUT_URL: 'https://example.test/checkout', SUPABASE_KEY: 'public',
    location: { href: 'https://example.test/', assign: (url) => calls.push(url) },
    fetch: async (...args) => { calls.push(args); return { ok: true, json: async () => ({ url: 'https://example.test/stripe' }) }; },
    clearNotice() {}, notice() {}, snack() {},
  };
  vm.createContext(context);
  vm.runInContext(`${renderAccess}\n${startCheckout}`, context);
  return { context, elements, calls, $ };
}

test('both unlock buttons show the steps and have a nearby status message', () => {
  for (const [button, status] of [['buyBtn', 'buyMessage'], ['paywallBuyBtn', 'paywallBuyMessage']]) {
    assert.match(page, new RegExp(`1 Sign in — 2 Pay £9\\.99 — 3 Unlock</p><button id="${button}"[^>]*>UNLOCK AIM SYNC • £9\\.99</button><p id="${status}"[^>]*role="status"`));
  }
  assert.match(page, /Your aim isn't bad\.<br>It's unsynced\./);
  assert.match(page, /Independent tool\. Not affiliated with Activision\./);
});

test('hero and shop use a coach placeholder and written captions', () => {
  const hero = page.match(/<section class="hero">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(hero);
  assert.match(hero, /class="coach-art"/);
  assert.match(hero, /PAUL COACH ART/);
  assert.match(hero, /Image placeholder only/);
  assert.match(hero, /Paul · adult cartoon coach with headset/);
  assert.match(hero, /Awaiting owner approval/);
  assert.match(hero, /Alright, let's sync that aim\./);
  assert.doesNotMatch(hero, /<img\b/i);
  assert.match(page, /Sign in first, then we sort your settings\./);
  assert.match(page, /No messing — pay once, unlock the lot\./);
  assert.match(page, /<div id="paywall"[\s\S]*?Locked till paid — that's how it stays\.[\s\S]*?<div id="app"/);
  assert.doesNotMatch(page, /lad/i);
  assert.match(page, /\.coach-crosshair\{[^}]*border-radius:50%/);
  assert.match(page, /@media\(max-width:420px\)/);
  assert.match(page, /\.coach-row\{[^}]*minmax\(0/);
  assert.match(page, /\.paywall-inner\{position:static/);
});

test('signed-out clicks show the message at the selected button without checkout', async () => {
  const app = harness();
  app.context.renderAccess();
  assert.equal(app.$('paywall').classList.contains('hidden'), false);
  assert.equal(app.$('app').classList.contains('show'), false);
  for (const [button, status, other] of [['buyBtn', 'buyMessage', 'paywallBuyMessage'], ['paywallBuyBtn', 'paywallBuyMessage', 'buyMessage']]) {
    assert.equal(app.$(button).disabled, false);
    await app.context.startCheckout({ currentTarget: app.$(button) });
    assert.equal(app.$(status).textContent, message);
    assert.equal(app.$(other).textContent, '');
    assert.equal(app.calls.length, 0);
  }
  app.context.currentUser = { id: 'user' };
  app.context.renderAccess();
  assert.equal(app.$('paywallBuyMessage').textContent, '');
  assert.equal(app.$('app').classList.contains('show'), false);
});

test('signed-in checkout and verified access keep their existing gates', async () => {
  const app = harness({ signedIn: true });
  app.context.renderAccess();
  await app.context.startCheckout({ currentTarget: app.$('buyBtn') });
  assert.equal(app.calls.length, 2);
  assert.equal(app.calls[0][0], 'https://example.test/checkout');
  assert.equal(app.calls[1], 'https://example.test/stripe');
  assert.equal(app.$('app').classList.contains('show'), false);

  const paid = harness({ signedIn: true, paid: true });
  paid.context.renderAccess();
  assert.equal(paid.$('app').classList.contains('show'), true);
  assert.equal(paid.$('buyBtn').disabled, true);

  const unavailable = harness({ paymentReady: false });
  unavailable.context.renderAccess();
  assert.equal(unavailable.$('buyBtn').disabled, true);
  assert.equal(unavailable.$('paywallBuyBtn').disabled, true);
});
