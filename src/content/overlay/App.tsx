import { watchLocalStorage } from '@/shared/extension-context';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useVocabularyMarks } from './useVocabularyMarks';
import { useVocabularyProfile } from './useVocabularyProfile';
import { useCaptionOwnership } from './useCaptionOwnership';
import { siteEnabled } from '@/shared/site-preferences';
import { SubtitleController } from '../subtitle-controller';
import { SubtitleOverlay, type LookupRequest } from './SubtitleOverlay';
import { TranscriptPanel } from './TranscriptPanel';
import { PhrasePicker } from './PhrasePicker';
import { CueListeningPanel } from './CueListeningPanel';
import type { SubtitleAdapter, SubtitleCue, UserPreferences, VocabContext } from '@/shared/types';
import { applyTheme } from '@/shared/theme';
import { normalizePreferences } from '@/shared/preferences';
import { DEFAULT_PREFERENCES } from '@/shared/types';
import { sendMessage, type PreferencesResponse } from '@/shared/messages';
import type { PhraseSelection } from '@/vocabulary/phrases';
import { restoreSourcePosition } from '../source-position';
import { watchYouTubePlayer, type YouTubeLayout } from '../youtube-player';

interface PhrasePickerRequest {
  context: VocabContext;
  initialSelection?: PhraseSelection;
}

