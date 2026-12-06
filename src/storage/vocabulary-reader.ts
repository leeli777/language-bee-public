import { dbPromise } from './database';
import type { VocabularyMark } from '@/shared/messages';

export async function listVocabulary(query = '', includeDeleted = false) {
  const db = await dbPromise;
  const all = await db.getAll('vocabulary');
  const q = query.trim().toLowerCase();
  return all
    .filter(v => (includeDeleted || !v.deletedAt) && (!q || v.word.toLowerCase().includes(q) || v.definitions.some(d => d.toLowerCase().includes(q))))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
/** Extension pages share the extension's IndexedDB origin. One readonly transaction
 * provides a consistent snapshot without Chrome's 64 MiB message serialization. */
export async function countVocabulary() {
  const db = await dbPromise;
  let count = 0;
  let cursor = await db.transaction('vocabulary').store.openCursor();
  while (cursor) { if (!cursor.value.deletedAt) count++; cursor = await cursor.continue(); }
  return count;
}

/** Content scripts receive only mark state, in bounded pages, never notes or contexts. */
export async function vocabularyMarksPage(after?: string) {
  const db = await dbPromise;
  const marks: VocabularyMark[] = [];
  let cursor = await db.transaction('vocabulary').store.openCursor(after ? IDBKeyRange.lowerBound(after, true) : undefined);
  let size = 0;
  while (cursor) {
    const item = cursor.value;
    const mark = { key: item.key, marked: item.marked, status: item.status };
    const length = new TextEncoder().encode(JSON.stringify(mark)).length;
    if (marks.length && (marks.length >= 200 || size + length > 256 * 1024)) break;
    if (!item.deletedAt) { marks.push(mark); size += length; }
    const key = cursor.key;
    cursor = await cursor.continue();
    if (!cursor) return { marks, next: undefined };
    // Even a run of deleted records is scanned without sending their contents.
    if (marks.length >= 200) return { marks, next: key };
  }
  return { marks, next: marks.at(-1)?.key };
}
