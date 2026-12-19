const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const testEmail = ['buyer', 'example.test'].join('@');
const functions = ['sendPasswordReset', 'showExpiredPasswordReset', 'handlePasswordRecovery', 'saveNewPassword']
  .map((name) => page.match(new RegExp(`^  (?:async )?function ${name}\\(\\).*$`, 'm'))?.[0]);

function harness({ email = '', location = {}, response = { ok: true, status: 200 } } = {}) {
  const elements = {};
  const messages = [];
  const calls = [];
  let tokensCleared = false;
  const pageLocation = { pathname: '/Randa/', search: '', hash: '', ...location };
  const element = (id) => {
    if (!elements[id]) {
      const classes = new Set();
      elements[id] = {
        value: id === 'email' ? email : '',
        disabled: false,
        classList: {
          add: (name) => classes.add(name),
          remove: (name) => classes.delete(name),
          contains: (name) => classes.has(name),
          toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
        },
      };
    }
    return elements[id];
  };
  const context = {
    $: element,
    document: { getElementById: element },
    location: pageLocation,
    history: { replaceState: (_state, _title, url) => {
      pageLocation.pathname = url;
      pageLocation.search = '';
      pageLocation.hash = '';
    } },
    URLSearchParams,
    RECOVERY_REDIRECT_URL: 'https://pmnow6851-cyber.github.io/Randa/',
    encodeURIComponent,
    recoveryToken: '',
    currentUser: { id: 'existing-user' },
    isPro: true,
    saveTokens: (tokens) => { tokensCleared = tokens === null; },
    api: async (...args) => { calls.push(args); return response; },
    clearNotice() {},
    notice: (message, type) => messages.push({ message, type }),
    renderAccess: () => element('authForm').classList.toggle('hidden', Boolean(context.currentUser)),
  };
  vm.createContext(context);
  vm.runInContext(functions.join('\n'), context);
  return { context, calls, element, messages, pageLocation, tokensCleared: () => tokensCleared };
}

test('account panel puts an easy-to-tap forgot-password action under the password field', () => {
  assert.match(page, /id="password"[\s\S]*?<button id="forgotPasswordBtn"[^>]*>Forgot password\?<\/button>/);
  assert.match(page, /id="passwordResetForm"/);
  assert.match(page, /id="savePasswordBtn"/);
});

test('reset request requires the email and uses only Supabase Auth with the generic success message', async () => {
  const missingEmail = harness();
  await missingEmail.context.sendPasswordReset();
  assert.equal(missingEmail.calls.length, 0);
  assert.equal(missingEmail.messages.at(-1).message, 'Enter your email first.');

  const app = harness({ email: testEmail });
  await app.context.sendPasswordReset();
  assert.match(app.calls[0][0], /^\/auth\/v1\/recover\?redirect_to=/);
  assert.equal(app.calls[0][1].method, 'POST');
  assert.deepEqual(JSON.parse(app.calls[0][1].body), { email: testEmail });
  assert.equal(app.messages.at(-1).message, 'Reset email sent. Check your inbox and spam.');
  assert.equal(app.messages.at(-1).type, 'ok');
});

test('reset request failures do not disclose whether the email is registered', async () => {
  const app = harness({
    email: testEmail,
    response: { ok: false, status: 422 },
  });
  await app.context.sendPasswordReset();
  assert.equal(app.messages.at(-1).message, 'Could not send reset email. Please try again.');
  assert.doesNotMatch(app.messages.at(-1).message, /registered|account exists|not found/i);
});

test('recovery link sets a new password through Supabase Auth and returns to sign-in', async () => {
  const app = harness({
    location: { hash: '#access_token=recovery-token&type=recovery' },
    response: { ok: true, status: 200 },
  });
  app.context.handlePasswordRecovery();
  assert.equal(app.context.recoveryToken, 'recovery-token');
  assert.equal(app.element('authForm').classList.contains('hidden'), true);
  assert.equal(app.element('passwordResetForm').classList.contains('hidden'), false);
  assert.equal(app.pageLocation.hash, '');

  app.element('newPassword').value = 'a-new-password';
  await app.context.saveNewPassword();
  assert.equal(app.calls[0][0], '/auth/v1/user');
  assert.equal(app.calls[0][1].method, 'PUT');
  assert.equal(app.calls[0][1].headers.authorization, ['Bearer', 'recovery-token'].join(' '));
  assert.deepEqual(JSON.parse(app.calls[0][1].body), { password: 'a-new-password' });
  assert.equal(app.element('passwordResetForm').classList.contains('hidden'), true);
  assert.equal(app.element('newPassword').value, '');
  assert.equal(app.context.currentUser, null);
  assert.equal(app.context.isPro, false);
  assert.equal(app.tokensCleared(), true);
  assert.equal(app.element('authForm').classList.contains('hidden'), false);
  assert.equal(app.messages.at(-1).message, 'Password reset. Return to the shop and sign in.');
});

test('expired recovery links show a plain retry message and discard the URL token', () => {
  const app = harness({
    location: { hash: '#error=access_denied&error_code=otp_expired' },
  });
  app.context.handlePasswordRecovery();
  assert.equal(app.context.recoveryToken, '');
  assert.equal(app.pageLocation.hash, '');
  assert.equal(app.messages.at(-1).message, 'Link expired. Request a new one.');
  assert.equal(app.messages.at(-1).type, 'bad');
});
