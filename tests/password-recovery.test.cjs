const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const testEmail = ['buyer', 'example.test'].join('@');
const functions = ['sendPasswordReset', 'showResend', 'resendConfirmation', 'showExpiredEmailLink', 'showExpiredPasswordReset', 'handlePasswordRecovery', 'saveNewPassword', 'renderAccess']
  .map((name) => page.match(new RegExp(`^  (?:async )?function ${name}\\(\\).*$`, 'm'))?.[0]);
const recoveryRedirect = page.match(/const RECOVERY_REDIRECT_URL='([^']+)'/)?.[1];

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
        querySelector: () => ({}),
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
    RECOVERY_REDIRECT_URL: recoveryRedirect,
    encodeURIComponent,
    recoveryToken: '',
    currentUser: { id: 'existing-user' },
    isPro: true,
    paymentReady: true,
    healthChecked: true,
    saveTokens: (tokens) => { tokensCleared = tokens === null; },
    api: async (...args) => { calls.push(args); return response; },
    clearAuthNotice() {},
    authNotice: (message, type) => messages.push({ message, type }),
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
  assert.equal(app.calls[0][0], '/auth/v1/recover?redirect_to=' + encodeURIComponent('https://pmnow6851-cyber.github.io/Randa/'));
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

test('expired email links explain both next steps, offer resend and discard the URL token', () => {
  const app = harness({
    location: { hash: '#error=access_denied&error_code=otp_expired' },
  });
  app.context.currentUser = null;
  app.element('resendBtn').classList.add('hidden');
  assert.equal(app.context.handlePasswordRecovery(), true);
  assert.equal(app.context.recoveryToken, '');
  assert.equal(app.pageLocation.hash, '');
  assert.match(app.messages.at(-1).message, /expired or was already used.*signing in first.*RESEND CONFIRMATION EMAIL.*Forgot password/);
  assert.equal(app.element('resendBtn').classList.contains('hidden'), false);
  assert.equal(app.element('authForm').classList.contains('hidden'), false);
  assert.equal(app.messages.at(-1).type, 'bad');
});

test('resend uses Supabase Auth, needs an email and never reveals whether an account exists', async () => {
  const missing = harness();
  await missing.context.resendConfirmation();
  assert.equal(missing.calls.length, 0);
  assert.match(missing.messages.at(-1).message, /^Enter your email first/);

  const app = harness({ email: testEmail });
  await app.context.resendConfirmation();
  assert.equal(app.calls[0][0], '/auth/v1/resend?redirect_to=' + encodeURIComponent('https://pmnow6851-cyber.github.io/Randa/'));
  assert.deepEqual(JSON.parse(app.calls[0][1].body), { type: 'signup', email: testEmail });
  assert.match(app.messages.at(-1).message, /^If this email still needs confirming/);
  assert.equal(app.element('resendBtn').disabled, false);

  for (const [status, expected] of [[429, /wait a minute/], [500, /Could not send/]]) {
    const failed = harness({ email: testEmail, response: { ok: false, status } });
    await failed.context.resendConfirmation();
    assert.match(failed.messages.at(-1).message, expected);
    assert.doesNotMatch(failed.messages.at(-1).message, /registered|account exists|not found/i);
    assert.equal(failed.element('resendBtn').disabled, false);
  }
});

test('recovery form survives account re-render and expired sessions restore sign-in', async () => {
  const app = harness({
    location: { hash: '#access_token=recovery-token&type=recovery' },
    response: { ok: false, status: 401 },
  });
  app.context.currentUser = null;
  app.context.isPro = false;
  assert.equal(app.context.handlePasswordRecovery(), true);
  app.context.renderAccess();
  assert.equal(app.element('authForm').classList.contains('hidden'), true);
  assert.equal(app.element('passwordResetForm').classList.contains('hidden'), false);
  assert.equal(app.element('app').classList.contains('show'), false);
  app.element('newPassword').value = 'a-new-password';
  await app.context.saveNewPassword();
  assert.equal(app.element('authForm').classList.contains('hidden'), false);
  assert.equal(app.element('passwordResetForm').classList.contains('hidden'), true);
  assert.equal(app.messages.at(-1).message, 'Link expired. Request a new one.');
});

test('startup processes recovery before network requests and skips ordinary session restoration', async () => {
  const startup = page.match(/^  \(async\(\)=>\{renderAccess\(\);if\(handlePasswordRecovery\(\).*$/m)?.[0];
  assert.ok(startup);
  const calls = [];
  const context = {
    renderAccess: () => calls.push('render'),
    handlePasswordRecovery: () => { calls.push('recovery'); return true; },
    handleEmailConfirmation: () => { calls.push('confirmation'); return false; },
    checkHealth: async (showNotice) => calls.push(showNotice === false ? 'health-silent' : 'health'),
    restoreSession: async () => calls.push('restore'),
    handleReturn: async () => calls.push('return'),
  };
  await vm.runInNewContext(startup, context);
  assert.deepEqual(calls, ['render', 'recovery', 'health-silent']);
  calls.length = 0;
  context.handlePasswordRecovery = () => { calls.push('recovery'); return false; };
  await vm.runInNewContext(startup, context);
  assert.deepEqual(calls, ['render', 'recovery', 'confirmation', 'health', 'restore', 'return']);
});
