import type { VocabularyEntry } from '@/shared/types';
import { isVocabularyEntry } from './entry-validation';
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }

import { BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_BYTES, MAX_BACKUP_ENTRIES, readBackupPart } from './backup-format';
export { MAX_BACKUP_BYTES } from './backup-format';
/** Validate the entire file before opening a write transaction. Legacy arrays remain supported. */
export function parseVocabularyBackup(json: string): VocabularyEntry[] {
  if (new TextEncoder().encode(json).length > MAX_BACKUP_BYTES) throw new Error('备份文件超过 10 MB。');
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw new Error('文件不是有效的 JSON，请选择 Language Bee 备份。'); }
  if (object(value)) {
    if (value.format !== BACKUP_FORMAT || value.version !== BACKUP_VERSION) throw new Error('不支持此备份格式或版本。');
    readBackupPart(value);
    value = value.entries;
  }
  if (!Array.isArray(value) || value.length > MAX_BACKUP_ENTRIES) throw new Error('请选择最多包含 10,000 条词条的词库备份。');
  const keys = new Set<string>();
  return value.map((item, index) => {
    let valid = false;
    try { valid = isVocabularyEntry(item); } catch { /* Invalid phrase identity. */ }
    if (!valid) throw new Error(`第 ${index + 1} 条词条无效，未导入任何内容。`);
    const result = item as VocabularyEntry;
    if (keys.has(result.key)) throw new Error(`第 ${index + 1} 条词条的标识重复，未导入任何内容。`);
    keys.add(result.key);
    return result;
  });
}
