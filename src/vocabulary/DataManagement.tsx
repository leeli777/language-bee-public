import { useRef, useState } from 'react';
import { sendMessage } from '@/shared/messages';
import { listVocabulary } from '@/storage/vocabulary-reader';
import type { VocabularyEntry } from '@/shared/types';
import { MAX_BACKUP_BYTES, parseVocabularyBackup } from './import';
import { prepareVocabularyBackupSet, serializeVocabularyAnki, serializeVocabularyCsv, type BackupFile } from './export';
import { readBackupPart } from './backup-format';
import { download } from './download';

export function DataManagement({ visible, query, onRestored }: { visible: VocabularyEntry[]; query: string; onRestored: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [requested, setRequested] = useState<string[]>([]);
  async function run(action: () => Promise<string>) {
    if (working.current) return;
    working.current = true; setBusy(true); setFailed(false); setStatus('正在处理…');
    try { setStatus(await action()); }
    catch (error) { setFailed(true); setStatus(error instanceof Error ? error.message : '操作失败，请重试。'); }
    finally { working.current = false; setBusy(false); }
  }
  async function backup() {
    // Complete backup includes recoverable trash and is independent of the search filter.
    const vocabulary = await listVocabulary('', true);
    const manifest = chrome.runtime.getManifest();
    const backup = prepareVocabularyBackupSet(vocabulary, manifest.version_name || manifest.version);
    const prepared = backup.files;
    setFiles(prepared.length > 1 ? prepared : []); setRequested([]);
    if (prepared.length === 1) download(prepared[0].name, prepared[0].content, 'application/json');
    if (backup.invalidCount) return `已生成 ${backup.validCount} 条有效词条的恢复备份，以及 ${backup.invalidCount} 条异常记录的原始救援文件。请下载全部文件；救援文件保留原始内容，需修复后才能导入。`;
    return prepared.length === 1 ? `已生成包含 ${vocabulary.length} 条词条的备份，请确认浏览器下载完成。` : `词库已拆成 ${prepared.length} 份可恢复备份，共 ${vocabulary.length} 条。请逐份下载；恢复时也需逐份导入。`;
  }
  async function restore(file: File) {
    if (file.size > MAX_BACKUP_BYTES) throw new Error('备份文件超过 10 MB。');
    const json = await file.text();
    parseVocabularyBackup(json);
    const part = readBackupPart(JSON.parse(json));
    const result = await sendMessage<{ imported: number; skipped: number }>({ type: 'IMPORT_VOCABULARY', payload: { json } });
    if (!Number.isInteger(result.imported) || !Number.isInteger(result.skipped)) throw new Error('恢复失败，请重试。');
    await onRestored();
    return `已恢复 ${result.imported} 条；保留 ${result.skipped} 条已有词条及进度。${part ? `这是第 ${part.part}/${part.totalParts} 份，本次只恢复此文件；请继续导入全部 ${part.totalParts} 份以恢复完整词库。` : ''}`;
  }
  return <details className="data-management">
    <summary>数据管理</summary>
    <div className="data-management-body">
      <h2>备份与恢复</h2>
      <p>备份包含全部词条（含回收区）、学习上下文和每条复习进度，不受搜索影响。使用 JSON 文件，不包含偏好设置、水平测试结果或当前轮次队列。</p>
      <button className="primary" disabled={busy} onClick={() => { void run(backup); }}>备份全部词库</button>
      {files.length > 0 && <div className="backup-parts"><h3>下载本次备份快照</h3><p className="note">恢复备份每份最多 10 MB、10,000 条。若出现原始救援文件，也请保留；它需要修复后才能导入。请逐份确认浏览器下载完成。</p>{files.map(file => <p key={file.name}><button disabled={busy} onClick={() => { download(file.name, file.content, 'application/json'); setRequested(value => [...new Set([...value, file.name])]); }}>{file.rescue ? '下载原始救援文件' : `下载第 ${file.part}/${file.totalParts} 份`}（{file.entries} 条）</button>{requested.includes(file.name) && <span className="note"> 已发起下载</span>}</p>)}</div>}
      <label className="restore-file">恢复备份<input type="file" accept=".json,application/json" disabled={busy}
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void run(() => restore(file)); }} /></label>
      <p className="note">恢复只补充缺失词条，不覆盖已有词条或复习进度。每个文件最多 10 MB、10,000 条；分片备份需逐份导入。回收区中的记录也会保留原状态。</p>
      {status && <p role={failed ? 'alert' : 'status'}>{status}</p>}
      <details className="other-exports">
        <summary>其他导出格式</summary>
        <p>以下仅导出当前筛选结果，共 {visible.length} 条{query.trim() ? `（搜索：“${query.trim()}”）` : ''}，不包含回收区。CSV 和 Anki TSV 用于其他工具，不能用于恢复完整词库及复习进度。</p>
        <div className="button-row">
          <button disabled={busy || !visible.length} onClick={() => { void run(async () => { download('language-bee-vocabulary.csv', serializeVocabularyCsv(visible), 'text/csv;charset=utf-8'); return `已生成 CSV：当前筛选结果 ${visible.length} 条。`; }); }}>导出 CSV</button>
          <button disabled={busy || !visible.length} onClick={() => { void run(async () => { download('language-bee-anki.tsv', serializeVocabularyAnki(visible), 'text/tab-separated-values;charset=utf-8'); return `已生成 Anki TSV：当前筛选结果 ${visible.length} 条。`; }); }}>导出 Anki TSV</button>
        </div>
      </details>
    </div>
  </details>;
}
