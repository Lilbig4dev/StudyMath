import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountStore, OWNER_EMAIL, validateAvatarUrl } from './accountStore.ts';

function createTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studymath-auth-test-'));
  const filePath = path.join(dir, 'accounts.json');
  return {
    filePath,
    store: new AccountStore(filePath),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

describe('AccountStore', () => {
  it('allows signing up with any username, display name, profile picture, and persists across restarts', () => {
    const { filePath, store, cleanup } = createTempStore();
    try {
      const res = store.signup({
        email: 'player1@example.com',
        password: 'password123',
        username: 'xX_Cool Guy!_99',
        displayName: 'Cool Guy',
        avatarUrl: 'https://example.com/avatar.png',
        deviceId: 'device-alpha',
      });
      assert.equal(res.ok, true);
      if (!res.ok) return;
      assert.equal(res.user.username, 'xX_Cool Guy!_99');
      assert.equal(res.user.displayName, 'Cool Guy');
      assert.equal(res.user.isOwner, false);

      // Reload from disk and verify session + login still work
      const reloaded = new AccountStore(filePath);
      const fromSession = reloaded.getAccountBySessionToken(res.token, 'device-alpha');
      assert.ok(fromSession);
      assert.equal(fromSession.username, 'xX_Cool Guy!_99');

      const loginRes = reloaded.login({
        identifier: 'player1@example.com',
        password: 'password123',
        deviceId: 'device-alpha',
      });
      assert.equal(loginRes.ok, true);
    } finally {
      cleanup();
    }
  });

  it('automatically enables device lock and owner status for tonyenhert1@gmail.com and blocks other devices', () => {
    const { store, cleanup } = createTempStore();
    try {
      const signupRes = store.signup({
        email: OWNER_EMAIL,
        password: 'OwnerPassword123!',
        username: 'Tony Owner',
        displayName: 'Tony',
        deviceId: 'tonys-phone-device-id',
      });
      assert.equal(signupRes.ok, true);
      if (!signupRes.ok) return;
      assert.equal(signupRes.user.isOwner, true);
      assert.equal(signupRes.user.deviceLockEnabled, true);
      assert.equal(signupRes.user.isDeviceBound, true);

      // Another device trying to sign into tonyenhert1@gmail.com MUST be blocked even with the exact password
      const intruderLogin = store.login({
        identifier: OWNER_EMAIL,
        password: 'OwnerPassword123!',
        deviceId: 'someone-elses-device',
      });
      assert.equal(intruderLogin.ok, false);
      if (!intruderLogin.ok) {
        assert.equal(intruderLogin.status, 403);
        assert.match(intruderLogin.error, /locked to its registered device/i);
      }

      // Another device trying to re-register tonyenhert1@gmail.com MUST be blocked
      const intruderSignup = store.signup({
        email: OWNER_EMAIL,
        password: 'AnotherPassword123!',
        username: 'FakeTony',
        deviceId: 'someone-elses-device',
      });
      assert.equal(intruderSignup.ok, false);

      // Tony's own device CAN sign back in
      const ownerLogin = store.login({
        identifier: OWNER_EMAIL,
        password: 'OwnerPassword123!',
        deviceId: 'tonys-phone-device-id',
      });
      assert.equal(ownerLogin.ok, true);
      if (ownerLogin.ok) {
        assert.equal(ownerLogin.user.isOwner, true);
      }

      // Gilla ticket verifies owner status strictly server-side
      const acc = store.getAccountBySessionToken(signupRes.token, 'tonys-phone-device-id');
      assert.ok(acc);
      const { ticket } = store.createGillaTicket(acc);
      const verified = store.verifyGillaTicket(ticket);
      assert.ok(verified);
      assert.equal(verified.isOwner, true);
    } finally {
      cleanup();
    }
  });

  it('rejects unsafe avatar URLs (javascript:, data:image/svg+xml, http://)', () => {
    assert.equal(validateAvatarUrl('javascript:alert(1)').ok, false);
    assert.equal(validateAvatarUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
    assert.equal(validateAvatarUrl('http://insecure.example/a.png').ok, false);
    assert.equal(validateAvatarUrl('https://cdn.example.com/me.png').ok, true);
    assert.equal(validateAvatarUrl('data:image/png;base64,iVBORw0KGgo=').ok, true);
  });
});
