import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { lookupLocalWord } from '../src/dictionary/local-wordnet';
afterEach(()=>vi.unstubAllGlobals());
it('reads real packaged phrase definitions, inflections and separately attributed examples',async()=>{
 vi.stubGlobal('chrome',{runtime:{getURL:(path:string)=>path}});
 vi.stubGlobal('fetch',vi.fn(async(path:string)=>({ok:true,json:async()=>JSON.parse(readFileSync('public/'+path,'utf8'))})));
 const exact = await lookupLocalWord('make sense');
 expect(exact?.definitions[0]).toContain('reasonable');
 expect(exact?.examples?.length).toBeGreaterThan(0);
 expect(exact?.exampleSource).toContain('Language Bee');
 expect((await lookupLocalWord('made sense'))?.definitions).toEqual(exact?.definitions);
 expect((await lookupLocalWord('figured out'))?.definitions.length).toBeGreaterThan(0);
 const gaveUp = await lookupLocalWord('gave up');
 expect(gaveUp?.definitions[0]).toBe('to stop trying to do something');
 expect(gaveUp?.definitionSource).toContain('Language Bee');
 expect((await lookupLocalWord('foreign'))?.examples?.[0]).toContain('foreign languages.');
});
