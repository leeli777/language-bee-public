import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { Platform, UserPreferences, VocabContext, SubtitleCue } from '@/shared/types';
import type { SubtitleController } from '../subtitle-controller';
import { latestStartedRow, searchTranscript, type TranscriptRow } from '../transcript';
import type { PhraseSelection } from '@/vocabulary/phrases';
import { InteractiveText } from './InteractiveText';
import { useVocabularyMarks } from './useVocabularyMarks';
import { sendMessage } from '@/shared/messages';
import { normalizeWord } from '@/shared/words';
import { phraseKey } from '@/vocabulary/phrases';
import { cueBelongsToPage } from '../cue-source';
import type { LookupRequest } from './SubtitleOverlay';

function clock(time: number) {
  return `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
}

export function TranscriptPanel({ controller, platform, prefs, onSelectPhrase, practiceOpen = false, onPractice, onLookup, toggleTarget, panelStyle, onOpenChange }: {
  toggleTarget?: ShadowRoot | null;
  panelStyle?: CSSProperties;
  onOpenChange?: (open: boolean) => void;
  onLookup: (request: LookupRequest) => void;
  practiceOpen?: boolean;
  onPractice?: (cue: SubtitleCue) => void;
  controller: SubtitleController; platform: Platform; prefs: UserPreferences;
  onSelectPhrase: (context: VocabContext, initialSelection?: PhraseSelection) => void;
}) {
  const vocabulary = useVocabularyMarks();
  const [translationStatus, setTranslationStatus] = useState('');
  const [error, setError] = useState('');
  const [tools, setTools] = useState(false);
  const [selected, setSelected] = useState<TranscriptRow | null>(null);
  const [hint, setHint] = useState(false);
  const [open, setOpen] = useState(false);
  const [emptyReason, setEmptyReason] = useState<ReturnType<SubtitleController['transcriptEmptyReason']>>('waiting');
  const [useNativeFallback, setUseNativeFallback] = useState(false);
  const [rows, setRows] = useState<TranscriptRow[]>([]);
  const [query, setQuery] = useState('');
  const [follow, setFollow] = useState(true);
  const [time, setTime] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => { chrome.storage.local.get('language_bee_transcript_hint_seen').then(data => setHint(!data.language_bee_transcript_hint_seen)).catch(() => setHint(true)); }, []);
  useEffect(() => { onOpenChange?.(open && !practiceOpen); }, [open, practiceOpen, onOpenChange]);
  useEffect(() => { if (open && !practiceOpen) closeButton.current?.focus({ preventScroll: true }); }, [open, practiceOpen]);
  useEffect(() => {
    const reset = () => { setOpen(false); setFollow(true); setSelected(null); setTools(false); setRows([]); setUseNativeFallback(false); setError(''); setEmptyReason('waiting'); setQuery(''); setTime(0); };
    window.addEventListener('language-bee-session-change', reset);
    return () => window.removeEventListener('language-bee-session-change', reset);
  }, []);

  useEffect(() => { if (practiceOpen) setOpen(false); }, [practiceOpen]);

  const syncTime = () => setTime(controller.currentTime() + prefs.subtitleOffset);
  useLayoutEffect(() => {
    if (!open || practiceOpen) return;
    // Read only while visible; no new caption or translation requests.
    const refresh = () => {
      setTranslationStatus(controller.translationStatus?.() ?? '');
      const next = controller.transcript(useNativeFallback);
      if (!next.length) setEmptyReason(controller.transcriptEmptyReason());
      setRows(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    refresh();
    syncTime();
    const stopTimeUpdates = controller.onTimeUpdate(time => setTime(time + prefs.subtitleOffset));
    const timer = window.setInterval(refresh, 500);
    return () => { window.clearInterval(timer); stopTimeUpdates(); };
  }, [open, practiceOpen, controller, prefs.subtitleOffset, useNativeFallback]);

  const filtered = useMemo(() => searchTranscript(rows, query), [rows, query]);
  const active = latestStartedRow(filtered, time);
  const showEnglish = prefs.displayMode !== 'chinese';

  useLayoutEffect(() => {
    if (!open || !follow || query) return;
    const viewport = list.current;
    if (!viewport) return;
    const current = viewport.querySelector<HTMLElement>('[aria-current="true"]');
    viewport.scrollTop = current ? current.offsetTop - viewport.clientHeight / 3 : 0;
  }, [active, follow, query, open, filtered, prefs.displayMode]);

  const pauseFollow = () => setFollow(false);

  const close = () => { setOpen(false); toggle.current?.focus({ preventScroll: true }); };
  const rowContext = (row: TranscriptRow): VocabContext => ({
    sourceText: row.text, secondaryText: row.secondaryText,
    ...controller.neighbors(row), platform,
    videoTitle: document.title, url: location.href,
    timestamp: Math.max(0, row.startTime - prefs.subtitleOffset), savedAt: Date.now()
  });
  const sentenceKey = (text: string) => 'sentence:' + text.trim().replace(/\s+/g, ' ').toLowerCase();
  const marked = (key: string) => !!vocabulary[key] && vocabulary[key].marked !== false;
  const mark = async (text: string, kind: 'word' | 'phrase' | 'sentence', row: TranscriptRow) => {
    if (!cueBelongsToPage(row)) return;
    setError('');
    try {
      const context = rowContext(row);
      const result = await sendMessage<{ saved: boolean; key: string }>(kind === 'word' ? { type: 'TOGGLE_VOCABULARY', payload: { word: text, context } } : { type: 'TOGGLE_ITEM', payload: { text, kind, context } });
      if (result.saved && kind !== 'sentence') void sendMessage({ type: 'FILL_STUDY_MATERIAL', payload: { key: result.key } }).catch(() => {});
    } catch (e) { setError(String(e)); }
  };
  const toolRow = selected ?? filtered[active];
  const toggleButton = <button ref={toggle} className="lb-transcript-toggle" disabled={practiceOpen}
    title={practiceOpen ? '关闭精听后可打开逐字稿' : '逐字稿（Transcript）'} aria-label="逐字稿（Transcript）" aria-expanded={open && !practiceOpen}
    onKeyDown={event => event.stopPropagation()} data-lb-dismiss
    onClick={event => { event.stopPropagation(); setOpen(value => !value); }}>
    <img src={globalThis.chrome?.runtime?.getURL('icons/bee-32.png')} alt="" width={20} height={20} />
  </button>;
  return <div className="lb-transcript-shell" onKeyDown={event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  }}>
    {toggleTarget === null ? null : toggleTarget ? createPortal(toggleButton, toggleTarget) : toggleButton}
    {open && !practiceOpen && <aside id="lb-transcript" className="lb-transcript" style={panelStyle} aria-label="逐字稿">
      <header><strong>逐字稿</strong><div className="lb-transcript-actions"><button aria-label="逐字稿帮助" aria-expanded={hint} onClick={() => setHint(value => !value)}>?</button><button aria-label="字幕工具" aria-expanded={tools} onClick={() => setTools(value => !value)}>⋯</button><button ref={closeButton} aria-label="关闭逐字稿" data-lb-dismiss onClick={close}>×</button></div></header>
      <p className="lb-transcript-note">{platform === 'netflix'
        ? controller.transcriptComplete() ? '整集字幕' : '仅已捕获字幕 · 完整字幕暂不可用'
        : rows[0]?.id.startsWith('youtube-native-transcript-') ? 'YouTube 原生逐字稿 · 用于查词和收藏' : '当前视频字幕'}</p>
      {error && <p role="alert">{error}</p>}
      {controller.canPrepareTranslation?.() && <button onClick={() => { void controller.prepareTranslation(); }}>准备整集中文 / 继续</button>}
      {hint && <p className="lb-transcript-note lb-transcript-help">点单词查词，点时间或行空白跳转；右键收藏单词或整句。点短语上方的色条可查短语，或选中字幕行后用「⋯ → 手动选择短语」。<button aria-label="知道了" onClick={() => { setHint(false); void chrome.storage.local.set({ language_bee_transcript_hint_seen: true }).catch(() => {}); }}>知道了</button></p>}
      {tools && <div className="lb-transcript-tools">
        <label><input type="checkbox" checked={prefs.showPhraseMarks} onChange={e => { void sendMessage({ type: 'SET_PREFERENCES', payload: { showPhraseMarks: e.target.checked } }); }} />显示常用短语标记</label>
        <button disabled={!toolRow || !!controller.practiceUnavailable(toolRow)} onClick={() => { if (toolRow && cueBelongsToPage(toolRow)) onPractice?.(toolRow); }}>精听选中句</button>
        <button disabled={!toolRow} onClick={() => { if (toolRow && cueBelongsToPage(toolRow)) onSelectPhrase(rowContext(toolRow)); }}>手动选择短语</button>
      </div>}
      {translationStatus && <p className="lb-transcript-count" role="status">{translationStatus}</p>}
      <input aria-label="搜索逐字稿" placeholder="搜索字幕…" value={query}
        onChange={event => { setQuery(event.target.value); pauseFollow(); if (list.current) list.current.scrollTop = 0; }} />
      <label><input type="checkbox" checked={follow} onChange={event => { if (event.target.checked) { syncTime(); setQuery(''); setFollow(true); } else pauseFollow(); }} /> 跟随当前句</label>
      <div className="lb-transcript-count" role="status">{filtered.length} {query ? '条匹配' : '条字幕'} · {query ? '搜索中，跟随已暂停' : follow ? '自动跟随' : '浏览中，勾选以恢复跟随'}</div>
      {/* Automatic scrolling and browser scroll anchoring must not suspend follow. */}
      <div className="lb-transcript-list" ref={list} onWheel={pauseFollow} onTouchMove={pauseFollow}
        onPointerDown={event => { if (event.target === event.currentTarget) pauseFollow(); }}
        onKeyDown={event => { if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key)) pauseFollow(); }}>
        {!rows.length && <div className="lb-transcript-empty" role="status">
          {emptyReason === 'ad' ? <><strong>正在播放广告</strong><p>广告结束后，正片字幕会自动载入。</p></>
            : emptyReason === 'paused' ? <><strong>视频尚未播放</strong><p>请点击播放以载入英文字幕。</p></>
            : emptyReason === 'unavailable' ? <><strong>当前视频没有英文字幕</strong><p>可以换一个带英文字幕的视频。</p></>
            : <><strong>等待英文字幕</strong><p>{platform === 'youtube' ? '在播放器右下角打开 CC（字幕），再到设置 ⚙ → 字幕，选择英文。' : '请在播放器中打开英文字幕。'}字幕载入后会自动显示在这里。</p></>}
        </div>}
        {!rows.length && (emptyReason === 'waiting' || emptyReason === 'paused') && platform === 'youtube' && showEnglish && prefs.primaryLanguage.split('-')[0] === 'en' &&
          <div className="lb-transcript-empty">
            <p>若 CC 已开启仍无字幕，请在视频简介中打开 YouTube 的「显示逐字稿」，确认是英文后再读取。</p>
            <button onClick={() => {
              if (!controller.nativeTranscript().length) { setError('暂未读取到逐字稿。打开原生逐字稿后稍候再试。'); return; }
              setError(''); setUseNativeFallback(true);
            }}>读取英文逐字稿</button>
          </div>}
        {rows.length > 0 && !filtered.length && <p>没有匹配的字幕，请尝试其他关键词。</p>}
        {filtered.map((row, index) => <div key={`${row.id}:${row.startTime}`} className={'lb-transcript-row' + (marked(sentenceKey(row.text)) ? ' lb-sentence-saved' : '')}
          aria-current={index === active ? 'true' : undefined}
          tabIndex={0} role="group" aria-label={`字幕 ${clock(row.startTime)}`}
          onClick={() => { if (!cueBelongsToPage(row)) return; setSelected(row); controller.seek(row.startTime); }}
          onKeyDown={event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter') { event.preventDefault(); setSelected(row); controller.seek(row.startTime); } if (event.key === 'F10' && event.shiftKey) { event.preventDefault(); void mark(row.text, 'sentence', row); } }}
          onContextMenu={event => { event.preventDefault(); void mark(row.text, 'sentence', row); }}>
          <time>{clock(row.startTime)}</time>
          {showEnglish && <InteractiveText text={row.text} marks={prefs.showPhraseMarks}
            isMarked={phrase => marked(phraseKey(phrase))}
            onPhrase={(phrase, anchor) => { if (!cueBelongsToPage(row)) return; setSelected(row); onLookup({ text: phrase.phrase, kind: 'phrase', context: rowContext(row), anchor }); }}
            onMarkPhrase={phrase => { void mark(phrase.phrase, 'phrase', row); }}
            renderWord={(token, index) => <button key={index} className={'lb-word' + (marked(normalizeWord(token)) && vocabulary[normalizeWord(token)]?.status === 'learning' ? ' lb-word-marked' : '')}
              onClick={event => { event.stopPropagation(); if (!cueBelongsToPage(row)) return; setSelected(row); onLookup({ text: token, kind: 'word', context: rowContext(row), anchor: event.currentTarget }); }}
              onContextMenu={event => { event.preventDefault(); event.stopPropagation(); void mark(normalizeWord(token), 'word', row); }}>{token}</button>} />}
          {prefs.displayMode !== 'english' && <div className="lb-transcript-translation">{row.secondaryText || (prefs.displayMode === 'chinese' ? '暂无翻译' : '')}</div>}
        </div>)}
      </div>
    </aside>}
  </div>;
}
