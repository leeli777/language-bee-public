import { useEffect, useRef, useState } from 'react';
import type { VocabContext, VocabularyEntry } from '@/shared/types';
import { sendMessage } from '@/shared/messages';
import { phraseTokens, selectedPhrase, type PhraseSelection } from '@/vocabulary/phrases';

export function PhrasePicker({ context, initialSelection, onClose }: {
  context: VocabContext;
  initialSelection?: PhraseSelection;
  onClose: () => void;
}) {
  const validInitial = initialSelection && selectedPhrase(
    context.sourceText,
    initialSelection.startToken,
    initialSelection.endToken
  ) ? initialSelection : undefined;
  const [start, setStart] = useState<number | null>(validInitial?.startToken ?? null);
  const [end, setEnd] = useState<number | null>(validInitial?.endToken ?? null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const initialFocus = useRef<HTMLButtonElement>(null);
  const initialFocusIndex = validInitial?.startToken ?? 0;
  useEffect(() => { initialFocus.current?.focus(); }, []);
  const tokens = phraseTokens(context.sourceText);
  const phrase = start !== null && end !== null ? selectedPhrase(context.sourceText, start, end) : null;
  async function save() {
    if (!phrase || saving || saved) return;
    setSaving(true);
    setStatus('');
    try {
      const result = await sendMessage<{ entry?: VocabularyEntry; error?: string }>({ type: 'SAVE_PHRASE', payload: { phrase, context } });
      if (!result.entry) throw new Error(result.error || '收藏失败，请重试。');
      setSaved(true);
      setStatus('已收藏到词库');
    } catch { setStatus('无法收藏，请重试。'); }
    finally { setSaving(false); }
  }
  return <section className="lb-card lb-phrase-picker" role="dialog" aria-label="选择短语"
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
    <button className="lb-close" aria-label="关闭短语选择" onClick={onClose}>×</button>
    <strong>选择短语</strong>
    <p>选择首词和末词。播放继续时，当前句子会保持不变。</p>
    <div className="lb-phrase-tokens">{tokens.map((token, index) => <button key={index} ref={index === initialFocusIndex ? initialFocus : undefined}
      aria-label={`第 ${index + 1} 个单词：${token}`}
      aria-pressed={start !== null && index >= Math.min(start, end ?? start) && index <= Math.max(start, end ?? start)}
      disabled={saving}
      onClick={() => {
        if (start === null || end !== null) { setStart(index); setEnd(null); }
        else setEnd(index);
        setStatus(''); setSaved(false);
      }}>{token}</button>)}</div>
    <p className="lb-phrase-preview">{phrase || (start === null ? '请选择首词。' : end === null ? '请选择末词。' : '请选择 2–30 个单词（最多 200 个字符）。')}</p>
    <button className="lb-save" disabled={!phrase || saving || saved} onClick={save}>{saved ? '已收藏 ✓' : saving ? '正在收藏…' : '收藏短语'}</button>
    <p role="status">{status}</p>
    <button className="lb-phrase-cancel" onClick={onClose}>{saved ? '完成' : '取消'}</button>
  </section>;
}
