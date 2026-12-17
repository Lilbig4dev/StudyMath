import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DevscordStore, validateChatAttachmentUrl, sanitizeTextChannelName } from './devscordStore.ts';

function createTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devscord-test-'));
  const filePath = path.join(dir, 'devscord.json');
  const store = new DevscordStore(filePath);
  return { store, filePath, dir };
}

test('DevscordStore seeds main StudyMath server and elevates LILBIG4DEV as owner', () => {
  const { store, dir } = createTempStore();
  try {
    const owner = store.upsertUser({ userKey: 'name:lilbig4dev', username: 'LILBIG4DEV' });
    assert.equal(owner.isOwner, true);

    const servers = store.getServersForUser(owner.userKey);
    assert.equal(servers.length, 1);
    assert.equal(servers[0].id, 'srv-studymath');
    assert.ok(servers[0].channels.some((c) => c.kind === 'text' && c.name === 'general'));
    assert.ok(servers[0].channels.some((c) => c.kind === 'voice' && c.name === 'Lounge VC'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DevscordStore creates servers, invites, channels, and enforces owner permissions', () => {
  const { store, filePath, dir } = createTempStore();
  try {
    const alice = store.upsertUser({ userKey: 'name:alice', username: 'Alice' });
    const bob = store.upsertUser({ userKey: 'name:bob', username: 'Bob' });

    const created = store.createServer(alice.userKey, {
      name: 'Alpha Squad',
      template: 'gaming',
      isPublic: false,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(created.server.channels.filter((c) => c.kind === 'voice').length, 2);

    // Bob should not see private server yet
    assert.equal(
      store.getServersForUser(bob.userKey).some((s) => s.id === created.server.id),
      false
    );

    // Bob cannot create channel in Alice's server
    const denied = store.createChannel(bob.userKey, created.server.id, {
      name: 'Secret Room',
      kind: 'text',
    });
    assert.equal(denied.ok, false);

    // Alice invites Bob
    const inv = store.createInvite(alice.userKey, created.server.id);
    assert.equal(inv.ok, true);
    if (!inv.ok) return;

    const joined = store.joinByInviteOrId(bob.userKey, inv.code);
    assert.equal(joined.ok, true);
    assert.equal(
      store.getServersForUser(bob.userKey).some((s) => s.id === created.server.id),
      true
    );

    // Alice creates a new voice channel
    const ch = store.createChannel(alice.userKey, created.server.id, {
      name: 'Raids VC',
      kind: 'voice',
    });
    assert.equal(ch.ok, true);

    // Flush and reload from disk to verify persistence
    store.flushSync();
    const reloaded = new DevscordStore(filePath);
    const reloadedServer = reloaded.getServerById(created.server.id);
    assert.ok(reloadedServer);
    assert.ok(reloadedServer.channels.some((c) => c.name === 'Raids VC' && c.kind === 'voice'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DevscordStore supports messaging, replies, reactions, editing, pinning, deletion, and DMs', () => {
  const { store, dir } = createTempStore();
  try {
    const owner = store.upsertUser({ userKey: 'name:lilbig4dev', username: 'LILBIG4DEV' });
    const player = store.upsertUser({ userKey: 'name:player2', username: 'PlayerTwo' });

    const m1 = store.sendMessage(player.userKey, 'ch-general', {
      clientMsgId: 'msg-unique-001',
      content: 'Yo squad!',
    });
    assert.equal(m1.ok, true);
    if (!m1.ok) return;

    // Duplicate clientMsgId returns idempotently without creating duplicate
    const dup = store.sendMessage(player.userKey, 'ch-general', {
      clientMsgId: 'msg-unique-001',
      content: 'Yo squad!',
    });
    assert.equal(dup.ok, true);
    assert.equal(store.getMessages(player.userKey, 'ch-general').length, 1);

    // Reply from owner
    const m2 = store.sendMessage(owner.userKey, 'ch-general', {
      content: 'Welcome in!',
      replyToId: m1.message.id,
    });
    assert.equal(m2.ok, true);
    if (!m2.ok) return;
    assert.equal(m2.message.replyTo?.authorName, 'PlayerTwo');
    assert.equal(m2.message.authorIsOwner, true);

    // Reaction toggle on and off
    const r1 = store.toggleReaction(player.userKey, 'ch-general', m2.message.id, '🔥');
    assert.equal(r1.ok, true);
    if (r1.ok) assert.equal(r1.message.reactions[0].userKeys.length, 1);

    const r2 = store.toggleReaction(player.userKey, 'ch-general', m2.message.id, '🔥');
    assert.equal(r2.ok, true);
    if (r2.ok) assert.equal(r2.message.reactions.length, 0);

    // Edit permission check
    const badEdit = store.editMessage(owner.userKey, 'ch-general', m1.message.id, 'Hijacked');
    assert.equal(badEdit.ok, false);

    const goodEdit = store.editMessage(player.userKey, 'ch-general', m1.message.id, 'Yo squad updated!');
    assert.equal(goodEdit.ok, true);
    if (goodEdit.ok) assert.ok(goodEdit.message.editedAt);

    // Owner can pin and delete any message
    const pin = store.togglePin(owner.userKey, 'ch-general', m1.message.id);
    assert.equal(pin.ok, true);
    if (pin.ok) assert.equal(pin.message.pinned, true);

    const del = store.deleteMessage(owner.userKey, 'ch-general', m1.message.id);
    assert.equal(del.ok, true);
    assert.equal(store.getMessages(player.userKey, 'ch-general').length, 1);

    // Direct Messages
    const dm = store.openOrCreateDm(player.userKey, owner.userKey);
    assert.equal(dm.ok, true);
    if (!dm.ok) return;
    const dmMsg = store.sendMessage(player.userKey, dm.channel.id, { content: 'Hey owner' });
    assert.equal(dmMsg.ok, true);
    assert.equal(store.getMessages(owner.userKey, dm.channel.id).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DevscordStore sanitizes channel names and blocks unsafe attachment URLs', () => {
  assert.equal(sanitizeTextChannelName('  My Cool Chat!! '), 'my-cool-chat');
  assert.equal(validateChatAttachmentUrl('javascript:alert(1)').ok, false);
  assert.equal(validateChatAttachmentUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validateChatAttachmentUrl('https://example.com/clip.png').ok, true);
  assert.equal(
    validateChatAttachmentUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB').ok,
    true
  );
});
