import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OWNER_USERNAME,
  sanitizeUsername,
  isOwnerUsername,
  validateAvatarUrl,
  buildPlayerProfile,
} from './profileUtils.ts';

describe('profileUtils', () => {
  it('grants owner status when username is LILBIG4DEV (case-insensitive, trimmed)', () => {
    assert.equal(OWNER_USERNAME, 'LILBIG4DEV');
    assert.equal(isOwnerUsername('LILBIG4DEV'), true);
    assert.equal(isOwnerUsername('lilbig4dev'), true);
    assert.equal(isOwnerUsername('  LilBig4Dev  '), true);
    assert.equal(isOwnerUsername('LILBIG4DEVS'), false);
    assert.equal(isOwnerUsername('RandomPlayer'), false);
    assert.equal(isOwnerUsername(''), false);
  });

  it('sanitizes control characters and bounds username length to 24 chars', () => {
    assert.equal(sanitizeUsername('  Cool\u0000Name\n '), 'CoolName');
    assert.equal(sanitizeUsername('A'.repeat(40)).length, 24);
  });

  it('validates safe avatar URLs and rejects unsafe schemes or SVG data URLs', () => {
    assert.deepEqual(validateAvatarUrl(''), { ok: true, value: '' });
    assert.equal(validateAvatarUrl('https://example.com/pfp.png').ok, true);
    assert.equal(validateAvatarUrl('data:image/png;base64,iVBORw0KGgo=').ok, true);

    assert.equal(validateAvatarUrl('javascript:alert(1)').ok, false);
    assert.equal(validateAvatarUrl('http://example.com/pfp.png').ok, false);
    assert.equal(validateAvatarUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
    assert.equal(validateAvatarUrl('data:text/html;base64,PGh0bWw+').ok, false);
  });

  it('builds a clean PlayerProfile with computed isOwner flag', () => {
    const ownerProfile = buildPlayerProfile('LILBIG4DEV', 'https://example.com/pic.png');
    assert.equal(ownerProfile.username, 'LILBIG4DEV');
    assert.equal(ownerProfile.avatarUrl, 'https://example.com/pic.png');
    assert.equal(ownerProfile.isOwner, true);

    const guestProfile = buildPlayerProfile('Player99', 'javascript:alert(1)');
    assert.equal(guestProfile.username, 'Player99');
    assert.equal(guestProfile.avatarUrl, '');
    assert.equal(guestProfile.isOwner, false);
  });
});
