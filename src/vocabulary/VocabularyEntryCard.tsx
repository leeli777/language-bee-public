import type { VocabularyEntry } from '@/shared/types';
import { SpeakButton } from '@/shared/ui/SpeakButton';
import { preferredContext, studyReady } from './review-session';
import { studyExamples } from './study-material';
import { entrySourceUrl } from './source-url';

function sourceClock(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  if (value >= 3600) return `${Math.floor(value / 3600)}:${String(Math.floor(value % 3600 / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

export function VocabularyEntryCard({ item, onEdit, onRemove, onMastered, onContext, speechEnabled }: {
  item: VocabularyEntry; speechEnabled: boolean; onEdit: (item: VocabularyEntry) => void;
  onRemove: (item: VocabularyEntry) => void; onMastered: (item: VocabularyEntry) => void;
  onContext: (item: VocabularyEntry, index: number) => void;
}) {
  const context = preferredContext(item);
  const material = studyExamples(item);
  const url = entrySourceUrl(item);
  const ready = studyReady(item);
  const emptyDefinition = item.kind === 'sentence' ? '整句收藏，用于阅读与回看。'
    : item.kind === 'phrase' && ready ? '暂无释义，将结合原句参与复习（可随时编辑补充）'
    : '暂无释义，可编辑补充。';
  return <article className="entry" aria-label={`词条：${item.word}`}>
    <div className="entryHead">
      <div className="entry-title"><h2>{item.word}</h2><SpeakButton enabled={speechEnabled} text={item.word} label="朗读词条" /></div>
      <span className={'status ' + item.status}>{item.status === 'mastered' ? '已掌握' : '学习中'}</span>
    </div>
    <p className="entry-meta">{item.kind === 'phrase' ? '短语 · ' : item.kind === 'sentence' ? '整句收藏 · ' : ''}{item.pronunciation}{item.partOfSpeech ? ' · ' + item.partOfSpeech : ''}</p>
    {item.marked === false && <p className="note">已取消视频标记，仍保留收藏与复习。</p>}
    <p className="entry-definition">{item.definitions[0] || emptyDefinition}</p>
    {context && <div className="context"><p className="context-preview">{context.sourceText}</p><small>{context.videoTitle} · {sourceClock(context.timestamp)}</small></div>}
    <details className="entry-details"><summary>更多释义、例句与笔记</summary>
      {item.definitions.length > 0 && <ol>{item.definitions.map((text, i) => <li key={i}>{text}</li>)}</ol>}
      {item.definitionSource && <p className="note">释义来源：{item.definitionSource === 'personal' ? '个人编辑' : item.definitionSource}</p>}
      {material.examples.map((example, i) => <p className="example" key={i}>{example} <SpeakButton enabled={speechEnabled} text={example} label="朗读例句" /></p>)}
      {material.examples.length ? <p className="note">例句来源：{material.source}</p> : <p className="note">暂无例句，可补全或编辑内容。</p>}
      {item.chineseMeaning && <p className="zh">{item.chineseMeaning}</p>}
      {item.notes && <p className="personal-note">{item.notes}</p>}
    </details>
    {context && <details className="entry-details"><summary>完整上下文与来源</summary>
      {item.contexts.length > 1 && <label>学习上下文<select aria-label={`选择 ${item.word} 的上下文`} value={item.preferredContext ?? item.contexts.length - 1}
        onChange={event => onContext(item, Number(event.target.value))}>{item.contexts.map((c, i) => <option key={i} value={i}>{i + 1}. {c.sourceText.slice(0, 70)}</option>)}</select></label>}
      {context.previousCue && <p className="note">前句：{context.previousCue.text}</p>}
      <p>{context.sourceText}</p>{context.secondaryText && <p>{context.secondaryText}</p>}
      {context.nextCue && <p className="note">后句：{context.nextCue.text}</p>}
    </details>}
    <div className="actions">
      {url && <a href={url} target="_blank" rel="noreferrer">返回视频</a>}
      <button onClick={() => onMastered(item)}>{item.status === 'mastered' ? '继续学习' : '标记掌握'}</button>
      <button onClick={() => onEdit(item)}>编辑内容</button>
    </div>
    <div className="entry-danger"><button className="danger" onClick={() => onRemove(item)}>移入回收区</button></div>
  </article>;
}
