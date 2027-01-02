const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const functions = ['authError', 'signUp', 'signIn', 'restoreSession', 'handleEmailConfirmation']
  .map((name) => page.match(new RegExp(`^  (?:async )?function ${name}\\(.*$`, 'm'))?.[0]).join('\n');

function harness({ response = { ok: true, json: async () => ({ id: 'user' }) }, user = { id: 'user' }, entitlement = false } = {}) {
  const elements = { email: { value: 'buyer@example.test' }, password: { value: 'strong-password' } };
  const calls = [], messages = [];
  const location = { pathname: '/Randa/', hash: '' };
  const context = {
    $: (id) => elements[id] ||= { disabled: false },
    RECOVERY_REDIRECT_URL: 'https://pmnow6851-cyber.github.io/Randa/',
    sessionSequence: 0, currentUser: null, isPro: false,
    api: async (...args) => { calls.push(args); if (response instanceof Error) throw response; return response; },
    saveTokens: (data) => calls.push(['tokens', data]),
    showResend: () => calls.push(['resend']),
    getUser: async () => user,
    checkEntitlement: async () => { if (entitlement instanceof Error) throw entitlement; context.isPro = entitlement; },
    renderAccess: () => calls.push(['render']),
    loadProfile() {}, requestCalculation: async () => {},
    clearAuthNotice() {},
    authNotice: (message, type) => messages.push({ message, type }),
    location, URLSearchParams,
    history: { replaceState: () => { location.hash = ''; } },
  };
  vm.createContext(context);
  vm.runInContext(functions, context);
  return { context, elements, calls, messages, location };
}

test('account feedback is visible beside the form and announced', () => {
  assert.match(page, /id="passwordResetForm"[\s\S]*?id="authNotice" class="notice" role="status" aria-live="polite"/);
});

test('sign-up uses the shop account endpoint and never grants paid access', async () => {
  const app = harness({ response: { ok: true, status: 200, json: async () => ({ created: true }) } });
  await app.context.signUp();
  assert.equal(app.calls[0][0], '/functions/v1/create-account');
  assert.deepEqual(JSON.parse(app.calls[0][1].body), { email: 'buyer@example.test', password: 'strong-password' });
  assert.match(app.messages.at(-1).message, /account created.*sign in/i);
  assert.equal(app.elements.signUpBtn.disabled, false);
  assert.equal(app.context.isPro, false);

  const taken = harness({ response: { ok: false, status: 409, json: async () => ({ code: 'email_exists' }) } });
  await taken.context.signUp();
  assert.match(taken.messages.at(-1).message, /already registered/i);

  const busy = harness({ response: { ok: false, status: 429, json: async () => ({ code: 'over_request_rate_limit' }) } });
  await busy.context.signUp();
  assert.match(busy.messages.at(-1).message, /wait 10 minutes/i);
});

test('sign-up reports a signed-in account only after restoring its session', async () => {
  const response = { ok: true, json: async () => ({ access_token: 'test-token' }) };
  const app = harness({ response });
  await app.context.signUp();
  assert.match(app.messages.at(-1).message, /account created and signed in/i);
  assert.equal(app.context.currentUser.id, 'user');
  assert.equal(app.context.isPro, false);

  const failed = harness({ response, user: null });
  await failed.context.signUp();
  assert.equal(failed.messages.at(-1).type, 'bad');
  assert.equal(failed.context.isPro, false);
});

test('sign-in restores the account and fails closed if entitlement lookup fails', async () => {
  const response = { ok: true, json: async () => ({ access_token: 'test-token' }) };
  const paid = harness({ response, entitlement: true });
  await paid.context.signIn();
  assert.match(paid.messages.at(-1).message, /paid access restored/i);
  assert.equal(paid.elements.signInBtn.disabled, false);

  const unavailable = harness({ response, entitlement: new Error('offline') });
  await unavailable.context.signIn();
  assert.match(unavailable.messages.at(-1).message, /^Signed in/);
  assert.equal(unavailable.context.isPro, false);

  const noUser = harness({ response, user: null });
  await noUser.context.signIn();
  assert.equal(noUser.messages.at(-1).type, 'bad');
  assert.equal(noUser.context.currentUser, null);
});

test('auth errors and network failures have plain messages', async () => {
  for (const [code, expected] of [
    ['email_not_confirmed', /confirm your email/i],
    ['weak_password', /password is too weak/i],
    ['user_already_exists', /already registered/i],
    ['invalid_credentials', /incorrect email or password/i],
  ]) {
    const app = harness({ response: { ok: false, json: async () => ({ code }) } });
    await app.context.signIn();
    assert.match(app.messages.at(-1).message, expected);
    assert.equal(app.messages.at(-1).type, 'bad');
    assert.equal(app.calls.some(([name]) => name === 'resend'), code === 'email_not_confirmed');
  }
  const short = harness();
  short.elements.password.value = 'short';
  await short.context.signUp();
  assert.match(short.messages.at(-1).message, /at least 8 characters/);
  assert.equal(short.calls.length, 0);

  const offline = harness({ response: new Error('offline') });
  await offline.context.signIn();
  assert.match(offline.messages.at(-1).message, /could not complete sign-in/i);
  assert.equal(offline.elements.signInBtn.disabled, false);
});

test('confirmation clears the URL token and asks the customer to sign in', () => {
  const app = harness();
  app.location.hash = '#access_token=test-token&type=signup';
  assert.equal(app.context.handleEmailConfirmation(), true);
  assert.equal(app.location.hash, '');
  assert.match(app.messages.at(-1).message, /email confirmed.*sign in/i);
  assert.equal(app.context.isPro, false);
  assert.equal(app.calls.length, 0);
});
