// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { StudyEditor } from '../src/vocabulary/StudyEditor';
import { sendMessage } from '../src/shared/messages';
import { gradeVocabulary, importVocabulary, listVocabulary, updateVocabulary } from '../src/storage/vocabulary-db';
import type { VocabularyEntry } from '../src/shared/types';
import fixtures from './browser/fixtures.json';
vi.mock('../src/shared/messages',()=>({sendMessage:vi.fn()}));
let root:Root, host:HTMLDivElement, item:VocabularyEntry;
const saved=vi.fn(),cancel=vi.fn();
beforeEach(async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const db=await openDB('language-bee',1);await db.clear('vocabulary');db.close();
 await importVocabulary(JSON.stringify(fixtures)); await gradeVocabulary('learning','good');
 item=(await listVocabulary()).find(item=>item.key==='learning')!;
 vi.mocked(sendMessage).mockImplementation(async message=>message.type==='UPDATE_VOCABULARY'?{entry:await updateVocabulary(message.payload)}:{});
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
 await act(async()=>root.render(<StudyEditor item={item} onSaved={saved} onCancel={cancel}/>));
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.clearAllMocks();vi.unstubAllGlobals();});
const click=async(text:string)=>act(async()=>{[...host.querySelectorAll('button')].find(node=>node.textContent===text)!.click();});
const change=async(index:number,text:string)=>act(async()=>Simulate.change(host.querySelectorAll('textarea')[index],{target:{value:text}} as never));
const save=async()=>{
 await act(async()=>Simulate.submit(host.querySelector('form')!));
 await vi.waitFor(async()=>{
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
  expect(host.querySelector('button.primary')?.textContent).toBe('保存内容');
 });
};
it('closes a clean draft immediately, but protects modified content until explicit discard',async()=>{
 await click('取消'); expect(cancel).toHaveBeenCalledOnce();cancel.mockClear();
 await change(0,'Unsaved meaning');await click('关闭');
 expect(cancel).not.toHaveBeenCalled();expect(host.textContent).toContain('尚未保存');
 await click('继续编辑');expect(host.querySelector('textarea')?.value).toBe('Unsaved meaning');
 const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);expect(event.defaultPrevented).toBe(true);
 await act(async()=>{host.querySelector('dialog')!.dispatchEvent(new Event('cancel',{cancelable:true}));});
 expect(cancel).not.toHaveBeenCalled();await click('放弃修改');expect(cancel).toHaveBeenCalledOnce();
 expect(sendMessage).not.toHaveBeenCalled();
});
it('saves only changed fields and retains review, examples, source and concurrent context changes',async()=>{
 await updateVocabulary({key:item.key,preferredContext:0});
 const before=(await listVocabulary()).find(entry=>entry.key===item.key)!;
 await change(2,'New notes'); await save();
 expect(sendMessage).toHaveBeenCalledWith({type:'UPDATE_VOCABULARY',payload:{key:item.key,notes:'New notes'}});
 const after=(await listVocabulary()).find(entry=>entry.key===item.key)!;
 expect(after).toMatchObject({review:before.review,examples:before.examples,definitionSource:before.definitionSource,preferredContext:0,notes:'New notes'});
 expect(saved).toHaveBeenCalledOnce();
});
it('retains inputs after a failed or missing-item save and supports retry',async()=>{
 await change(0,'Updated definition');vi.mocked(sendMessage).mockRejectedValueOnce(Error('Synthetic save failure'));
 await save();expect(saved).not.toHaveBeenCalled();expect(host.textContent).toContain('Synthetic save failure');expect(host.querySelector('textarea')?.value).toBe('Updated definition');
 vi.mocked(sendMessage).mockResolvedValueOnce({entry:null});await save();expect(saved).not.toHaveBeenCalled();expect(host.textContent).toContain('词条已不可用');
 await save();expect(saved).toHaveBeenCalledOnce();expect((await listVocabulary()).find(entry=>entry.key===item.key)?.definitions).toEqual(['Updated definition']);
});
