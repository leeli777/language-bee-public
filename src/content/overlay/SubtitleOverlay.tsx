import { hasSpeech } from '@/shared/speech-policy';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  DictionaryEntry,
  Platform,
  SubtitleCue,
  UserPreferences,
  VocabContext,
  VocabStatus
} from '@/shared/types';
import {
  sendMessage,
  type LookupResponse,
  type VocabularyProfileResponse
} from '@/shared/messages';
import {
  emptyVocabularyProfile,
  shouldHighlightLikelyUnknown,
  VOCABULARY_PROFILE_KEY,
  type VocabularyProfile
} from '@/vocabulary/assessment';
import { normalizeWord, stripWordEdges } from '@/shared/words';
import { buildCustomDictionaryUrl } from '@/shared/urls';
import { SpeakButton } from '@/shared/ui/SpeakButton';
import { InteractiveText } from './InteractiveText';
import { useVocabularyMarks } from './useVocabularyMarks';
import { phraseKey } from '@/vocabulary/phrases';
import { LookupSession } from '../lookup-session';
import { placeLookup } from './lookup-placement';
import { cueBelongsToPage } from '../cue-source';
import type { YouTubeLayout } from '../youtube-player';

function cleanWord(word: string) {
  return stripWordEdges(word);
}

export interface LookupRequest { text: string; kind: 'word' | 'phrase'; context: VocabContext; anchor: HTMLButtonElement; }

