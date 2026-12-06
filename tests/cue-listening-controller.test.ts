import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CueListeningController } from '../src/content/cue-listening-controller';

class Media extends EventTarget {
  currentTime = 0;
  paused = true;
  seeking = false;
  playbackRate = 1;
  duration = 100;
  seekable = { length: 1, start: () => 0, end: () => 100 };
  plays = 0;
  pauses = 0;
  playResult: () => Promise<void> = () => Promise.resolve();
  play() { this.plays++; this.paused = false; this.dispatchEvent(new Event('play')); return this.playResult(); }
  pause() { if (this.paused) return; this.pauses++; this.paused = true; queueMicrotask(() => this.dispatchEvent(new Event('pause'))); }
  at(time: number) { this.currentTime = time; this.dispatchEvent(new Event('timeupdate')); }
  seekDone(time = this.currentTime) { this.currentTime = time; this.seeking = false; this.dispatchEvent(new Event('seeked')); }
  userSeek(time: number) { this.currentTime = time; this.dispatchEvent(new Event('seeking')); }
}
const cue = { id: 'a', text: 'One cue.', startTime: 10, endTime: 12 };
let media: Media;
let current: Media | null;
let controller: CueListeningController;
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
async function start(repetitions = 1, pause = 0, offset = 0) {
  controller.select(cue, offset);
  controller.configure(repetitions, pause);
  controller.start();
  media.seekDone();
  await flush();
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => fn(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  media = new Media(); current = media;
  controller = new CueListeningController(() => current as unknown as HTMLVideoElement | null);
});
afterEach(() => { controller.dispose(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('cue listening', () => {
  it('gives native play ownership in the ready and finished states; closing never re-pauses it', async () => {
    controller.select(cue, 0); media.play(); controller.close();
    expect(media.paused).toBe(false);
    expect(controller.getSnapshot().cue).toBeNull();
    media.pause(); await start(); media.at(12); expect(controller.getSnapshot().phase).toBe('finished');
    media.play(); controller.close(); expect(media.paused).toBe(false);
  });
  it('uses the platform seek operation without writing media time itself', async () => {
    const seek = vi.fn();
    controller = new CueListeningController(() => media as unknown as HTMLVideoElement, seek);
    controller.select(cue, 2);
    controller.start();
    expect(seek).toHaveBeenCalledWith(8);
    expect(media.currentTime).toBe(0);
    media.seekDone(8); await flush();
    expect(controller.getSnapshot().phase).toBe('playing');
  });

  it.each([1, 3])('plays %i complete repetitions and finishes paused', async repetitions => {
    await start(repetitions, 1);
    for (let i = 1; i <= repetitions; i++) {
      expect(controller.getSnapshot().phase).toBe('playing');
      media.at(12);
      expect(controller.getSnapshot().completed).toBe(i);
      expect(media.paused).toBe(true);
      if (i < repetitions) {
        expect(controller.getSnapshot().phase).toBe('waiting');
        await vi.advanceTimersByTimeAsync(1000);
        media.seekDone(); await flush();
      }
    }
    expect(media.plays).toBe(repetitions);
    expect(controller.getSnapshot().phase).toBe('finished');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('lets a native seek win even before the queued seeking event arrives', async () => {
    await start(1,0);
    media.currentTime=50; media.seeking=true;
    await vi.advanceTimersByTimeAsync(16);
    expect(controller.getSnapshot().completed).toBe(0);
    expect(controller.getSnapshot().cue).toBe(null);
    expect(media.paused).toBe(false);
  });
  it('supports zero pause and media speed without changing cue boundaries', async () => {
    media.playbackRate = 1.5;
    await start(2, 0);
    media.at(12); await vi.advanceTimersByTimeAsync(0); media.seekDone(); await flush();
    expect(media.currentTime).toBe(10);
    expect(media.playbackRate).toBe(1.5);
    media.at(12);
    expect(controller.getSnapshot()).toMatchObject({phase:'finished', completed:2});
  });
  it.each([[2, 8, 10], [-2, 12, 14]])('converts offset %i for both boundaries', async (offset, from, to) => {
    await start(1, 0, offset);
    expect(media.currentTime).toBe(from);
    media.at(to - 0.1); expect(media.paused).toBe(false);
    media.at(to); expect(media.paused).toBe(true);
  });
  it.each([
    {...cue,endTimeEstimated:true}, {...cue,endTime:10}, {...cue,startTime:NaN}, {...cue,endTime:Infinity}
  ])('rejects unavailable/invalid boundaries', invalid => {
    expect(controller.select(invalid,0)).toBe(false);
    controller.start(); expect(media.plays).toBe(0);
  });
  it('rejects missing media and unavailable seek range', () => {
    current = null; expect(controller.select(cue,0)).toBe(false);
    current = media; controller.select(cue,0); media.seekable.length=0;
    controller.start(); expect(media.plays).toBe(0);
    expect(controller.getSnapshot().phase).toBe('error');
  });
  it('rejects clamped seek and seek timeout', async () => {
    controller.select(cue,0); controller.start(); media.seekDone(8);
    expect(controller.getSnapshot().phase).toBe('error'); expect(media.plays).toBe(0);
    controller.start(); await vi.advanceTimersByTimeAsync(5000);
    expect(controller.getSnapshot().phase).toBe('error'); expect(media.plays).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('handles rejected and timed-out playback without retry', async () => {
    media.playResult=()=>Promise.reject(new Error('blocked'));
    await start(); expect(controller.getSnapshot().phase).toBe('error'); expect(media.paused).toBe(true);
    media.playResult=()=>new Promise(()=>{});
    controller.start(); media.seekDone(); await vi.advanceTimersByTimeAsync(5000);
    expect(controller.getSnapshot().phase).toBe('error'); expect(vi.getTimerCount()).toBe(0);
  });
  it.each(['seek','pause','rate','replace','ended','error'])('cancels on external %s', async action => {
    await start(3,1);
    if(action==='seek') media.userSeek(50);
    if(action==='pause') { media.pause(); await vi.advanceTimersByTimeAsync(0); }
    if(action==='rate') media.dispatchEvent(new Event('ratechange'));
    if(action==='replace') { current=new Media(); await vi.advanceTimersByTimeAsync(16); }
    if(action==='ended'||action==='error') media.dispatchEvent(new Event(action));
    await vi.advanceTimersByTimeAsync(6000);
    expect(media.plays).toBe(1); expect(controller.getSnapshot().cue).toBe(null);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(['seek','play'])('respects queued native %s before the wait timer fires', async action => {
    await start(3,1); media.at(12); await vi.advanceTimersByTimeAsync(0);
    if(action==='seek'){ media.currentTime=50; media.seeking=true; }
    else media.paused=false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(controller.getSnapshot().cue).toBe(null);
    expect(media.plays).toBe(1);
    if(action==='seek') expect(media.currentTime).toBe(50);
    else expect(media.paused).toBe(false);
  });
  it.each(['seek','play'])('cancels a scheduled repeat on native %s', async action => {
    await start(3,2); media.at(12); await vi.advanceTimersByTimeAsync(0);
    if(action==='seek') media.userSeek(50); else await media.play();
    const plays=media.plays; await vi.advanceTimersByTimeAsync(6000);
    expect(media.plays).toBe(plays); expect(controller.getSnapshot().cue).toBe(null);
  });
  it('ignores a deferred play result after stop or a new selection', async () => {
    let finish!:()=>void;
    media.playResult=()=>new Promise(resolve=>{finish=resolve;});
    controller.select(cue,0); controller.start(); media.seekDone();
    controller.stop(); finish(); await flush();
    expect(media.paused).toBe(true); expect(controller.getSnapshot().phase).toBe('ready');
    controller.select({...cue,id:'b',text:'Another cue.',startTime:20,endTime:22},0);
    await vi.advanceTimersByTimeAsync(6000);
    expect(controller.getSnapshot().cue?.id).toBe('b'); expect(vi.getTimerCount()).toBe(0);
  });
  it('keeps text hidden by default and preserves options across selection', () => {
    controller.select(cue,0); controller.configure(5,4); controller.toggleReveal();
    expect(controller.getSnapshot().revealed).toBe(true);
    controller.select({...cue,id:'b'},0);
    expect(controller.getSnapshot()).toMatchObject({revealed:false,repetitions:5,pauseSeconds:4});
  });
  it('cleans up repeated start/close cycles and disposed listeners', async () => {
    for(let i=0;i<4;i++){ await start(3,2); media.at(12); controller.close(); }
    expect(vi.getTimerCount()).toBe(0);
    const snapshot=controller.getSnapshot(); media.at(20); media.dispatchEvent(new Event('seeked'));
    expect(controller.getSnapshot()).toBe(snapshot);
  });
});
