import { expect, it, vi } from 'vitest';
import { EpisodeTranslationJob, type EpisodeCache } from '../src/translation/episode-job';
const cues = (length=750) => Array.from({length},(_,i)=>({id:String(i),text:`Sentence ${i}`,startTime:i*2,endTime:i*2+1}));
function fixture() {
 const data = new Map<string,Map<number,string>>();
 const cache: EpisodeCache = {read:async key=>[...(data.get(key)??[])],write:async(key,index,text)=>{if(!data.has(key))data.set(key,new Map());data.get(key)!.set(index,text);}};
 const translate=vi.fn(async (text:string)=>'中文 '+text);
 const destroy=vi.fn();
 const provider={availability:vi.fn(async()=> 'available'),create:vi.fn(async()=>({translate,destroy}))};
 return {cache,provider,translate,destroy,data};
}
it('prepares more than the former 500-cue cache, restores all without creating a translator',async()=>{
 const f=fixture(); const first=new EpisodeTranslationJob(cues(),'en','zh-CN',f.cache,()=>{},f.provider);
 await first.start(); expect(first.progress).toMatchObject({phase:'complete',completed:750,total:750});expect(f.translate).toHaveBeenCalledTimes(750);
 const next=new EpisodeTranslationJob(cues(),'en','zh-Hans',f.cache,()=>{},f.provider); await next.start();
 expect(next.results.size).toBe(750);expect(f.provider.create).toHaveBeenCalledTimes(1);
});
it('resumes missing lines after failure with a new job and no lost acknowledged lines',async()=>{
 const f=fixture();f.translate.mockImplementation(async(text)=>{if(text==='Sentence 7')throw new Error('interrupted');return '中文 '+text;});
 const first=new EpisodeTranslationJob(cues(20),'en','zh',f.cache,()=>{},f.provider);await first.start();
 expect(first.progress).toMatchObject({phase:'error',completed:7});
 f.translate.mockImplementation(async text=>'中文 '+text);f.translate.mockClear();
 const resumed=new EpisodeTranslationJob(cues(20),'en','zh',f.cache,()=>{},f.provider);await resumed.start();
 expect(resumed.progress.phase).toBe('complete');expect(f.translate).toHaveBeenCalledTimes(13);expect(f.translate.mock.calls[0][0]).toBe('Sentence 7');
});
it('never counts a translation as ready when the cache write failed; retry writes it',async()=>{
 const f=fixture();const write=vi.spyOn(f.cache,'write').mockRejectedValueOnce(new Error('write failed'));
 const job=new EpisodeTranslationJob(cues(2),'en','zh',f.cache,()=>{},f.provider);await job.start();
 expect(job.progress).toMatchObject({phase:'error',completed:0,error:'write failed'});expect(job.results.size).toBe(0);
 await job.start(true);expect(job.progress.phase).toBe('complete');expect(write).toHaveBeenCalledTimes(3);
});
it('keeps track versions and languages separate while deduplicating identical source lines',async()=>{
 const f=fixture(), source=cues(2);source[1].text=source[0].text;
 await new EpisodeTranslationJob(source,'en','zh',f.cache,()=>{},f.provider).start();expect(f.translate).toHaveBeenCalledTimes(1);
 await new EpisodeTranslationJob(source,'en','fr',f.cache,()=>{},f.provider).start();
 source[0].startTime=9; await new EpisodeTranslationJob(source,'en','zh',f.cache,()=>{},f.provider).start();expect(f.data.size).toBe(3);
});
it('requests activation before model download and invokes create synchronously on explicit activation',async()=>{
 const f=fixture();f.provider.availability.mockResolvedValue('downloadable');
 const job=new EpisodeTranslationJob(cues(1),'en','zh',f.cache,()=>{},f.provider);await job.start();
 expect(job.progress.phase).toBe('needs-activation');expect(f.provider.create).not.toHaveBeenCalled();
 const result=job.start(true);expect(f.provider.create).toHaveBeenCalledTimes(1);await result;expect(job.progress.phase).toBe('complete');
});
it('cancels stale work and neither writes nor reports a late translation',async()=>{
 const f=fixture();let finish!:(value:string)=>void;f.translate.mockImplementation(()=>new Promise(r=>{finish=r;}));
 const job=new EpisodeTranslationJob(cues(2),'en','zh',f.cache,()=>{},f.provider);const pending=job.start();
 await vi.waitFor(()=>expect(f.translate).toHaveBeenCalledTimes(1));job.stop();finish('迟到');await pending;
 expect(job.results.size).toBe(0);expect(f.data.size).toBe(0);expect(f.destroy).toHaveBeenCalled();
});