export function SubtitleOverlay(props: {
  playerLayout?: YouTubeLayout | null;
  transcriptOpen?: boolean;
  request?: LookupRequest | null;
  hiddenForPractice?: boolean;
  onCaptionVisibility?: (visible: boolean) => void;
  getVideo?: () => HTMLVideoElement | null;
  primary: SubtitleCue | null;
  secondary: SubtitleCue | null;
  prefs: UserPreferences;
  platform: Platform;
  currentTime: () => number;
  neighbors: (cue: SubtitleCue) => Pick<VocabContext, 'previousCue' | 'nextCue'>;
}) {
  const { primary, secondary, prefs, platform, currentTime } = props;
  const [kind, setKind] = useState<'word' | 'phrase'>('word');
  const [error, setError] = useState('');
  const external = useRef(false);
  const vocabulary = useVocabularyMarks();
  const [word, setWord] = useState('');
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [statuses, setStatuses] = useState<Record<string, VocabStatus>>({});
  const [profile, setProfile] = useState<VocabularyProfile>(emptyVocabularyProfile());
  const lookupSequence = useRef(0);
  const lookupContext = useRef<VocabContext | null>(null);
  const [anchor, setAnchor] = useState({ left: 12, top: 12, width: 340, maxHeight: 300 });
  const lookupAnchor = useRef<HTMLButtonElement | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const videoGetter = useRef(props.getVideo);
  videoGetter.current = props.getVideo;
  const session = useMemo(() => new LookupSession(() => videoGetter.current?.() ?? null, () => {
    lookupSequence.current++;
    setWord(''); setEntry(null); setLoading(false);
    lookupContext.current = null;
  }), []);

  useEffect(() => {
    if (!external.current || props.hiddenForPractice) session.dismiss(false);
  }, [primary?.id, primary?.text, props.hiddenForPractice, session]);

  useEffect(() => { session.dismiss(false); }, [prefs.onlineDictionaryEnabled, session]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (path.some(node => node instanceof Element && node.matches('.lb-lookup-card, .lb-word, .lb-phrase-mark'))) return;
      // Native controls keep the original input; do not race their play/seek.
      const interactive = path.some(node => node instanceof Element &&
        node.matches('button, a, input, select, textarea, video, .lb-transcript-row, [role="button"], [role="slider"]'));
      const dismissControl = path.some(node => node instanceof Element && node.hasAttribute('data-lb-dismiss'));
      session.dismiss(dismissControl || !interactive);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); closeLookup();
    };
    const abandon = () => session.dismiss(false);
    const visibility = () => { if (document.hidden) abandon(); };
    if (word) {
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', keyboard, true);
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('language-bee-session-change', abandon);
    }
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', keyboard, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('language-bee-session-change', abandon);
    };
  }, [word, session]);
  useEffect(() => () => { lookupSequence.current++; session.dispose(); }, [session]);

  function closeLookup() {
    const source = lookupAnchor.current;
    session.dismiss(true);
    if (source?.isConnected) source.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!word) return;
    const position = () => {
      const element = lookupAnchor.current;
      const rect = element?.getBoundingClientRect();
      if (!element?.isConnected || !rect || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) {
        session.dismiss(true); return;
      }
      const next = placeLookup(rect, { width: innerWidth, height: innerHeight }, Math.max(96, card.current?.scrollHeight ?? 300));
      setAnchor(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    position();
    const observer = new ResizeObserver(position);
    if (card.current) observer.observe(card.current);
    document.addEventListener('scroll', position, true);
    document.addEventListener('fullscreenchange', position);
    window.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      document.removeEventListener('scroll', position, true);
      document.removeEventListener('fullscreenchange', position);
      window.removeEventListener('resize', position);
    };
  }, [word, entry, loading, session]);


  useEffect(() => {
    sendMessage<VocabularyProfileResponse>({ type: 'GET_VOCABULARY_PROFILE' }).then(result => {
      setProfile(result.profile);
    }).catch(() => {});

    const listener = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string
    ) => {
      if (area === 'local' && changes[VOCABULARY_PROFILE_KEY]?.newValue) {
        setProfile({
          ...emptyVocabularyProfile(),
          ...changes[VOCABULARY_PROFILE_KEY].newValue
        });
      }
    };

    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  useEffect(() => {
    setStatuses(Object.fromEntries(Object.values(vocabulary).map(item => [item.key, item.status === 'mastered' ? 'mastered' : item.marked === false ? undefined : item.status]).filter((pair): pair is [string, VocabStatus] => pair[1] !== undefined)));
  }, [vocabulary]);
  useEffect(() => {
    if (props.request) { external.current = true; void lookup(props.request.text, props.request.anchor, props.request.context, props.request.kind); }
  }, [props.request]);

  function currentContext(): VocabContext | null {
    if (!primary || !cueBelongsToPage(primary)) return null;
    return {
      sourceText: primary.text,
      ...props.neighbors(primary),
      secondaryText: secondary?.text,
      platform,
      videoTitle: document.title,
      url: location.href,
      timestamp: currentTime() || primary.startTime,
      savedAt: Date.now()
    };
  }

  async function lookup(raw: string, element: HTMLButtonElement, context?: VocabContext, lookupKind: 'word' | 'phrase' = 'word') {
    const nextWord = lookupKind === 'phrase' ? raw.trim() : cleanWord(raw);
    setKind(lookupKind); setError('');
    if (!context) external.current = false;
    if (!nextWord || nextWord.length < 2) return;
    const sourceContext = context ?? currentContext();
    if (!sourceContext) return;
    lookupAnchor.current = element;
    setAnchor(placeLookup(element.getBoundingClientRect(), { width: innerWidth, height: innerHeight }));
    session.open();
    const sequence = ++lookupSequence.current;
    lookupContext.current = sourceContext;

    setWord(nextWord);
    setEntry(null);
    setLookupFailed(false);
    setSaved(lookupKind === 'phrase' ? vocabulary[phraseKey(nextWord)]?.marked !== false && !!vocabulary[phraseKey(nextWord)] : statuses[normalizeWord(nextWord)] === 'learning');
    setLoading(true);

    const localLookup = () => sendMessage<LookupResponse>({
      type: 'LOOKUP_LOCAL_WORD',
      payload: { word: nextWord }
    });

    try {
      const result = await (lookupKind === 'phrase' ? localLookup() : sendMessage<LookupResponse>({
        type: 'LOOKUP_WORD',
        payload: { word: nextWord }
      }).catch(async error => {
        // Keep packaged entries available if the complete lookup fails.
        if (sequence !== lookupSequence.current) throw error;
        const local = await localLookup();
        if (local.entry) return local;
        throw error;
      }));
      if (sequence === lookupSequence.current) setEntry(result.entry);
    } catch {
      if (sequence === lookupSequence.current) setLookupFailed(true);
    } finally {
      if (sequence === lookupSequence.current) setLoading(false);
    }
  }

  async function save() {
    if (!entry) return;
    const context = lookupContext.current;
    if (!context) return;

    const sequence = lookupSequence.current;
    try {
      if (kind === 'phrase') {
        await sendMessage({ type: 'SAVE_PHRASE', payload: { phrase: word, context } });
        await sendMessage({ type: 'FILL_STUDY_MATERIAL', payload: { key: phraseKey(word) } });
      } else await sendMessage({ type: 'SAVE_VOCABULARY', payload: { dictionary: entry, context } });
    } catch (e) { setError(String(e)); return; }
    // Persistence belongs to the captured word, even if its card has closed.
    const key = kind === 'phrase' ? phraseKey(word) : normalizeWord(entry.word);
    setStatuses(previous => ({ ...previous, [key]: 'learning' }));
    if (sequence !== lookupSequence.current) return;
    setSaved(true);
  }

  async function toggleUnknown(raw: string) {
    const nextWord = cleanWord(raw);
    const context = currentContext();
    if (!nextWord || !context) return;

    const result = await sendMessage<{
      saved: boolean;
      key: string;
      status: 'learning' | null;
    }>({
      type: 'TOGGLE_VOCABULARY',
      payload: { word: nextWord, context }
    });

    setStatuses(previous => {
      const next = { ...previous };
      if (result.saved) next[result.key] = 'learning';
      else delete next[result.key];
      return next;
    });

    if (normalizeWord(word) === result.key) {
      setSaved(result.saved);
    }

    // Right-click marking is local-first and already complete at this point.
    // Enrich the saved item opportunistically without making the mark depend
    // on dictionary/network availability.
    if (result.saved) {
      void sendMessage<LookupResponse>({
        type: 'LOOKUP_WORD',
        payload: {
          word: nextWord
        }
      }).then(lookupResult => {
        if (!lookupResult.entry) return;
        return sendMessage({
          type: 'ENRICH_VOCABULARY',
          payload: { dictionary: lookupResult.entry }
        });
      }).catch(() => undefined);
    }
  }

  const layout = props.playerLayout;
  const reservedRight = layout && props.transcriptOpen && layout.panel.left < layout.player.left + layout.player.width
    ? Math.max(0, layout.player.left + layout.player.width - layout.panel.left + 12) : 0;
  const frameVisible = props.playerLayout === undefined || !!layout && layout.visible && layout.player.width - reservedRight > 280;
  const captionsVisible = !props.hiddenForPractice && frameVisible && Boolean(prefs.displayMode !== 'chinese' && primary || prefs.displayMode !== 'english' && secondary);
  useEffect(() => {
    props.onCaptionVisibility?.(captionsVisible);
    return () => props.onCaptionVisibility?.(false);
  }, [captionsVisible, props.onCaptionVisibility]);
  const showEnglish = !props.hiddenForPractice && prefs.displayMode !== 'chinese';
  if (props.hiddenForPractice || (!primary && !secondary && !word)) return null;

  const showChinese = prefs.displayMode !== 'english';
  const encodedWord = encodeURIComponent(word);
  const customDictionaryUrl = buildCustomDictionaryUrl(
    prefs.customDictionaryUrlTemplate,
    word
  );
  const frameStyle: CSSProperties | undefined = layout ? {
    ...layout.player, clipPath: `inset(${layout.clipTop}px 0 0)`,
    display: layout.visible && layout.player.width - reservedRight > 280 ? undefined : 'none',
    '--lb-controls-clearance': `${layout.controlsClearance}px`, '--lb-subtitle-right': `${reservedRight}px`,
    '--lb-clip-top': `${layout.clipTop}px`,
  } as CSSProperties : props.playerLayout === null ? { display: 'none' } : undefined;

  return <>
    {error && !word && <div className="lb-card" role="alert">{error}<button onClick={() => setError('')}>关闭</button></div>}
    <div className={props.playerLayout !== undefined ? 'lb-player-subtitles' : undefined} style={frameStyle}>
    <div className="lb-subtitle-area"><div className="lb-overlay" style={{ fontSize: prefs.fontSize }}>
      {showEnglish && primary && (
        <div className="lb-line lb-primary">
          <InteractiveText text={primary.text} marks={prefs.showPhraseMarks}
            isMarked={phrase => !!vocabulary[phraseKey(phrase)] && vocabulary[phraseKey(phrase)].marked !== false}
            onPhrase={(phrase, anchor) => { void lookup(phrase.phrase, anchor, undefined, 'phrase'); }}
            onMarkPhrase={phrase => { const context = currentContext(); if (context) void sendMessage({ type: 'TOGGLE_ITEM', payload: { text: phrase.phrase, kind: 'phrase', context } }).then(result => { if ((result as {saved: boolean}).saved) return sendMessage({ type: 'FILL_STUDY_MATERIAL', payload: { key: phraseKey(phrase.phrase) } }); }).catch(e => setError(String(e))); }}
            renderWord={(token, index) => {
            const cleaned = cleanWord(token);
            const key = normalizeWord(cleaned);
            const status = statuses[key];
            const likelyUnknown =
              prefs.highlightLikelyUnknown &&
              shouldHighlightLikelyUnknown({
                word: cleaned,
                displayWord: token,
                tokenIndex: index * 2,
                profile,
                savedStatus: status
              });

            const className = [
              'lb-word',
              status === 'learning' ? 'lb-word-marked' : '',
              likelyUnknown ? 'lb-word-likely' : ''
            ].filter(Boolean).join(' ');

            return <button
              key={index}
              className={className}
              onClick={event => { event.stopPropagation(); void lookup(token, event.currentTarget); }}
              onContextMenu={event => {
                event.preventDefault();
                void toggleUnknown(token).catch(e => setError(String(e)));
              }}
              title={
                status === 'learning'
                  ? '已标为生词 · 右键取消标记'
                  : likelyUnknown
                    ? '可能不熟悉 · 右键收藏'
                    : '点击查词 · 右键标为生词'
              }
            >
              {token}
            </button>;
          }} />
        </div>
      )}

      {showChinese && secondary && (
        <div className="lb-line lb-secondary">{secondary.text}</div>
      )}
    </div></div></div>

    {word && (
      <div ref={card} className="lb-card lb-lookup-card" role="dialog" aria-label={`释义：${word}`}
        style={{ ...anchor, bottom: 'auto' }}
        onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        <button
          className="lb-close"
          aria-label="关闭释义"
          onClick={closeLookup}
        >
          ×
        </button>

        <div className="lb-head">
          <strong>{word}</strong><SpeakButton enabled={hasSpeech(prefs)} text={word} />
          {entry?.pronunciation && <span className="lb-ipa">{entry.pronunciation}</span>}
          {entry?.partOfSpeech && <span className="lb-pos">{entry.partOfSpeech}</span>}
        </div>

        {error && <p role="alert">{error}</p>}
        {loading && <div className="lb-muted" role="status">正在查词…</div>}

        {!loading && entry && <>
          <p className="lb-brief-definition">{entry.definitions[0]}</p>
          {entry.chineseMeaning && <div className="lb-chinese">{entry.chineseMeaning}</div>}

          <details key={word} className="lb-lookup-more">
            <summary>更多释义与词典</summary>
            {entry.definitions.length > 1 && <ol start={2}>{entry.definitions.slice(1).map((definition, index) => <li key={index}>{definition}</li>)}</ol>}
            {entry.examples?.[0] && <div className="lb-example">{entry.examples[0]}</div>}
          <div className="lb-dictionaries">
            <a href={'https://dictionary.cambridge.org/dictionary/english/' + encodedWord} target="_blank" rel="noreferrer">Cambridge</a>
            <a href={'https://www.oxfordlearnersdictionaries.com/definition/english/' + encodedWord} target="_blank" rel="noreferrer">Oxford</a>
            <a href={'https://www.ldoceonline.com/dictionary/' + encodedWord} target="_blank" rel="noreferrer">Longman</a>
            <a href={'https://www.merriam-webster.com/dictionary/' + encodedWord} target="_blank" rel="noreferrer">Merriam-Webster</a>
            {customDictionaryUrl && (
              <a href={customDictionaryUrl} target="_blank" rel="noreferrer">
                {prefs.customDictionaryName || '自定义词典'}
              </a>
            )}
          </div>

          </details>
          <button className="lb-lookup-save" onClick={save} disabled={saved}>
            {saved ? '已收藏 ✓' : kind === 'phrase' ? '＋ 收藏短语' : '＋ 收藏单词'}
          </button>
        </>}

        {!loading && !entry && <div className="lb-muted" role="status">{lookupFailed ? '词典暂不可用，可重试或先收藏待补全。' : '暂未找到可靠释义，可收藏后在词库补充。'}
          {lookupFailed && <button className="lb-lookup-save" onClick={() => { if (lookupAnchor.current) void lookup(word, lookupAnchor.current, lookupContext.current ?? undefined, kind); }}>重试查词</button>}
          <button className="lb-lookup-save" disabled={saved} onClick={async () => { const context = lookupContext.current; if (!context) return; try { await sendMessage(kind === 'phrase' ? { type: 'SAVE_PHRASE', payload: { phrase: word, context } } : { type: 'SAVE_VOCABULARY', payload: { dictionary: { word, language: 'en', partOfSpeech: '', definitions: [] }, context } }); setSaved(true); } catch (e) { setError(String(e)); } }}>{saved ? '已收藏' : '收藏待补全'}</button>
        </div>}
      </div>
    )}
  </>;
}
