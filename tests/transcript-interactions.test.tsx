// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { emptyVocabularyProfile, VOCABULARY_PROFILE_KEY, type VocabularyProfile } from '../src/vocabulary/assessment';
import type { VocabularyMarks } from '../src/content/overlay/vocabularyHighlight';
import { useVocabularyProfile } from '../src/content/overlay/useVocabularyProfile';
import { TranscriptPanel } from '../src/content/overlay/TranscriptPanel';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
import { SpeakButton } from '../src/shared/ui/SpeakButton';
import { sendMessage } from '../src/shared/messages';
vi.mock('../src/shared/messages', () => ({ sendMessage: vi.fn() }));
vi.mock('../src/content/overlay/usePhraseSuggestions', () => ({ usePhraseSuggestions: () => ({ 'We figure out the problem.': [{ phrase:'figure out', canonical:'figure out', startToken:1,endToken:2 }] }) }));
let root: Root; let host: HTMLDivElement;
const speak = vi.fn(); const disconnect = vi.fn(); const speechListener = vi.fn(); const lookup = vi.fn(); const seek = vi.fn();
const controller = { transcript: () => [{id:'one',text:'We figure out the problem.',startTime:1,endTime:4}], currentTime:()=>2, onTimeUpdate:()=>()=>{}, neighbors:()=>({}), practiceUnavailable:()=>null, transcriptComplete:()=>true, seek };
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('chrome',{ runtime:{ id: 'bee-fixture',getURL:(path:string)=>path,connect:()=>({postMessage:speak,disconnect,onMessage:{addListener:speechListener},onDisconnect:{addListener:vi.fn()}})},storage:{local:{get:async()=>({language_bee_transcript_hint_seen:true}),set:async()=>{}},onChanged:{addListener:vi.fn(),removeListener:vi.fn()}}});
  vi.mocked(sendMessage).mockImplementation(async message => message.type === 'GET_VOCABULARY_MARKS' ? {marks:[]} : message.type === 'OPEN_LOCAL_SPEECH' ? {voice:'af_heart'} : {saved:true,key:'fixture'});
  host = document.createElement('div'); document.body.append(host); root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.clearAllMocks();vi.unstubAllGlobals();});
