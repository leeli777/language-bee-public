import { expect, it } from 'vitest';
import { assertMessageAllowed } from '../src/background/message-policy';
const id = 'a'.repeat(32), extension = { id, url: `chrome-extension://${id}/src/vocabulary/index.html` }, content = { id, url: 'https://www.youtube.com/watch?v=A' };
it('restricts content-page capabilities and bounds runtime payloads before persistence or network work', () => {
  for (const message of [{type:'IMPORT_VOCABULARY',payload:{json:'[]'}},{type:'DELETE_VOCABULARY',payload:{key:'x'}},{type:'SET_PREFERENCES',payload:{onlineDictionaryEnabled:true}},{type:'GRADE_REVIEW',payload:{key:'x',grade:'easy'}}]) {
    expect(() => assertMessageAllowed(message, content, id)).toThrow();
  }
  expect(() => assertMessageAllowed({type:'SET_PREFERENCES',payload:{showPhraseMarks:true}},content,id)).not.toThrow();
  for (const message of [{type:'LOOKUP_WORD',payload:{word:'x'.repeat(201),includeChinese:false}},{type:'TRANSLATE_TEXT',payload:{text:'hi',from:[],to:'zh'}},{type:'UNKNOWN'}]) {
    expect(() => assertMessageAllowed(message, extension, id)).toThrow('INVALID');
  }
  expect(() => assertMessageAllowed({type:'GET_PREFERENCES'}, {id,url:'https://evil.example'}, id)).toThrow();
  expect(() => assertMessageAllowed({type:'GET_PREFERENCES'}, {...extension,id:'wrong'}, id)).toThrow();
  expect(() => assertMessageAllowed({type:'GET_PREFERENCES'}, {id,url:'https://www.youtube.com/'}, id)).not.toThrow();
});
it('requires captured source context to match the sending video', () => {
  const context = { sourceText:'Hello',platform:'youtube',url:'https://www.youtube.com/watch?v=B',timestamp:1,savedAt:1,videoTitle:'Fixture' };
  expect(() => assertMessageAllowed({type:'SAVE_SENTENCE',payload:{context}},content,id)).toThrow('INVALID');
  expect(() => assertMessageAllowed({type:'SAVE_SENTENCE',payload:{context:{...context,url:content.url}}},content,id)).not.toThrow();
});

it('uses the current top-frame tab URL after SPA navigation, rather than the document creation URL', () => {
  const sender = { ...content, frameId: 0, tab: { url: 'https://www.youtube.com/watch?v=B' } };
  const context = { sourceText:'Hello', platform:'youtube', url:sender.tab.url, timestamp:1, savedAt:1, videoTitle:'Fixture' };
  expect(() => assertMessageAllowed({type:'SAVE_SENTENCE',payload:{context}},sender,id)).not.toThrow();
  expect(() => assertMessageAllowed({type:'SAVE_SENTENCE',payload:{context:{...context,url:content.url}}},sender,id)).toThrow('INVALID');
});

it('allows lookup after same-origin top-frame browse-to-watch navigation', () => {
  const lookup = {type:'LOOKUP_WORD',payload:{word:'seeing',includeChinese:false}};
  for (const [start, watch] of [['https://www.netflix.com/browse','https://www.netflix.com/watch/123'], ['https://www.youtube.com/','https://www.youtube.com/watch?v=A']]) {
    const sender = {id,url:start,frameId:0,tab:{url:watch}};
    expect(() => assertMessageAllowed(lookup,sender,id)).not.toThrow();
    expect(() => assertMessageAllowed(lookup,{...sender,url:watch,tab:{url:start}},id)).toThrow('MESSAGE_NOT_ALLOWED');
    expect(() => assertMessageAllowed(lookup,{...sender,frameId:1},id)).toThrow('MESSAGE_NOT_ALLOWED');
    expect(() => assertMessageAllowed(lookup,{...sender,url:'https://evil.example/'},id)).toThrow('MESSAGE_NOT_ALLOWED');
    expect(() => assertMessageAllowed({...lookup,type:'DELETE_VOCABULARY',payload:{key:'seeing'}},sender,id)).toThrow('MESSAGE_NOT_ALLOWED');
  }
});

it.each(['hk', 'tw', 'jp', 'pt-br'])('allows Netflix watch capabilities under the %s locale', locale => {
  const sender = { id, url: `https://www.netflix.com/${locale}/watch/123` };
  expect(() => assertMessageAllowed({ type: 'OPEN_LOCAL_SPEECH' }, sender, id)).not.toThrow();
  expect(() => assertMessageAllowed({ type: 'CLEAR_LOCAL_SPEECH' }, sender, id)).toThrow();
});
