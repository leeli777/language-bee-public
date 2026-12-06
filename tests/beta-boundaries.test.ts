import { expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES, type VocabularyEntry } from '../src/shared/types';
import { normalizePreferences, PREFERENCES_KEY } from '../src/shared/preferences';
import { createPreferencesStore } from '../src/background/preferences';
import { createOnlineAccess } from '../src/background/online-access';
import { prepareVocabularyBackups, serializeVocabularyAnki, serializeVocabularyCsv } from '../src/vocabulary/export';
import { parseVocabularyBackup } from '../src/vocabulary/import';
import { MAX_BACKUP_BYTES } from '../src/vocabulary/backup-format';
import fixtures from './browser/fixtures.json';
const item = fixtures[0] as VocabularyEntry;

it('migrates old preferences conservatively and rejects invalid theme or permission values', () => {
  expect(normalizePreferences({ fontSize: 30, displayMode: 'english', theme: 'remote', speechEnabled: 'yes' })).toMatchObject({ fontSize: 30, displayMode: 'english', theme: 'honey', onlineDictionaryEnabled: false, localTranslationEnabled: false });
  expect(normalizePreferences({ speechEnabled: false })).not.toHaveProperty('speechEnabled');
  expect(normalizePreferences({ localSpeechEnabled: true })).not.toHaveProperty('legacyVoiceEnabled');
});
it('serializes independent patches against the latest saved preferences and recovers after storage failure', async () => {
  let saved: unknown = { fontSize: 30 };
  const storage = { get: async () => ({ [PREFERENCES_KEY]: saved }), set: vi.fn(async (value: Record<string, unknown>) => { saved = value[PREFERENCES_KEY]; }) };
  const store = createPreferencesStore(storage);
  await Promise.all([store.set({ theme: 'paper' }), store.set({ highlightLikelyUnknown: false })]);
  expect(await store.get()).toMatchObject({ theme: 'paper', highlightLikelyUnknown: false, fontSize: 30 });
  storage.set.mockRejectedValueOnce(new Error('disk full'));
  await expect(store.set({ theme: 'forest' })).rejects.toThrow('disk full');
  await store.set({ fontSize: 28 });
  expect(await store.get()).toMatchObject({ theme: 'paper', fontSize: 28 });
});
it('revokes already captured request signals and rotates scopes for later opt-in', () => {
  const access = createOnlineAccess(), old = access.snapshot();
  const enabled = { ...DEFAULT_PREFERENCES, onlineDictionaryEnabled: true, localTranslationEnabled: true };
  access.changed(enabled, { ...enabled, displayMode: 'english' });
  expect(old.dictionary.aborted).toBe(false);
  const current = access.snapshot();
  access.changed(enabled, DEFAULT_PREFERENCES);
  expect(current.dictionary.aborted).toBe(true);
  expect(access.snapshot().dictionary.aborted).toBe(false);
});
it('splits 10,001 entries including trash into individually recoverable files without losing progress', () => {
  const entries = Array.from({ length: 10001 }, (_, i) => ({ ...item, kind: 'sentence' as const, key: 'sentence:synthetic ' + i, word: 'Synthetic ' + i, deletedAt: i % 2 ? 1 : undefined }));
  const files = prepareVocabularyBackups(entries, '0.3.0-beta.1', 'test-set');
  expect(files.map(file => file.entries)).toEqual([10000, 1]);
  expect(files.flatMap(file => parseVocabularyBackup(file.content))).toEqual(entries);
  expect(JSON.parse(files[1].content).backupSet).toEqual({ id: 'test-set', part: 2, totalParts: 2, totalEntries: 10001 });
});
it('splits by UTF-8 bytes and rejects oversized single entries before offering any file', () => {
  const entries = Array.from({ length: 8 }, (_, i) => ({ ...item, kind: 'sentence' as const, key: 'sentence:synthetic ' + i, word: 'Synthetic ' + i, definitions: Array(100).fill('中'.repeat(7000)) }));
  const files = prepareVocabularyBackups(entries, 'beta', 'byte-set');
  expect(files.length).toBeGreaterThan(1);
  expect(files.every(file => new TextEncoder().encode(file.content).length <= MAX_BACKUP_BYTES)).toBe(true);
  expect(files.flatMap(file => parseVocabularyBackup(file.content))).toEqual(entries);
  expect(() => prepareVocabularyBackups([{ ...item, definitions: Array(100).fill('中'.repeat(20000)), examples: Array(100).fill('中'.repeat(20000)) }], 'beta')).toThrow('单条内容超过');
  expect(() => prepareVocabularyBackups([item, { ...item, key: 'invalid' }], 'beta')).toThrow('词条无效');
});
it.each(['=1+1', '+cmd', '-cmd', '@SUM(1)', ' \t=1', '\r=1', '＝1'])('neutralizes spreadsheet prefix %j while preserving canonical JSON', value => {
  expect(serializeVocabularyCsv([{ ...item, definitions: [value] }])).toContain('"\t' + value + '"');
  expect(JSON.parse(prepareVocabularyBackups([{ ...item, definitions: [value] }], 'beta')[0].content).entries[0].definitions).toEqual([value]);
});
it('escapes raw HTML before generating its own Anki line breaks', () => {
  const output = serializeVocabularyAnki([{ ...item, definitions: ['<img src=x onerror="bad">', '& <br>\nsecond'] }]);
  expect(output).not.toContain('<img'); expect(output).toContain('&lt;img src=x onerror=&quot;bad&quot;&gt;<br>&amp; &lt;br&gt;<br>second');
});
