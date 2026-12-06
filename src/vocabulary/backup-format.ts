export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
export const MAX_BACKUP_ENTRIES = 10000;
export const BACKUP_FORMAT = 'language-bee-vocabulary';
export const BACKUP_VERSION = 1;
export interface BackupPart { id: string; part: number; totalParts: number; totalEntries: number; }
export function readBackupPart(value: unknown): BackupPart | undefined {
  const envelope = value as { backupSet?: unknown } | null;
  if (!envelope || envelope.backupSet === undefined) return undefined;
  const part = envelope.backupSet as BackupPart;
  if (!part || typeof part.id !== 'string' || !part.id || part.id.length > 100 || ![part.part, part.totalParts, part.totalEntries].every(n => Number.isSafeInteger(n) && n > 0) || part.part > part.totalParts) throw new Error('备份分片信息无效。');
  return part;
}
