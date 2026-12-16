import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOAK_PRESETS, getCloakPresetById } from './cloakManager';

test('CLOAK_PRESETS contains Google Classroom, Drive, Docs, and Desmos', () => {
  const ids = CLOAK_PRESETS.map((p) => p.id);
  assert.ok(ids.includes('classroom'));
  assert.ok(ids.includes('drive'));
  assert.ok(ids.includes('docs'));
  assert.ok(ids.includes('desmos'));
  assert.ok(ids.includes('khan'));
});

test('getCloakPresetById returns matching preset and falls back safely', () => {
  const classroom = getCloakPresetById('classroom');
  assert.equal(classroom.title, 'Classes');
  assert.equal(classroom.urlPreview, 'classroom.google.com');

  const unknown = getCloakPresetById('non-existent-id');
  assert.equal(unknown.id, 'default');
});
