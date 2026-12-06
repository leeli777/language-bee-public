import { useEffect, useRef, useState } from 'react';
import type { VocabularyEntry } from '@/shared/types';
import { SpeakButton } from '@/shared/ui/SpeakButton';
import { preferredContext, type ReviewSession } from './review-session';
import { studyExamples } from './study-material';
import { entrySourceUrl } from './source-url';

export function reviewTime(value: number) {
  return new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function ReviewPanel({ session, cards, speechEnabled, onEnableSpeech, deferred, dueCount, nextDueAt, missingCount, revealed, busy, feedback, onReveal, onGrade, onStart, onLibrary, onEdit }: {
  onEnableSpeech: () => Promise<void>;
  speechEnabled: boolean; session: ReviewSession | null; cards: VocabularyEntry[]; deferred: VocabularyEntry[];
  dueCount: number; nextDueAt?: number; missingCount: number; revealed: boolean; busy: boolean; feedback: string;
  onReveal: () => void; onGrade: (again: boolean) => void; onStart: () => void; onLibrary: () => void; onEdit: (item: VocabularyEntry) => void;
}) {
  const card = cards[0];
  const [enablingSpeech, setEnablingSpeech] = useState(false);
  const [speechSetupError, setSpeechSetupError] = useState(false);
  async function enableSpeech() {
    setSpeechSetupError(false);
    setEnablingSpeech(true);
    try { await onEnableSpeech(); }
    catch { setSpeechSetupError(true); }
    finally { setEnablingSpeech(false); }
  }
  const revealButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { revealButton.current?.focus({ preventScroll: true }); }, [card?.key]);
  if (!card) return <section className="review"><div className="reviewCard review-complete">
    <h2>本轮完成</h2><p>记住了 {session?.passed ?? 0} 条 · 留待下轮 {deferred.length} 条</p>
    {deferred.length > 0 && <p>留待下轮的词条仍在词库，将在到期后加入新轮次。最早到期：<time>{reviewTime(Math.min(...deferred.map(item => item.review.dueAt)))}</time>。</p>}
    {missingCount > 0 && <p className="note">{missingCount} 条缺少释义，请先补全后复习。</p>}
    {feedback && <p className="review-feedback" role="status">{feedback}</p>}
    {dueCount > 0 ? <button className="primary" onClick={onStart}>开始下一轮（{dueCount}）</button> : <p className="note">当前没有到期内容。{nextDueAt ? `下次到期：${reviewTime(nextDueAt)}，届时可开始新轮次。` : '可以返回词库，继续收藏或整理内容。'}</p>}
    <button className={dueCount ? '' : 'primary'} onClick={onLibrary}>返回词库</button>
  </div></section>;
  const definition = card.definitions.find(text => text.trim());
  const context = preferredContext(card), material = studyExamples(card), url = entrySourceUrl(card);
  return <section className="review"><div className="reviewCard">
    <div className="review-progress"><p>本轮剩余 <strong>{cards.length}</strong>（含当前） · 已记住 {session?.passed ?? 0}</p><button onClick={onLibrary}>稍后继续</button></div>
    <details className="review-count-help"><summary>本轮与到期数量有什么区别？</summary><p>当前到期 {dueCount} 条，用于开始新轮次。本轮队列还会保留需要再试的词条，因此当前到期为 0 时仍可能继续复习。</p></details>
    <p className="review-task">{definition ? '回想词义，再显示答案' : '结合原句复习这个短语'}</p>
    <div className="review-title"><h2>{card.word}</h2>{speechEnabled && <SpeakButton key={card.key} enabled text={card.word} label="朗读词条" />}</div>
    {!speechEnabled && <div>
      <p className="note" id="review-speech-info">开启后可点击朗读，首次使用需确认下载语音模型。</p>
      <button disabled={enablingSpeech} aria-describedby="review-speech-info" onClick={() => { void enableSpeech(); }}>允许本机英语发音</button>
      {speechSetupError && <p role="alert">发音设置未能保存，请重试。</p>}
    </div>}
    {card.pronunciation && <p className="pron">{card.pronunciation}</p>}
    {context && <blockquote>{context.sourceText}</blockquote>}
    {!revealed ? <button ref={revealButton} className="primary reveal" onClick={onReveal}>显示答案</button> : <>
      <p className="review-definition">{definition ?? '此短语暂无释义。请结合原句复习。 / Review this phrase in its original sentence.'}</p>
      {(card.definitions.length > 1 || material.examples.length > 0 || card.notes || card.chineseMeaning) && <details className="review-material"><summary>更多释义、例句与笔记</summary>
        {card.definitions.length > 1 && <ol start={2}>{card.definitions.slice(1).map((text, i) => <li key={i}>{text}</li>)}</ol>}
        {material.examples.map((example, i) => <p className="example" key={i}>{example} <SpeakButton enabled={speechEnabled} text={example} label="朗读例句" /></p>)}
        {material.examples.length > 0 && <p className="note">例句来源：{material.source}</p>}
        {card.notes && <p className="personal-note">{card.notes}</p>}{card.chineseMeaning && <p className="zh">{card.chineseMeaning}</p>}
      </details>}
      {card.definitionSource && <p className="note">释义来源：{card.definitionSource === 'personal' ? '个人编辑' : card.definitionSource}</p>}
      {!material.examples.length && <p className="note">待补例句 <button onClick={() => onEdit(card)}>编辑内容</button></p>}
      {context && <details className="context"><summary>视频上下文</summary><p>{context.sourceText}</p>{context.secondaryText && <p>{context.secondaryText}</p>}{url && <a href={url} target="_blank" rel="noreferrer">返回视频</a>}</details>}
      <div className="grades"><div><button disabled={busy} onClick={() => onGrade(true)}>还不熟，再复习</button><p className="note">本轮稍后再试；若只剩当前条目，则留待下轮。</p></div><div><button className="primary" disabled={busy} onClick={() => onGrade(false)}>记住了，下一条</button><p className="note">记录已记住，按原有排程安排下次复习。</p></div></div>
    </>}
    {feedback && <p className="review-feedback" role="status">{feedback}</p>}
  </div></section>;
}
