import { describe, expect, it, vi } from 'vitest';
import { SubtitleController } from '../src/content/subtitle-controller';
import { DEFAULT_PREFERENCES, type Language, type Platform, type SubtitleAdapter, type SubtitleCue } from '../src/shared/types';

function fakeAdapter() {
  const video = Object.assign(new EventTarget(), { playbackRate: 1.75, paused: true, play: vi.fn(), pause: vi.fn() }) as unknown as HTMLVideoElement;
  let resets = 0;
  let languages: Language[] = [
    { code: 'en', name: 'English', nativeName: 'English' },
    { code: 'zh-Hans', name: 'Chinese', nativeName: '简体中文' }
  ];
  const subscribers = new Map<string, (cue: SubtitleCue | null) => void>();
  const adapter: SubtitleAdapter = {
    platform: 'youtube' as Platform,
    isActive: () => true,
    getCues: () => [],
    getAvailableLanguages: async (): Promise<Language[]> => languages,
    fetchSubtitles: async (lang: string) => lang === 'zh-Hans'
      ? [{ id: 'secondary', startTime: 0, endTime: 1, text: '中文字幕' }]
      : [],
    subscribeToSubtitles: (lang: string, callback: (cue: SubtitleCue | null) => void) => {
      subscribers.set(lang, callback);
      return () => subscribers.delete(lang);
    },
    getCurrentTime: () => 0,
    onTimeUpdate: () => () => undefined,
    getVideoElement: () => video,
    seekTo: () => undefined,
    seekToPreviousCue: () => null,
    seekToNextCue: () => null,
    repeatCurrentCue: () => null,
    setSubtitleOffset: () => undefined,
    getSubtitleOffset: () => 0,
    resetSession: () => { resets += 1; },
    destroy: () => undefined
  };
  return {
    adapter,
    video,
    resetCount: () => resets,
    setLanguages: (next: Language[]) => { languages = next; },
    emit: (lang: string, cue: SubtitleCue | null) => subscribers.get(lang)?.(cue)
  };
}

describe('SubtitleController hardening', () => {
  it('ignores initialization that completes after session reset', async () => {
    const { adapter } = fakeAdapter();
    let finish!: (value: Language[]) => void;
    const original = adapter.getAvailableLanguages;
    adapter.getAvailableLanguages = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockImplementation(original);
    const subscribe = vi.spyOn(adapter, 'subscribeToSubtitles');
    const controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);
    const oldInitialization = controller.initialize();
    await controller.resetSession();
    const calls = subscribe.mock.calls.length;
    finish([{ code: 'fr', name: 'French', nativeName: 'French' }]);
    await oldInitialization;
    expect(subscribe).toHaveBeenCalledTimes(calls);
  });

  it('seeks transcript cue times with the configured offset', () => {
    const { adapter } = fakeAdapter();
    const seek = vi.spyOn(adapter, 'seekTo');
    const controller = new SubtitleController(adapter, { ...DEFAULT_PREFERENCES, subtitleOffset: 2 });
    controller.seek(10);
    expect(seek).toHaveBeenLastCalledWith(8);
    controller.seek(1);
    expect(seek).toHaveBeenLastCalledWith(0);
  });

  it('does not overwrite native playback speed when an unrelated preference changes', async () => {
    const { adapter, video } = fakeAdapter();
    const controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);

    await controller.updatePreferences({ ...DEFAULT_PREFERENCES, fontSize: 30 });
    expect(video.playbackRate).toBe(1.75);

    await controller.updatePreferences({ ...DEFAULT_PREFERENCES, fontSize: 30, playbackSpeed: 1.5 });
    expect(video.playbackRate).toBe(1.5);
  });

  it('resets adapter session state and reinitializes subtitle bindings', async () => {
    const { adapter, resetCount } = fakeAdapter();
    const controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);
    const update = vi.fn();
    controller.setUpdateCallback(update);

    await controller.resetSession();

    expect(resetCount()).toBe(1);
    expect(update).toHaveBeenCalledWith(null, null);
  });

  it('keeps the primary subscription ready when new-session languages arrive late', async () => {
    vi.useFakeTimers();
    const { adapter, setLanguages, emit } = fakeAdapter();
    const controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);
    const update = vi.fn();
    controller.setUpdateCallback(update);

    await controller.initialize();
    setLanguages([]);

    const reset = controller.resetSession();
    await vi.runAllTimersAsync();
    await reset;

    const cue: SubtitleCue = {
      id: 'new-session-cue',
      startTime: 1,
      endTime: 2,
      text: 'New video subtitle'
    };
    emit('en', cue);

    expect(update).toHaveBeenLastCalledWith(cue, null);
    vi.useRealTimers();
  });
});

