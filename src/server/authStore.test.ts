import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AuthStore } from './authStore.ts';

function makeTempFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studymath-auth-'));
  return path.join(dir, 'users.json');
}

describe('AuthStore', () => {
  it('registers a member, hashes password with scrypt (never plaintext), and verifies login', async () => {
    const file = makeTempFile();
    const store = new AuthStore({ dataFilePath: file, ownerPasswordEnv: '' });

    const reg = await store.register({
      username: 'AlexGamer',
      password: 'correct-horse-battery',
      avatarUrl: 'https://example.com/a.png',
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    assert.equal(reg.user.username, 'AlexGamer');
    assert.equal(reg.user.isOwner, false);
    assert.equal(store.verifySession(reg.token)?.username, 'AlexGamer');

    // Disk file must never contain plaintext password
    const rawDisk = fs.readFileSync(file, 'utf8');
    assert.equal(rawDisk.includes('correct-horse-battery'), false);

    // Wrong password rejected
    const badLogin = await store.login({ username: 'AlexGamer', password: 'wrong-password' });
    assert.equal(badLogin.ok, false);

    // Correct password succeeds (case-insensitive username)
    const okLogin = await store.login({ username: 'alexgamer', password: 'correct-horse-battery' });
    assert.equal(okLogin.ok, true);

    // Duplicate registration blocked
    const dup = await store.register({ username: 'alexgamer', password: 'another-password' });
    assert.equal(dup.ok, false);
    assert.equal(dup.status, 409);

    // Revoking session logs out immediately
    store.revokeSession(reg.token);
    assert.equal(store.verifySession(reg.token), null);
  });

  it('rejects SVG/unsafe avatars and short passwords', async () => {
    const store = new AuthStore({ dataFilePath: '', ownerPasswordEnv: '' });

    const shortPw = await store.register({ username: 'ValidUser', password: '123' });
    assert.equal(shortPw.ok, false);

    const svgAvatar = await store.register({
      username: 'ValidUser',
      password: 'secure-password',
      avatarUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
    });
    assert.equal(svgAvatar.ok, false);
  });

  it('allows first-run LILBIG4DEV claim when OWNER_PASSWORD is unset, then locks it', async () => {
    const store = new AuthStore({ dataFilePath: '', ownerPasswordEnv: '' });
    assert.equal(store.isOwnerClaimed(), false);

    const claim = await store.register({
      username: 'lilbig4dev',
      password: 'owner-first-run-pass',
    });
    assert.equal(claim.ok, true);
    if (!claim.ok) return;
    assert.equal(claim.user.isOwner, true);
    assert.equal(claim.user.username, 'LILBIG4DEV');
    assert.equal(store.isOwnerClaimed(), true);

    // Second registration attempt fails
    const hijack = await store.register({
      username: 'LILBIG4DEV',
      password: 'attacker-password',
    });
    assert.equal(hijack.ok, false);
    assert.equal(hijack.status, 409);
  });

  it('enforces OWNER_PASSWORD env var when configured', async () => {
    const envSecret = 'env-test-secret-phrase';
    const store = new AuthStore({ dataFilePath: '', ownerPasswordEnv: envSecret });
    assert.equal(store.isOwnerEnvConfigured(), true);

    const wrong = await store.login({ username: 'LILBIG4DEV', password: 'nope-password' });
    assert.equal(wrong.ok, false);

    const regWrong = await store.register({ username: 'LILBIG4DEV', password: 'nope-password' });
    assert.equal(regWrong.ok, false);
    assert.equal(regWrong.status, 403);

    const ok = await store.login({ username: 'LILBIG4DEV', password: envSecret });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.user.isOwner, true);
  });

  it('exposes sanitized owner list (no password hash or plaintext), supports reset and delete', async () => {
    const store = new AuthStore({ dataFilePath: '', ownerPasswordEnv: '' });
    await store.register({ username: 'LILBIG4DEV', password: 'owner-password' });
    const member = await store.register({ username: 'Maya', password: 'maya-password-1' });
    assert.equal(member.ok, true);
    if (!member.ok) return;

    const list = store.listUsersForOwner(new Set(['maya']));
    assert.equal(list.length, 2);
    const mayaView = list.find((u) => u.userKey === 'maya');
    assert.ok(mayaView);
    assert.equal(mayaView.online, true);
    assert.equal(mayaView.passwordStatus, 'scrypt-hashed');
    assert.equal('passwordHash' in mayaView, false);
    assert.equal('passwordSalt' in mayaView, false);
    assert.equal('password' in mayaView, false);

    // Reset password revokes existing sessions
    const reset = await store.resetUserPasswordByOwner('maya', 'new-maya-pass-2');
    assert.equal(reset.ok, true);
    assert.equal(store.verifySession(member.token), null);

    const oldPwLogin = await store.login({ username: 'Maya', password: 'maya-password-1' });
    assert.equal(oldPwLogin.ok, false);
    const newPwLogin = await store.login({ username: 'Maya', password: 'new-maya-pass-2' });
    assert.equal(newPwLogin.ok, true);

    // Owner cannot be deleted
    const delOwner = store.deleteUserByOwner('lilbig4dev');
    assert.equal(delOwner.ok, false);

    // Member can be deleted
    const delMaya = store.deleteUserByOwner('maya');
    assert.equal(delMaya.ok, true);
    assert.equal(store.listUsersForOwner(new Set()).length, 1);
  });

  it('persists active sessions across server restarts so users stay signed in', async () => {
    const file = makeTempFile();
    const store1 = new AuthStore({ dataFilePath: file, ownerPasswordEnv: '' });
    const reg = await store1.register({ username: 'StayLogged', password: 'stay-logged-pass' });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;

    // Simulate server restart with a fresh AuthStore pointing at the same file
    const store2 = new AuthStore({ dataFilePath: file, ownerPasswordEnv: '' });
    assert.equal(store2.verifySession(reg.token)?.username, 'StayLogged');

    // Logging out persists revocation across restarts too
    store2.revokeSession(reg.token);
    const store3 = new AuthStore({ dataFilePath: file, ownerPasswordEnv: '' });
    assert.equal(store3.verifySession(reg.token), null);
  });
});
