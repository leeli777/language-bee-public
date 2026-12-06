import { hasSpeech } from '@/shared/speech-policy';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { VocabularyEntry } from '@/shared/types';
import { usePreferences } from '@/shared/usePreferences';
import { PreferencesPanel } from './PreferencesPanel';
import { sendMessage } from '@/shared/messages';
import { isVocabularyEntry } from './entry-validation';
import { listVocabulary } from '@/storage/vocabulary-reader';
import { AssessmentPanel } from './AssessmentPanel';
import { StudyEditor } from './StudyEditor';
import { DataManagement } from './DataManagement';
import { VocabularyEntryCard } from './VocabularyEntryCard';
import { ReviewPanel, reviewTime } from './ReviewPanel';
import { savedExamples } from './study-material';
import { advanceReview, dueItems, readReviewSession, studyReady, type ReviewSession } from './review-session';
const SESSION_KEY = 'language_bee_review_session';
const matches = (item: VocabularyEntry, query: string) => !query.trim() || `${item.word} ${item.definitions.join(' ')}`.toLowerCase().includes(query.trim().toLowerCase());

export function VocabularyPage() {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [invalidCount, setInvalidCount] = useState(0);
  const [deleted, setDeleted] = useState<{ item: VocabularyEntry; index: number } | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trash, setTrash] = useState<VocabularyEntry[]>([]);
  const refreshSequence = useRef(0);
  // Keep the editor's original snapshot independent of filters and background refreshes.
  const [editing, setEditing] = useState<VocabularyEntry | null>(null);
  const [now, setNow] = useState(Date.now());
  const [review, setReview] = useState<ReviewSession | null>(() => readReviewSession(localStorage.getItem(SESSION_KEY)));
  const [busy, setBusy] = useState(false);
  const grading = useRef(false);
  const mutating = useRef(false);
  const [filling, setFilling] = useState(false);
  const [items, setItems] = useState<VocabularyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [query]);
  const [mode, setMode] = useState<'library' | 'review' | 'assessment' | 'settings'>('library');
  const [revealed, setRevealed] = useState(false);
  const [feedback, setFeedback] = useState('');
  const { preferences: prefs, patch: patchPreferences, error: preferencesError } = usePreferences();

  async function refresh() {
    const sequence = ++refreshSequence.current;
    try {
      const vocabulary = await listVocabulary();
      if (sequence === refreshSequence.current) {
        const valid = vocabulary.filter(item => { try { return isVocabularyEntry(item); } catch { return false; } });
        setItems(valid); setInvalidCount(vocabulary.length - valid.length); setNow(Date.now());
      }
    } catch (error) { setError(String(error)); }
    finally { if (sequence === refreshSequence.current) setLoading(false); }
  }
  useEffect(() => {
    void refresh();
    const changed = (changes: Record<string, chrome.storage.StorageChange>) => { if (changes.language_bee_vocabulary_revision) void refresh(); };
    const focus = () => { void refresh(); };
    chrome.storage.onChanged.addListener(changed);
    window.addEventListener('focus', focus);
    const timer = window.setInterval(() => setNow(Date.now()), 10000);
    return () => { chrome.storage.onChanged.removeListener(changed); window.removeEventListener('focus', focus); clearInterval(timer); };
  }, []);
  useEffect(() => { if (review) localStorage.setItem(SESSION_KEY, JSON.stringify(review)); }, [review]);
  const visible = useMemo(() => items.filter(item => matches(item, query)), [items, query]);
  const due = useMemo(() => dueItems(items, now), [items, now]);
  const missing = items.filter(item => item.kind !== 'sentence' && !studyReady(item));
  const byKey = useMemo(() => new Map(items.map(item => [item.key, item])), [items]);
  const reviewCards = (review?.queue ?? []).map(key => byKey.get(key)).filter((item): item is VocabularyEntry => Boolean(item && studyReady(item) && item.status === 'learning'));
  const deferred = (review?.deferred ?? []).map(key => byKey.get(key)).filter((item): item is VocabularyEntry => Boolean(item && studyReady(item) && item.status === 'learning'));
  const nextDueAt = useMemo(() => dueItems(items, Infinity).find(item => item.review.dueAt > now)?.review.dueAt, [items, now]);
  const card = reviewCards[0];
  function startReview() {
    setRevealed(false); setMode('review'); setNotice('');
    if (!reviewCards.length) { setFeedback(''); setReview({ queue: due.map(item => item.key), passed: 0, deferred: [] }); }
  }
  async function fillMissing() {
    if (filling) return; setFilling(true); setError('');
    let failed = 0;
    try {
      for (const item of items.filter(v => v.kind !== 'sentence' && (!v.definitions.length || !savedExamples(v).length))) {
        try { await sendMessage({ type: 'FILL_STUDY_MATERIAL', payload: { key: item.key } }); } catch { failed++; }
      }
      await refresh();
      if (failed) setError(`${failed} 条暂未补全，可稍后重试或手动编辑。`);
      else setNotice('学习资料已检查并补全。');
    } finally { setFilling(false); }
  }
  async function showTrash() {
    try {
      const vocabulary = await listVocabulary('', true);
      setTrash(vocabulary.filter(item => item.deletedAt)); setTrashOpen(true);
    } catch (error) { setError(String(error)); }
  }
  async function mutate(action: () => Promise<void>) {
    if (mutating.current) return;
    mutating.current = true; setError('');
    try { await action(); } catch (error) { setError(String(error)); }
    finally { mutating.current = false; }
  }
  async function remove(item: VocabularyEntry) {
    await mutate(async () => {
      await sendMessage({ type: 'DELETE_VOCABULARY', payload: { key: item.key } });
      setDeleted({ item, index: visible.findIndex(entry => entry.key === item.key) });
      await refresh(); if (trashOpen) await showTrash();
    });
  }
  async function restore(item: VocabularyEntry) {
    await mutate(async () => {
      const result = await sendMessage<{ success: boolean }>({ type: 'RESTORE_VOCABULARY', payload: { key: item.key } });
      if (!result.success) throw new Error('词条未能恢复，请刷新回收区后重试。');
      setDeleted(value => value?.item.key === item.key ? null : value);
      setNotice(`已恢复“${item.word}”，原有内容与复习进度已保留。`);
      await refresh(); if (trashOpen) await showTrash();
    });
  }
  async function toggleMastered(item: VocabularyEntry) {
    await mutate(async () => {
      await sendMessage({ type: 'SET_VOCAB_STATUS', payload: { key: item.key, status: item.status === 'mastered' ? 'learning' : 'mastered' } });
      await refresh();
    });
  }
  async function changeContext(item: VocabularyEntry, index: number) {
    await mutate(async () => { await sendMessage({ type: 'UPDATE_VOCABULARY', payload: { key: item.key, preferredContext: index } }); await refresh(); });
  }
  async function grade(again: boolean) {
    if (!card || !review || grading.current) return;
    grading.current = true; setBusy(true); setError('');
    try {
      const result = await sendMessage<{ entry: VocabularyEntry | null }>({ type: 'GRADE_REVIEW', payload: { key: card.key, grade: again ? 'again' : 'good' } });
      if (!result.entry) throw new Error('词条已不可用，请刷新词库后重试。');
      const queue = reviewCards.map(item => item.key);
      const next = advanceReview({ ...review, queue }, again);
      setReview(next);
      setFeedback(again ? next.queue.includes(card.key) ? `“${card.word}”将在本轮稍后再试。` : `“${card.word}”留待下轮，到期时间：${reviewTime(result.entry.review.dueAt)}。` : `已记录“${card.word}”，下次到期：${reviewTime(result.entry.review.dueAt)}。`);
      setRevealed(false); await refresh();
    } catch (error) { setError(String(error)); }
    finally { grading.current = false; setBusy(false); }
  }
  const totalPages = Math.max(1, Math.ceil(visible.length / 60));
  const currentPage = Math.min(page, totalPages - 1);
  const rows: (VocabularyEntry | 'undo')[] = visible.slice(currentPage * 60, (currentPage + 1) * 60);
  if (deleted && matches(deleted.item, query) && !byKey.has(deleted.item.key)) rows.splice(Math.max(0, Math.min(deleted.index - currentPage * 60, rows.length)), 0, 'undo');
  return <main className="page">
    <header className="page-header">
      <div><h1>Language Bee</h1><p>{items.length} 条收藏 · {mode === 'review' && reviewCards.length ? `本轮剩余 ${reviewCards.length} 条（含当前）` : `当前到期 ${due.length} 条`}</p></div>
      <nav aria-label="词库导航">
        <button className={mode === 'library' ? 'active' : ''} onClick={() => setMode('library')}>词库</button>
        <button className={mode === 'review' ? 'active' : ''} disabled={!reviewCards.length && !due.length} onClick={startReview}>{mode === 'review' ? (reviewCards.length ? '复习中' : '本轮完成') : reviewCards.length ? `继续复习（${reviewCards.length}）` : `开始复习（${due.length}）`}</button>
        <button className={mode === 'assessment' ? 'active' : ''} onClick={() => setMode('assessment')}>水平测试</button>
        <button className={mode === 'settings' ? 'active' : ''} onClick={() => setMode('settings')}>设置</button>
      </nav>
    </header>
    {preferencesError && <p className="page-message" role="alert">{preferencesError}</p>}
    {error && <p className="page-message" role="alert">{error}</p>}
    {invalidCount > 0 && <p role="alert">检测到 {invalidCount} 条异常旧记录，已保留原始数据。请在“数据管理”备份全部词库，同时下载原始救援文件。</p>}
    {notice && <p className="page-message" role="status">{notice}</p>}
    {mode === 'library' && <>
      {!prefs.setupComplete && <section className="welcome"><h2>开始使用 Language Bee</h2><p>开启平台英文字幕，从字幕查词并收藏，再回到词库复习。首次点击朗读时需确认下载语音模型，在线词典可在设置中开启。</p><div className="button-row"><button onClick={() => setMode('settings')}>查看设置</button><button onClick={() => { void patchPreferences({ setupComplete: true }).catch(() => setError('未能保存，请重试。')); }}>已了解，继续学习</button></div></section>}
      <section className="toolbar" aria-label="查找与管理词条">
        <label className="search">搜索词库<input type="search" placeholder="搜索词条或释义" value={query} onChange={event => setQuery(event.target.value)} /></label>
        {query && <button onClick={() => setQuery('')}>清除搜索</button>}
        <button className="trash-toggle" onClick={() => { if (trashOpen) setTrashOpen(false); else void showTrash(); }} aria-expanded={trashOpen}>回收区</button>
      </section>
      <DataManagement visible={visible} query={query} onRestored={async () => { await refresh(); if (trashOpen) await showTrash(); }} />
      {trashOpen && <section className="trash-panel"><div className="section-title"><h2>回收区</h2><button onClick={() => setTrashOpen(false)}>关闭回收区</button></div><p className="note">恢复后保留原有内容和复习进度。</p>{!trash.length && <p>没有已删除的词条。</p>}{trash.map(item => <div className="trash-row" key={item.key}><span>{item.word}</span><button onClick={() => { void restore(item); }}>恢复</button></div>)}</section>}
      <details className="study-tools"><summary>学习资料{missing.length ? ` · ${missing.length} 条待补全释义` : ''}</summary><p className="note">整句收藏用于阅读，不参与词义评分。可补全缺失的释义与例句，或在词条中手动编辑。</p><button disabled={filling} onClick={() => { void fillMissing(); }}>{filling ? '正在补全…' : '补全释义与例句'}</button></details>
      {query.trim() && <p className="result-count">找到 {visible.length} 条匹配结果</p>}
      {totalPages > 1 && <nav aria-label="词库分页"><button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>上一页</button><span>第 {currentPage + 1}/{totalPages} 页 · 共 {visible.length} 条</span><button disabled={currentPage === totalPages - 1} onClick={() => setPage(currentPage + 1)}>下一页</button></nav>}
      <section className="grid" aria-label="词条列表">
        {rows.map(item => item === 'undo' ? <div className="delete-undo" key="undo" role="status"><p>“{deleted!.item.word}”已移入回收区。</p><button onClick={() => { void restore(deleted!.item); }}>撤销删除</button></div> : <VocabularyEntryCard speechEnabled={hasSpeech(prefs)} key={item.key} item={item} onEdit={setEditing} onRemove={item => { void remove(item); }} onMastered={item => { void toggleMastered(item); }} onContext={(item, index) => { void changeContext(item, index); }} />)}
        {loading ? <p className="empty" role="status">正在读取词库…</p> : !items.length && !query.trim() ? <div className="empty"><h2>还没有收藏词条</h2><p>观看视频时，从字幕查词卡收藏单词或短语，再来这里复习。</p></div> : !visible.length && query.trim() ? <div className="empty"><h2>没有匹配结果</h2><p>没有找到与“{query.trim()}”匹配的词条或释义。</p><button onClick={() => setQuery('')}>清除搜索</button></div> : null}
      </section>
    </>}
    {mode === 'review' && <ReviewPanel speechEnabled={hasSpeech(prefs)} onEnableSpeech={() => patchPreferences({ dictionarySpeechEnabled: true })} session={review} cards={reviewCards} deferred={deferred} dueCount={due.length} nextDueAt={nextDueAt} missingCount={missing.length} revealed={revealed} busy={busy} feedback={feedback} onReveal={() => setRevealed(true)} onGrade={again => { void grade(again); }} onStart={startReview} onLibrary={() => setMode('library')} onEdit={setEditing} />}
    {mode === 'assessment' && <AssessmentPanel />}
    {mode === 'settings' && <><PreferencesPanel preferences={prefs} onPatch={patchPreferences} /></>}
    {editing && <StudyEditor key={editing.key} item={editing} onCancel={() => setEditing(null)} onSaved={() => { setNotice(`“${editing.word}”的修改已保存。`); setEditing(null); void refresh(); }} />}
  </main>;
}