describe('SubtitleController cue practice ownership', () => {
  const cue = { id: 'practice', text: 'A cue.', startTime: 10, endTime: 12 };
  it('selects English cues and clears practice before resetting the adapter', async () => {
    const { adapter } = fakeAdapter();
    const controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);
    expect(controller.practice(cue)).toBe(true);
    expect(controller.listening.getSnapshot().cue?.id).toBe('practice');
    adapter.resetSession = () => { expect(controller.listening.getSnapshot().cue).toBe(null); };
    await controller.resetSession();
    controller.cleanup();
  });
  it('clears selection on offset/language changes but preserves unrelated preferences', async () => {
    const { adapter } = fakeAdapter();
    const controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);
    controller.practice(cue);
    await controller.updatePreferences({...DEFAULT_PREFERENCES,fontSize:30});
    expect(controller.listening.getSnapshot().cue?.id).toBe('practice');
    await controller.updatePreferences({...DEFAULT_PREFERENCES,subtitleOffset:2});
    expect(controller.listening.getSnapshot().cue).toBe(null);
    controller.practice(cue);
    await controller.updatePreferences({...DEFAULT_PREFERENCES,primaryLanguage:'fr'});
    expect(controller.listening.getSnapshot().cue).toBe(null);
    expect(controller.practice(cue)).toBe(false);
    controller.cleanup();
  });
  it.each(['seek','previous','next','repeat','togglePlay'] as const)('normal %s cancels practice selection', method => {
    const {adapter}=fakeAdapter();
    const controller=new SubtitleController(adapter,DEFAULT_PREFERENCES);
    controller.practice(cue);
    if(method==='seek') controller.seek(30); else controller[method]();
    expect(controller.listening.getSnapshot().cue).toBe(null);
    controller.cleanup();
  });
});

function localTranslationMock() {
  const send = vi.fn(() => { throw new Error('Unexpected network translation message'); });
  const translate = vi.fn(async(text:string)=>'译文 '+text);
  vi.stubGlobal('chrome',{runtime:{ id: 'bee-fixture',sendMessage:send}});
  vi.stubGlobal('Translator',{availability:async()=> 'available',create:async()=>({translate,destroy:vi.fn()})});
  return {send,translate};
}
it('prepares the whole episode beyond 500 lines, preserves it over seeks, and reuses results while the document stays open',async()=>{
  const {adapter,emit,setLanguages}=fakeAdapter();setLanguages([{code:'en',name:'English',nativeName:'English'}]);
  const cues=Array.from({length:620},(_,i)=>({id:String(i),text:`Line ${i}`,startTime:i*3,endTime:i*3+2}));adapter.getCues=()=>cues;
  const f=localTranslationMock();const controller=new SubtitleController(adapter,{...DEFAULT_PREFERENCES,localTranslationEnabled:true});
  const update=vi.fn();controller.setUpdateCallback(update);
  try {
    await controller.initialize();emit('en',cues[619]);
    await vi.waitFor(()=>expect(controller.translationStatus()).toContain('620 / 620'),{timeout:5000});
    expect(controller.transcript().every(c=>!!c.secondaryText)).toBe(true);expect(update.mock.calls.at(-1)?.[1]?.text).toBe('译文 Line 619');
    emit('en',cues[0]);expect(update.mock.calls.at(-1)?.[1]?.text).toBe('译文 Line 0');
    await controller.resetSession();await vi.waitFor(()=>expect(controller.translationStatus()).toContain('已就绪'));
    expect(f.translate).toHaveBeenCalledTimes(620);
  }finally{controller.cleanup();vi.unstubAllGlobals();}
});
it('requires opt-in, rejects partial transcripts and stops late work after revocation',async()=>{
  const {adapter,emit,setLanguages}=fakeAdapter();setLanguages([{code:'en',name:'English',nativeName:'English'}]);
  const cue={id:'a',text:'First',startTime:0,endTime:3};adapter.getCues=()=>[cue];adapter.hasCompleteTranscript=()=>false;
  const f=localTranslationMock();let finish!:(s:string)=>void;f.translate.mockImplementation(()=>new Promise(r=>finish=r));
  const controller=new SubtitleController(adapter,DEFAULT_PREFERENCES);const update=vi.fn();controller.setUpdateCallback(update);
  try {
    await controller.initialize();emit('en',cue);expect(f.send).not.toHaveBeenCalled();
    await controller.updatePreferences({...DEFAULT_PREFERENCES,localTranslationEnabled:true});expect(f.send).not.toHaveBeenCalled();expect(controller.translationStatus()).toContain('尚未取得整集');
    adapter.hasCompleteTranscript=()=>true;emit('en',cue);await vi.waitFor(()=>expect(f.translate).toHaveBeenCalledTimes(1));
    await controller.updatePreferences(DEFAULT_PREFERENCES);finish('迟到');await new Promise(r=>setTimeout(r,10));
    expect(update.mock.calls.at(-1)?.[1]).toBeNull();expect(controller.transcript()[0].secondaryText).toBeUndefined();
    expect(f.send).not.toHaveBeenCalled();
  }finally{controller.cleanup();vi.unstubAllGlobals();}
});

it('starts and publishes whole-episode translation when a pending track upgrades during a gap', async () => {
  const { adapter, setLanguages } = fakeAdapter();
  setLanguages([{ code: 'en', name: 'English', nativeName: 'English' }]);
  const cue = { id: 'future', text: 'Starts later', startTime: 30, endTime: 32 };
  adapter.getCues = () => [cue];
  let notify!: () => void;
  let complete = false;
  adapter.onSubtitleLanguagesChanged = callback => { notify = callback; return () => {}; };
  adapter.hasCompleteTranscript = () => complete;
  const { translate } = localTranslationMock();
  const controller = new SubtitleController(adapter, { ...DEFAULT_PREFERENCES, localTranslationEnabled: true });
  const update = vi.fn();
  controller.setUpdateCallback(update);
  try {
    await controller.initialize();
    expect(translate).not.toHaveBeenCalled();
    complete = true;
    notify();
    await vi.waitFor(() => expect(controller.transcript()[0]?.secondaryText).toBe('译文 Starts later'));
    expect(update).toHaveBeenCalledWith(null, null);
  } finally {
    controller.cleanup();
    vi.unstubAllGlobals();
  }
});
