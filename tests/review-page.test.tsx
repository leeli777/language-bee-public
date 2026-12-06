// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { VocabularyPage } from '../src/vocabulary/VocabularyPage';
import { DEFAULT_PREFERENCES, type VocabularyEntry } from '../src/shared/types';
import { sendMessage } from '../src/shared/messages';
vi.mock('../src/storage/vocabulary-reader',()=>({listVocabulary: async () => items}));
vi.mock('../src/shared/messages',()=>({sendMessage:vi.fn()}));
let root:Root; let host:HTMLDivElement; let items:VocabularyEntry[];
const entry=(key:string):VocabularyEntry=>({key,word:key,definitions:['Meaning of '+key],examples:['An example.'],contexts:[],status:'learning',review:{dueAt:1,repetitions:0,easeFactor:2.5,intervalDays:0},createdAt:1,updatedAt:1});
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('chrome',{storage:{onChanged:{addListener:vi.fn(),removeListener:vi.fn()}},runtime:{getManifest:()=>({version:'0.2.0'})}});
 localStorage.clear(); items=[entry('alpha'),entry('beta'),{...entry('empty'),definitions:[]}];
 vi.mocked(sendMessage).mockImplementation(async message=>{
   if(message.type==='GET_PREFERENCES')return {preferences:DEFAULT_PREFERENCES};
   if(message.type==='GRADE_REVIEW') { items=items.map(item=>item.key===message.payload.key?{...item,review:{...item.review,dueAt:Date.now()+600000}}:item); return {entry:items.find(item=>item.key===message.payload.key)}; }
   return {entry:null};
 });
 host=document.createElement('div'); document.body.append(host); root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.clearAllMocks();vi.unstubAllGlobals();});
const button=(text:string)=>[...host.querySelectorAll('button')].find(node=>node.textContent===text)!;
const click=async(node:Element)=>act(async()=>{node.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
it('search does not narrow review, uses two grades, and does not quiz missing answers',async()=>{
 await act(async()=>root.render(<VocabularyPage/>));
 await act(async()=>Simulate.change(host.querySelector('.toolbar input')!,{target:{value:'beta'}} as never));
 expect(host.querySelectorAll('.entry')).toHaveLength(1);
 await click(button('开始复习（2）'));
 expect(host.querySelector('.reviewCard h2')?.textContent).toContain('alpha');
 await click(button('显示答案'));
 expect([...host.querySelectorAll('.grades button')].map(node=>node.textContent)).toEqual(['还不熟，再复习','记住了，下一条']);
 await click(button('记住了，下一条'));
 expect(sendMessage).toHaveBeenCalledWith({type:'GRADE_REVIEW',payload:{key:'alpha',grade:'good'}});
 expect(host.querySelector('.reviewCard h2')?.textContent).toContain('beta');
 await click(button('显示答案')); await click(button('还不熟，再复习'));
 expect(host.querySelector('.grades')).toBeNull();
 expect(host.textContent).toContain('当前没有到期内容');
 expect([...host.querySelectorAll('button')].some(node=>node.textContent?.includes('开始下一轮'))).toBe(false);
 expect(host.textContent).toContain('留待下轮 1 条');
 expect(host.textContent).toContain('1 条缺少释义');
});
it('resumes an unfinished queue after reload without exposing the answer',async()=>{
 localStorage.setItem('language_bee_review_session',JSON.stringify({queue:['beta','alpha'],passed:3,deferred:[]}));
 await act(async()=>root.render(<VocabularyPage/>)); await click(button('继续复习（2）'));
 expect(host.querySelector('.reviewCard h2')?.textContent).toContain('beta');
 expect(host.querySelector('.grades')).toBeNull();
 expect(host.textContent).toContain('已记住 3');
});
it('serializes double clicks on a grade',async()=>{
 await act(async()=>root.render(<VocabularyPage/>)); await click(button('开始复习（2）')); await click(button('显示答案'));
 const next=button('记住了，下一条'); await act(async()=>{next.click();next.click();});
 expect(vi.mocked(sendMessage).mock.calls.filter(([message])=>message.type==='GRADE_REVIEW')).toHaveLength(1);
});

it('explains zero due with an active round after Again then Good, and defers the final Again',async()=>{
 await act(async()=>root.render(<VocabularyPage/>)); await click(button('开始复习（2）'));
 await click(button('显示答案')); await click(button('还不熟，再复习'));
 expect(host.querySelector('.reviewCard h2')?.textContent).toBe('beta');
 await click(button('显示答案')); await click(button('记住了，下一条'));
 expect(host.querySelector('.reviewCard h2')?.textContent).toBe('alpha');
 expect(host.querySelector('.page-header p')?.textContent).toContain('本轮剩余 1 条');
 expect(host.querySelector('.review-count-help')?.textContent).toContain('当前到期 0 条');
 await click(button('显示答案')); await click(button('还不熟，再复习'));
 expect(host.textContent).toContain('记住了 1 条 · 留待下轮 1 条');
 expect(host.textContent).toContain('最早到期');
 expect(host.textContent).toContain('下次到期');
 expect(button('返回词库').className).toBe('primary');
});
it('persists an interrupted single-card round with its answer hidden on return',async()=>{
 items=[entry('alpha')];
 await act(async()=>root.render(<VocabularyPage/>)); await click(button('开始复习（1）')); await click(button('显示答案'));
 await click(button('稍后继续')); await click(button('继续复习（1）'));
 expect(host.querySelector('.grades')).toBeNull();
 await act(async()=>root.unmount()); root=createRoot(host);
 await act(async()=>root.render(<VocabularyPage/>)); await click(button('继续复习（1）'));
 expect(host.querySelector('.reviewCard h2')?.textContent).toBe('alpha');
 expect(host.querySelector('.grades')).toBeNull();
 await click(button('显示答案')); await click(button('还不熟，再复习'));
 expect(host.textContent).toContain('留待下轮 1 条');
 expect(host.textContent).toContain('当前没有到期内容');
});
it('distinguishes empty library from no matching results and clearing preserves entries',async()=>{
 await act(async()=>root.render(<VocabularyPage/>));
 const search=host.querySelector('input[type=search]')!;
 expect(search.closest('label')?.textContent).toContain('搜索词库');
 await act(async()=>Simulate.change(search,{target:{value:'no such word'}} as never));
 expect(host.textContent).toContain('没有匹配结果'); expect(host.textContent).not.toContain('还没有收藏词条');
 await click(button('清除搜索')); expect(host.querySelectorAll('.entry')).toHaveLength(3);
 await act(async()=>root.unmount()); root=createRoot(host); items=[];
 await act(async()=>root.render(<VocabularyPage/>));
 expect(host.textContent).toContain('还没有收藏词条'); expect(host.textContent).not.toContain('没有匹配结果');
});
it('paginates large libraries and never automatically fills material on either mount', async () => {
 items=Array.from({length:300},(_,i)=>({...entry('word'+i),definitions:[],examples:[]}));
 await act(async()=>root.render(<VocabularyPage/>));
 expect(host.querySelectorAll('.entry')).toHaveLength(60);
 expect(host.querySelector('nav[aria-label="词库分页"]')?.textContent).toContain('第 1/5 页');
 await click(button('下一页')); expect(host.querySelector('.entry h2')?.textContent).toContain('word60');
 await act(async()=>root.unmount()); root=createRoot(host); await act(async()=>root.render(<VocabularyPage/>));
 expect(vi.mocked(sendMessage).mock.calls.filter(([message])=>message.type==='FILL_STUDY_MATERIAL')).toHaveLength(0);
});
