import { preferredContext } from './review-session';
import { BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_BYTES, MAX_BACKUP_ENTRIES, type BackupPart } from './backup-format';
import { parseVocabularyBackup } from './import';
import { isVocabularyEntry } from './entry-validation';
import type { VocabularyEntry } from '@/shared/types';

function tsvCell(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\t/g, ' ').replace(/\r\n?|\n/g, '<br>');
}

function secondsToClock(value: number) {
  const total = Math.max(0, Math.floor(value));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  return m + ':' + String(s).padStart(2, '0');
}

export function serializeVocabularyJson(items: VocabularyEntry[]) {
  return JSON.stringify(items, null, 2);
}

export function serializeVocabularyCsv(items: VocabularyEntry[]) {
  const rows = [[
    'word','pronunciation','part_of_speech','english_definition','chinese',
    'context','translation','platform','url','timestamp','status'
  ]];
  for (const item of items) {
    const c = preferredContext(item);
    rows.push([
      item.word,
      item.pronunciation ?? '',
      item.partOfSpeech ?? '',
      item.definitions.join(' | '),
      item.chineseMeaning ?? '',
      c?.sourceText ?? '',
      c?.secondaryText ?? '',
      c?.platform ?? '',
      c?.url ?? '',
      c ? String(c.timestamp) : '',
      item.status
    ]);
  }
  return '\uFEFF' + rows
    .map(row => row.map(value => '"' + csvText(String(value)).replace(/"/g, '""') + '"').join(','))
    .join('\n');
}

export function serializeVocabularyAnki(items: VocabularyEntry[]) {
  const rows = [['Word','Definition','Chinese','Context','ContextTranslation','Source'].join('\t')];
  for (const item of items) {
    const c = preferredContext(item);
    rows.push([
      item.word,
      item.definitions.join('\n'),
      item.chineseMeaning ?? '',
      c?.sourceText ?? '',
      c?.secondaryText ?? '',
      c ? c.videoTitle + ' @ ' + secondsToClock(c.timestamp) : ''
    ].map(value => tsvCell(value)).join('\t'));
  }
  return rows.join('\n');
}

/** CSV is for spreadsheet viewing; canonical values remain unchanged in JSON backups. */
function csvText(value: string) {
  return /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value) ? '\t' + value : value;
}
function envelope(entries: VocabularyEntry[], appVersion: string, backupSet?: BackupPart) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, appVersion, ...(backupSet ? { backupSet } : {}), entries });
}
const bytes = (value: string) => new TextEncoder().encode(value).length;
export function serializeVocabularyBackup(items: VocabularyEntry[], appVersion: string) {
  const content = envelope(items, appVersion);
  if (items.length > MAX_BACKUP_ENTRIES || bytes(content) > MAX_BACKUP_BYTES) throw new Error('词库超过单个备份的容量，请使用词库页面的分片备份。');
  return content;
}
export interface BackupFile { name: string; content: string; entries: number; part: number; totalParts: number; rescue?: boolean; }
/** Every prepared file fits the existing importer. Prepare the whole set before offering any download. */
export function prepareVocabularyBackups(items: VocabularyEntry[], appVersion: string, id = crypto.randomUUID()): BackupFile[] {
  // Use the largest possible part numbers when budgeting; final metadata can only be shorter.
  const reserved = bytes(envelope([], appVersion, { id, part: items.length, totalParts: items.length, totalEntries: items.length }));
  const groups: VocabularyEntry[][] = [];
  let group: VocabularyEntry[] = [], size = reserved;
  for (const item of items) {
    const itemBytes = bytes(JSON.stringify(item));
    if (reserved + itemBytes > MAX_BACKUP_BYTES) throw new Error(`“${item.word}”单条内容超过备份容量，无法拆分。请减少其内容后重试。`);
    let valid = false;
    try { valid = isVocabularyEntry(item); } catch { /* Invalid legacy identity. */ }
    if (!valid) throw new Error('词条无效：内容不符合恢复约束，请使用原始救援文件检查。');
    if (group.length && (group.length === MAX_BACKUP_ENTRIES || size + itemBytes + 1 > MAX_BACKUP_BYTES)) { groups.push(group); group = []; size = reserved; }
    size += itemBytes + (group.length ? 1 : 0); group.push(item);
  }
  if (group.length || !groups.length) groups.push(group);
  return groups.map((entries, index) => {
    const part = index + 1, totalParts = groups.length;
    const content = envelope(entries, appVersion, totalParts > 1 ? { id, part, totalParts, totalEntries: items.length } : undefined);
    parseVocabularyBackup(content);
    return { name: totalParts === 1 ? 'language-bee-vocabulary.json' : `language-bee-vocabulary-${String(part).padStart(3, '0')}-of-${totalParts}.json`, content, entries: entries.length, part, totalParts };
  });
}

/** Preserve invalid legacy records separately; never silently discard them or coerce Infinity to null. */
export function prepareVocabularyBackupSet(items: VocabularyEntry[], appVersion: string) {
  const valid: VocabularyEntry[] = [], invalid: VocabularyEntry[] = [];
  for (const item of items) {
    try { (isVocabularyEntry(item) ? valid : invalid).push(item); } catch { invalid.push(item); }
  }
  const files = prepareVocabularyBackups(valid, appVersion);
  if (invalid.length) files.push({
    name: 'language-bee-rescue-REPAIR-BEFORE-IMPORT.json', entries: invalid.length, part: 1, totalParts: 1, rescue: true,
    content: JSON.stringify({ format: 'language-bee-rescue', version: 1, appVersion,
      instructions: '原始异常记录，需修复后转换为词库备份。非有限数以 $number 标签保留。请勿直接导入。', records: invalid },
      (_key, value) => typeof value === 'number' && !Number.isFinite(value) ? { $number: String(value) } : value)
  });
  return { files, invalidCount: invalid.length, validCount: valid.length };
}
