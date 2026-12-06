import { openDB, type DBSchema } from 'idb';
import type { VocabularyEntry } from '@/shared/types';

interface LanguageBeeDB extends DBSchema {
  vocabulary: {
    key: string;
    value: VocabularyEntry;
    indexes: { 'by-updated': number; 'by-status': string };
  };
}
export const dbPromise = openDB<LanguageBeeDB>('language-bee', 1, {
  upgrade(db, oldVersion) {
    if (oldVersion >= 1) return;
    const store = db.createObjectStore('vocabulary', { keyPath: 'key' });
    store.createIndex('by-updated', 'updatedAt');
    store.createIndex('by-status', 'status');
  }
});