async function click(element:Element, right=false) { await act(async()=> { element.dispatchEvent(new MouseEvent(right?'contextmenu':'click',{bubbles:true,cancelable:true,button:right?2:0})); }); }
it('word lookup and marks do not seek; only the row blank/time seeks',async()=>{
 await act(async()=>root.render(<TranscriptPanel controller={controller as never} prefs={DEFAULT_PREFERENCES} platform="netflix" onSelectPhrase={()=>{}} onLookup={lookup}/>));
 await click(host.querySelector('.lb-transcript-toggle')!);
 expect(host.textContent).toContain('整集字幕');
 expect(host.textContent).not.toContain('重听这句');
 expect(host.textContent).not.toContain('收藏短语');
 const word = [...host.querySelectorAll('.lb-word')].find(node=>node.textContent==='figure')!;
 await click(word);
 expect(lookup).toHaveBeenCalledWith(expect.objectContaining({text:'figure',kind:'word',context:expect.objectContaining({sourceText:'We figure out the problem.'})}));
 expect(seek).not.toHaveBeenCalled(); expect(speak).not.toHaveBeenCalled();
 await click(word,true);
 expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({type:'TOGGLE_VOCABULARY'}));
 expect(seek).not.toHaveBeenCalled();
 await click(host.querySelector('.lb-phrase-mark')!);
 expect(lookup).toHaveBeenLastCalledWith(expect.objectContaining({kind:'phrase',text:'figure out'}));
 await click(host.querySelector('.lb-transcript-row')!,true);
 expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({type:'TOGGLE_ITEM',payload:expect.objectContaining({kind:'sentence'})}));
 expect(seek).not.toHaveBeenCalled();
 await click(host.querySelector('time')!);
 expect(seek).toHaveBeenCalledTimes(1); expect(seek).toHaveBeenCalledWith(1);
});
it('opens the local voice only on click and reports inference failures', async () => {
 await act(async () => root.render(<SpeakButton text="make sense" enabled />));
 expect(speak).not.toHaveBeenCalled();
 await click(host.querySelector('button')!);
 expect(speak).toHaveBeenCalledExactlyOnceWith({text:'make sense',voice:'af_heart'});
 expect(sendMessage).toHaveBeenCalledWith({ type: 'OPEN_LOCAL_SPEECH' });
 expect(host.querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
 await click(host.querySelector('button')!);
 expect(disconnect).toHaveBeenCalledOnce();
 expect(host.querySelector('button')?.getAttribute('aria-pressed')).toBe('false');
 await click(host.querySelector('button')!);
 await act(async () => speechListener.mock.lastCall![0]({type:'error'}));
 expect(host.querySelector('[role="status"]')?.textContent).toContain('英语语音播放失败');
});
it('shows a save failure instead of silently changing saved color',async()=>{
 await act(async()=>root.render(<TranscriptPanel controller={controller as never} prefs={DEFAULT_PREFERENCES} platform="netflix" onSelectPhrase={()=>{}} onLookup={lookup}/>));
 await click(host.querySelector('.lb-transcript-toggle')!);
 vi.mocked(sendMessage).mockRejectedValueOnce(new Error('Storage unavailable'));
 await click(host.querySelector('.lb-transcript-row')!,true);
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('Storage unavailable');
 expect(host.querySelector('.lb-sentence-saved')).toBeNull();
});
it('pauses follow for search and manual scrolling; explicitly resuming clears search', async () => {
 const cues = Array.from({length:170}, (_, i) => ({ id:String(i), text:`Example subtitle ${i}`, startTime:i * 3, endTime:i * 3 + 2 }));
 await act(async()=>root.render(<TranscriptPanel controller={{...controller,transcript:()=>cues} as never} prefs={DEFAULT_PREFERENCES} platform="youtube" onSelectPhrase={()=>{}} onLookup={lookup}/>));
 await click(host.querySelector('.lb-transcript-toggle')!);
 const follow=host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
 const input=host.querySelector<HTMLInputElement>('input:not([type=checkbox])')!;
 await act(async()=>{
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Example');
   input.dispatchEvent(new Event('input',{bubbles:true}));
 });
 expect(follow.checked).toBe(false); expect(host.textContent).toContain('搜索中，跟随已暂停');
 await click(follow);
 expect(input.value).toBe(''); expect(follow.checked).toBe(true);
 expect(host.querySelectorAll('.lb-transcript-row')).toHaveLength(170);
 expect(host.querySelector('nav')).toBeNull();
 await act(async()=>{host.querySelector('.lb-transcript-list')!.dispatchEvent(new Event('scroll',{bubbles:true}));});
 expect(follow.checked).toBe(true);
 await act(async()=>{host.querySelector('.lb-transcript-list')!.dispatchEvent(new WheelEvent('wheel',{bubbles:true}));});
 expect(follow.checked).toBe(false);
 await click(follow);
 await act(async()=>{host.querySelector('.lb-transcript-list')!.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true}));});
 expect(follow.checked).toBe(false);
});
it('explains how to enable YouTube captions without claiming an undetected failure; help can reopen', async () => {
 await act(async()=>root.render(<TranscriptPanel controller={{...controller,transcript:()=>[],transcriptEmptyReason:()=> 'waiting'} as never} prefs={DEFAULT_PREFERENCES} platform="youtube" onSelectPhrase={()=>{}} onLookup={lookup}/>));
 await click(host.querySelector('.lb-transcript-toggle')!);
 expect(host.textContent).toContain('CC（字幕）'); expect(host.textContent).toContain('设置 ⚙ → 字幕');
 expect(host.textContent).not.toContain('加载失败');
 await click(host.querySelector('[aria-label="逐字稿帮助"]')!);
 expect(host.querySelector('.lb-transcript-help')?.textContent).toContain('点单词查词');
 await click(host.querySelector('[aria-label="知道了"]')!);
 expect(host.querySelector('.lb-transcript-help')).toBeNull();
 await click(host.querySelector('[aria-label="逐字稿帮助"]')!);
 expect(host.querySelector('.lb-transcript-help')).not.toBeNull();
});
it('follows the latest started cue across overlaps and gaps, including on open and re-enable', async () => {
 const cues = Array.from({ length: 165 }, (_, index) => ({
   id: String(index), text: `Cue ${index}`, startTime: index * 3, endTime: index * 3 + (index === 79 ? 5 : 1)
 }));
 let time = 240;
 const fixture = { ...controller, transcript: () => cues, currentTime: () => time };
 await act(async () => root.render(<TranscriptPanel controller={fixture as never} prefs={DEFAULT_PREFERENCES} platform="netflix" onSelectPhrase={()=>{}} onLookup={lookup} />));
 const toggle = host.querySelector('.lb-transcript-toggle')!;
 const current = () => host.querySelector('[aria-current="true"]')?.textContent;
 await click(toggle);
 expect(current()).toContain('Cue 80');
 expect(host.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
 await click(toggle);
 time = 488;
 await click(toggle);
 expect(current()).toContain('Cue 162');
 expect(host.querySelectorAll('.lb-transcript-row')).toHaveLength(165);
 const follow = host.querySelector('input[type="checkbox"]')!;
 await click(follow);
 time = 251;
 await click(follow);
 expect(current()).toContain('Cue 83');
 expect(host.querySelector('nav')).toBeNull();
});


it('uses the same assessment threshold and manual word status as captions', async () => {
 const text = 'Ephemeral, and accurate fragile subtle Vivid zzzzfiction';
 const fixture = { ...controller, transcript: () => [{ id: 'words', text, secondaryText: '中文字幕', startTime: 1, endTime: 4 }] };
 const complete: VocabularyProfile = { ...emptyVocabularyProfile(), status: 'complete', highlightBand: 4 };
 const options = { controller: fixture as never, platform: 'netflix' as const, onSelectPhrase: vi.fn(), onLookup: lookup };
 const updateWordMark = vi.fn();
 const render = (highlightProfile?: VocabularyProfile, vocabulary?: VocabularyMarks, displayMode = DEFAULT_PREFERENCES.displayMode) =>
   act(async () => root.render(<TranscriptPanel {...options} prefs={{ ...DEFAULT_PREFERENCES, displayMode }}
     highlightProfile={highlightProfile} vocabulary={vocabulary} updateWordMark={updateWordMark} />));
 const words = (className: string) => [...host.querySelectorAll(className)].map(node => node.textContent);
 await render();
 await click(host.querySelector('.lb-transcript-toggle')!);
 expect(words('.lb-word-likely')).toEqual([]);
 await render(emptyVocabularyProfile());
 expect(words('.lb-word-likely')).toEqual([]);
 await render(complete);
 expect(words('.lb-word-likely')).toEqual(['Ephemeral,', 'fragile', 'subtle']);
 await render({ ...complete, highlightBand: 5 });
 expect(words('.lb-word-likely')).toEqual(['Ephemeral,', 'subtle']);
 await render(complete, {
   ephemeral: { key: 'ephemeral', status: 'learning', marked: false },
   fragile: { key: 'fragile', status: 'learning', marked: true },
   subtle: { key: 'subtle', status: 'mastered', marked: false },
 });
 expect(words('.lb-word-likely')).toEqual(['Ephemeral,']);
 expect(words('.lb-word-marked')).toEqual(['fragile']);
 const highlighted = host.querySelector('.lb-word-likely')!;
 await click(highlighted);
 expect(lookup).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Ephemeral,', anchor: highlighted }));
 vi.mocked(sendMessage).mockResolvedValueOnce({ key: 'ephemeral', saved: true });
 await click(highlighted, true);
 expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'TOGGLE_VOCABULARY', payload: expect.objectContaining({ word: 'ephemeral' }) }));
 expect(updateWordMark).toHaveBeenCalledWith('ephemeral', true);
 expect(seek).not.toHaveBeenCalled();
 await render(complete, undefined, 'chinese');
 expect(words('.lb-word')).toEqual([]);
 expect(host.querySelector('.lb-transcript-translation')?.textContent).toBe('中文字幕');
});


it('keeps a newer assessment when the initial profile read resolves late', async () => {
 const complete: VocabularyProfile = { ...emptyVocabularyProfile(), status: 'complete', highlightBand: 4 };
 let respond!: (value: { profile: VocabularyProfile }) => void;
 vi.mocked(sendMessage).mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
 function Profile() {
   return <output>{useVocabularyProfile().highlightBand ?? 'pending'}</output>;
 }
 await act(async () => root.render(<Profile />));
 const [listener] = vi.mocked(chrome.storage.onChanged.addListener).mock.calls[0];
 await act(async () => listener({ [VOCABULARY_PROFILE_KEY]: { newValue: complete } }, 'local'));
 await act(async () => respond({ profile: { ...complete, highlightBand: 7 } }));
 expect(host.textContent).toBe('4');
 await act(async () => listener({ [VOCABULARY_PROFILE_KEY]: { oldValue: complete } }, 'local'));
 expect(host.textContent).toBe('pending');
});
