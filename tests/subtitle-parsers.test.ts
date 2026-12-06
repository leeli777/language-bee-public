import { beforeAll, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { parseTTML, parseTimedText, parseJSON3, parseVTT } from '../src/content/subtitle-parsers';
beforeAll(() => vi.stubGlobal('DOMParser', DOMParser));
const fixture=(name:string)=>readFileSync(`tests/fixtures/subtitles/${name}`,'utf8');
it('parses TTML ticks, nested line breaks and entities, skipping invalid times',()=>{
 expect(parseTTML(fixture('netflix.ttml'))).toEqual([
  {id:'netflix-0',startTime:1,endTime:3,text:'Hello world\nagain & again'},
  {id:'netflix-1',startTime:4.5,endTime:6,text:'Second line'}
 ]);
});
it('honors declared TTML tick rate and duration',()=>{
 expect(parseTTML('<tt xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate="1000"><body><p begin="1000t" dur="500t">Hi</p></body></tt>')[0]).toMatchObject({startTime:1,endTime:1.5});
});
it('parses YouTube timedtext without invalid timings',()=>{
 expect(parseTimedText(fixture('youtube.xml'))).toEqual([{id:'cue-0',startTime:1.5,endTime:3.75,text:'Hello & welcome'},{id:'cue-1',startTime:4,endTime:5,text:'Next line'}]);
});
it('joins JSON3 segments and skips empty or invalid events',()=>{
 expect(parseJSON3(JSON.parse(fixture('youtube.json')))).toEqual([{id:'cue-0',startTime:1,endTime:3,text:'Hello there'}]);
 expect(parseJSON3({events:'bad'})).toEqual([]);
});
it('handles VTT settings, CRLF, markup and malformed timing',()=>{
 expect(parseVTT('WEBVTT\r\n\r\n1\r\n00:01.000 --> 00:03.500 align:start\r\n<i>Hello</i>\r\nworld\r\n\r\ninvalid --> 00:05.000\r\nbad')).toEqual([{id:'cue-0',startTime:1,endTime:3.5,text:'Hello\nworld'}]);
});
it('preserves TTML region/style positions even when paragraphs serialize bottom first',()=>{
 const source='<tt xmlns:tts="http://www.w3.org/ns/ttml#styling"><head><styling><style xml:id="topStyle" tts:origin="35% 77%"/></styling><layout><region xml:id="bottom" tts:origin="20% 84%"/><region xml:id="top" style="topStyle"/></layout></head><body><p begin="1s" end="3s" region="bottom">the second line</p><div region="top"><p begin="1s" end="3s">This is</p></div></body></tt>';
 expect(parseTTML(source).map(c=>c.layout)).toEqual([{x:20,y:84,unit:'%'},{x:35,y:77,unit:'%'}]);
});
it('preserves VTT line settings for overlapping Netflix captions',()=>{
 expect(parseVTT('WEBVTT\n\n00:01.000 --> 00:03.000 line:80% position:20%\nBottom\n\n00:01.000 --> 00:03.000 line:70% position:35%\nTop').map(c=>c.layout)).toEqual([{x:20,y:80,unit:'%'},{x:35,y:70,unit:'%'}]);
});
