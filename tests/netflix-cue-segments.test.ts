import { expect, it } from 'vitest';
import { netflixCueSegments } from '../src/content/netflix-cue-segments';
import { resolveCueTransition } from '../src/content/cue-transition';
it('retains both simultaneous Netflix paragraphs instead of only the last one', () => {
  const source = [{id:'a',startTime:410,endTime:413,text:"WELL, I'LL BE"},{id:'b',startTime:410,endTime:413,text:"A HOG MONKEY'S UNCLE."}];
  expect(resolveCueTransition(source,411,-1).cue?.text).toBe(source[1].text);
  const result = netflixCueSegments(source);
  expect(result).toHaveLength(1);
  expect(resolveCueTransition(result,411,-1).cue?.text).toBe(source.map(c=>c.text).join('\n'));
  expect(source).toHaveLength(2);
});
it('preserves partial overlaps, backward seeks, gaps and input order without extending expired text', () => {
  const source = [{id:'a',startTime:1,endTime:4,text:'First'},{id:'b',startTime:2,endTime:5,text:'Second'},{id:'c',startTime:7,endTime:8,text:'Last'}];
  const result = netflixCueSegments(source);
  expect(result.map(c=>[c.startTime,c.endTime,c.text])).toEqual([[1,2,'First'],[2,4,'First\nSecond'],[4,5,'Second'],[7,8,'Last']]);
  for (const [time,text] of [[4.5,'Second'],[2.5,'First\nSecond'],[1.5,'First'],[6,undefined]] as const) {
    expect(resolveCueTransition(result,time,-1).cue?.text).toBe(text);
  }
  expect(new Set(result.map(c=>c.id)).size).toBe(result.length);
  expect(netflixCueSegments(result)).toEqual(result);
  expect(resolveCueTransition(source,3,-1).cue?.text).toBe('Second'); // YouTube policy unchanged.
});

it('uses top-to-bottom reading order rather than serialized paragraph order', () => {
  const source=[{id:'bottom',text:'the second line',startTime:1,endTime:3,layout:{x:20,y:84,unit:'%'}},{id:'top',text:'This is',startTime:1,endTime:3,layout:{x:35,y:77,unit:'%'}}];
  expect(netflixCueSegments(source)[0].text).toBe('This is\nthe second line');
  expect(netflixCueSegments(netflixCueSegments(source))).toEqual(netflixCueSegments(source));
});