export function App({ adapter, onCaptionVisibility }: { adapter: SubtitleAdapter; onCaptionVisibility?: (active: boolean) => void }) {
  const [startupError, setStartupError] = useState(false);
  const [startupDismissed, setStartupDismissed] = useState(false);
  const [lookupRequest, setLookupRequest] = useState<LookupRequest | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [{ primary, secondary }, setSubtitles] = useState<{ primary: SubtitleCue | null; secondary: SubtitleCue | null }>({ primary: null, secondary: null });
  const [captionRendered, setCaptionRendered] = useState(false);
  const [session, setSession] = useState(0);
  const [phraseRequest, setPhraseRequest] = useState<PhrasePickerRequest | null>(null);
  const [playerLayout, setPlayerLayout] = useState<YouTubeLayout | null>(null);
  const { vocabulary, updateWordMark } = useVocabularyMarks();
  const profile = useVocabularyProfile();
  const highlightProfile = prefs.highlightLikelyUnknown && profile.status === 'complete' && profile.highlightBand != null ? profile : undefined;
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  useEffect(() => {
    if (adapter.platform === 'youtube') return watchYouTubePlayer(() => adapter.getVideoElement(), setPlayerLayout);
  }, [adapter]);
  const controller = useMemo(() => new SubtitleController(adapter, DEFAULT_PREFERENCES), [adapter]);
  const listening = useSyncExternalStore(controller.listening.subscribe, controller.listening.getSnapshot, controller.listening.getSnapshot);
  useCaptionOwnership({
    netflix: adapter.platform === 'netflix' && prefs.displayMode !== 'chinese',
    scope: `${session}:${prefs.primaryLanguage}:${prefs.secondaryLanguage}:${prefs.displayMode}`,
    enabled: siteEnabled(prefs, adapter.platform) && !startupError,
    rendered: captionRendered,
    complete: controller.transcriptComplete(),
    practicing: Boolean(listening.cue),
    onChange: onCaptionVisibility,
  });
  const practiceOpener = useRef<HTMLElement | null>(null);
  const openPractice = (cue: SubtitleCue) => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    practiceOpener.current = active instanceof HTMLElement ? active : null;
    if (controller.practice(cue)) setPhraseRequest(null);
  };
  const closePractice = () => {
    controller.listening.close();
    requestAnimationFrame(() => {
      if (practiceOpener.current?.isConnected) practiceOpener.current.focus();
      else (playerLayout?.control ?? document.getElementById('language-bee-root')?.shadowRoot)?.querySelector<HTMLButtonElement>('.lb-transcript-toggle')?.focus();
    });
  };
  const openPhrasePicker = (context: VocabContext, initialSelection?: PhraseSelection) => {
    controller.listening.close();
    setPhraseRequest({ context, initialSelection });
  };

  useEffect(() => {
    let alive = true;
    let revision = 0;
    let stopSourceSeek = () => {};
    controller.setUpdateCallback((a, b) => {
      setSubtitles({ primary: a, secondary: b });
    });

    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.language_bee_preferences?.newValue) {
        revision++;
        const next = normalizePreferences(changes.language_bee_preferences.newValue);
        setPrefs(next);
        void controller.updatePreferences(next).catch(() => { setStartupError(true); onCaptionVisibility?.(false); });
      }
    };

    const visibility = () => { if (document.hidden) controller.listening.close(); };
    document.addEventListener('visibilitychange', visibility);
    const stopWatchingStorage = watchLocalStorage(listener);
    void (async () => {
      let initialRevision, result: PreferencesResponse;
      do {
        initialRevision = revision;
        result = await sendMessage<PreferencesResponse>({ type: 'GET_PREFERENCES' });
      } while (alive && revision !== initialRevision);
      if (!alive) return;
      const preferences = normalizePreferences(result.preferences);
      setPrefs(preferences);
      await controller.updatePreferences(preferences, { preservePlaybackSpeed: true });
      await controller.initialize();
      if (alive) stopSourceSeek = restoreSourcePosition(adapter);
    })().catch(() => { if (alive) { setStartupError(true); onCaptionVisibility?.(false); } });
    return () => {
      alive = false;
      stopSourceSeek();
      document.removeEventListener('visibilitychange', visibility);
      stopWatchingStorage();
      controller.cleanup();
    };
  }, [controller, onCaptionVisibility]);

  useEffect(() => { const host = document.getElementById('language-bee-root'); if (host) applyTheme(host, prefs.theme); }, [prefs.theme]);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-language-bee-practice', Boolean(listening.cue));
    return () => document.documentElement.removeAttribute('data-language-bee-practice');
  }, [Boolean(listening.cue)]);

  useEffect(() => {
    const resetSession = () => {
      setLookupRequest(null);
      setPhraseRequest(null);
      setSession(value => value + 1);
      void controller.resetSession().catch(() => { setStartupError(true); onCaptionVisibility?.(false); });
    };
    window.addEventListener('language-bee-session-change', resetSession);
    return () => window.removeEventListener('language-bee-session-change', resetSession);
  }, [controller, onCaptionVisibility]);

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.composedPath()[0];
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]')) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        controller.previous();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        controller.next();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        controller.repeat();
      } else if (e.key === ' ') {
        e.preventDefault();
        controller.togglePlay();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [controller]);

  return <>{startupError && !startupDismissed && <div className="lb-startup-error" role="alert"><p>Language Bee 暂时无法初始化，已保留原生字幕。</p><button onClick={() => location.reload()}>刷新视频页</button><button onClick={() => setStartupDismissed(true)}>关闭提示</button></div>}<TranscriptPanel vocabulary={vocabulary} updateWordMark={updateWordMark} highlightProfile={highlightProfile} onLookup={setLookupRequest} controller={controller} platform={adapter.platform} prefs={prefs} onSelectPhrase={openPhrasePicker} practiceOpen={Boolean(listening.cue)} onPractice={openPractice}
    toggleTarget={adapter.platform === 'youtube' ? playerLayout?.control ?? null : undefined}
    panelStyle={adapter.platform === 'youtube' && playerLayout ? { ...playerLayout.panel, right: 'auto', bottom: 'auto' } : undefined}
    onOpenChange={setTranscriptOpen} />
  <SubtitleOverlay key={session} vocabulary={vocabulary} updateWordMark={updateWordMark} highlightProfile={highlightProfile} request={lookupRequest}
    playerLayout={adapter.platform === 'youtube' ? playerLayout : undefined} transcriptOpen={transcriptOpen}
    hiddenForPractice={startupError || Boolean(listening.cue) || Boolean(phraseRequest)} onCaptionVisibility={setCaptionRendered}
    getVideo={() => adapter.getVideoElement()}
    primary={primary}
    secondary={secondary}
    prefs={prefs}
    platform={adapter.platform}
    currentTime={() => controller.currentTime()}
    neighbors={cue => controller.neighbors(cue)}
  />
  {listening.cue && <CueListeningPanel state={listening}
    onStart={() => controller.listening.start()} onStop={closePractice}
    onClose={closePractice} onConfigure={(repeats, pause) => controller.listening.configure(repeats, pause)}
    onToggleReveal={() => controller.listening.toggleReveal()} />}
  {phraseRequest && <PhrasePicker
    key={`${phraseRequest.context.url}:${phraseRequest.context.timestamp}:${phraseRequest.context.savedAt}:${phraseRequest.initialSelection?.startToken ?? 'manual'}:${phraseRequest.initialSelection?.endToken ?? 'manual'}`}
    context={phraseRequest.context}
    initialSelection={phraseRequest.initialSelection}
    onClose={() => setPhraseRequest(null)}
  />}
  </>;
}
