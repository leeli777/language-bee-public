import { describe, expect, it } from 'vitest';
import { BaseAdapter } from '../src/content/adapters/base-adapter';
import type { Language, Platform, SubtitleCue } from '../src/shared/types';

class FakeVideo extends EventTarget {
  currentTime = 0;
}

class TestAdapter extends BaseAdapter {
  platform: Platform = 'youtube';

  constructor(private readonly cues: SubtitleCue[]) {
    super();
  }

  isActive() {
    return true;
  }

  async getAvailableLanguages(): Promise<Language[]> {
    return [{ code: 'en', name: 'English', nativeName: 'English' }];
  }

  async fetchSubtitles(): Promise<SubtitleCue[]> {
    return this.cues;
  }

  attach(video: FakeVideo) {
    this.video = video as unknown as HTMLVideoElement;
    this.setupVideoListeners();
  }

  addLiveCue(lang: string, cue: SubtitleCue) {
    this.publishLiveCue(lang, cue);
  }

  clearLiveCue(lang: string, time: number) {
    this.publishLiveClear(lang, time);
  }
}

const cues: SubtitleCue[] = [
  { id: 'a', startTime: 0, endTime: 2, text: 'hello' },
  { id: 'b', startTime: 4, endTime: 6, text: 'world' }
];

describe('BaseAdapter subtitle clearing', () => {
  it('does not restore a previous session from a late fetch', async () => {
    const adapter = new TestAdapter([]);
    let finish!: (value: SubtitleCue[]) => void;
    adapter.fetchSubtitles = () => new Promise(resolve => { finish = resolve; });
    adapter.subscribeToSubtitles('en', () => {});
    adapter.resetSession();
    finish(cues);
    await Promise.resolve();
    expect(adapter.getCues('en')).toEqual([]);
  });

  it('notifies subscribers with null when playback enters a cue gap', async () => {
    const adapter = new TestAdapter(cues);
    const video = new FakeVideo();
    const seen: Array<string | null> = [];

    adapter.attach(video);
    adapter.subscribeToSubtitles('en', cue => seen.push(cue?.id ?? null));
    await Promise.resolve();

    video.currentTime = 1;
    video.dispatchEvent(new Event('timeupdate'));
    video.currentTime = 2.5;
    video.dispatchEvent(new Event('timeupdate'));

    expect(seen).toEqual(['a', null]);
  });

  it('clears the active cue immediately on seeking', async () => {
    const adapter = new TestAdapter(cues);
    const video = new FakeVideo();
    const seen: Array<string | null> = [];

    adapter.attach(video);
    adapter.subscribeToSubtitles('en', cue => seen.push(cue?.id ?? null));
    await Promise.resolve();

    video.currentTime = 1;
    video.dispatchEvent(new Event('timeupdate'));
    video.dispatchEvent(new Event('seeking'));

    expect(seen).toEqual(['a', null]);
  });
});

describe('BaseAdapter live cue timing', () => {
  it('keeps captured cues when a pending fetch returns empty', async () => {
    const adapter = new TestAdapter([]);
    const video = new FakeVideo();
    const seen: Array<string | null> = [];
    adapter.attach(video);
    adapter.subscribeToSubtitles('en', cue => seen.push(cue?.id ?? null));
    adapter.addLiveCue('en', { id: 'captured', startTime: 0, endTime: 2, text: 'hello' });
    await Promise.resolve();

    video.currentTime = 3;
    video.dispatchEvent(new Event('timeupdate'));
    expect(seen).toEqual(['captured', null]);
  });

  it('closes the previous estimated cue and publishes the new cue immediately', async () => {
    const adapter = new TestAdapter([]);
    const video = new FakeVideo();
    const seen: Array<string | null> = [];

    adapter.attach(video);
    adapter.subscribeToSubtitles('en', cue => seen.push(cue?.id ?? null));
    await Promise.resolve();

    adapter.addLiveCue('en', { id: 'a', startTime: 0, endTime: 4, endTimeEstimated: true, text: 'old' });
    seen.length = 0;
    adapter.addLiveCue('en', { id: 'b', startTime: 1.5, endTime: 5.5, text: 'new' });
    video.currentTime = 1.6;
    video.dispatchEvent(new Event('timeupdate'));

    expect(seen).toEqual(['b']);
    expect((adapter as unknown as { currentCues: Map<string, SubtitleCue[]> }).currentCues.get('en'))
      .toEqual([
        { id: 'a', startTime: 0, endTime: 1.5, endTimeEstimated: false, text: 'old' },
        { id: 'b', startTime: 1.5, endTime: 5.5, text: 'new' }
      ]);
  });

  it('clears a live cue when native subtitles disappear and does not replay it', async () => {
    const adapter = new TestAdapter([]);
    const video = new FakeVideo();
    const seen: Array<string | null> = [];

    adapter.attach(video);
    adapter.subscribeToSubtitles('en', cue => seen.push(cue?.id ?? null));
    await Promise.resolve();

    adapter.addLiveCue('en', { id: 'a', startTime: 0, endTime: 4, endTimeEstimated: true, text: 'old' });
    adapter.clearLiveCue('en', 1.25);
    video.currentTime = 1.5;
    video.dispatchEvent(new Event('timeupdate'));

    expect(seen).toEqual(['a', null]);
  });

});


describe('observed open captions', () => {
  async function setup(initial: SubtitleCue[] = []) {
    const adapter = new TestAdapter(initial);
    const video = new FakeVideo();
    const seen: Array<string | null> = [];
    adapter.attach(video);
    adapter.subscribeToSubtitles('en', cue => seen.push(cue?.id ?? null));
    await Promise.resolve();
    const open = { id: 'open', startTime: 10, endTime: 14, endTimeEstimated: true, text: 'long caption' };
    video.currentTime = 10;
    adapter.addLiveCue('en', open);
    return { adapter, video, seen };
  }

  it('keeps a caption beyond four seconds and closes at the observed clear with a gap', async () => {
    const { adapter, video, seen } = await setup();
    video.currentTime = 16;
    video.dispatchEvent(new Event('timeupdate'));
    expect(seen).toEqual(['open']);
    adapter.clearLiveCue('en', 17);
    expect(adapter.getCues('en')[0]).toMatchObject({ endTime: 16.999, endTimeEstimated: false });
    video.currentTime = 17;
    video.dispatchEvent(new Event('timeupdate'));
    expect(seen).toEqual(['open', null]);
  });

  it('extends an open predecessor to a valid replacement start', async () => {
    const { adapter } = await setup();
    adapter.addLiveCue('en', { id: 'next', startTime: 18, endTime: 22, endTimeEstimated: true, text: 'next' });
    expect(adapter.getCues('en')[0]).toMatchObject({ endTime: 18, endTimeEstimated: false });
  });

  it('does not finalize at a seek destination or let the stale estimate hide a known cue', async () => {
    const { adapter, video, seen } = await setup([{ id: 'known', startTime: 12, endTime: 13, text: 'known cue' }]);
    video.currentTime = 12.5;
    video.dispatchEvent(new Event('seeking'));
    adapter.clearLiveCue('en', 12.5);
    video.dispatchEvent(new Event('timeupdate'));
    expect(seen).toEqual(['open', null, 'known']);
    adapter.addLiveCue('en', { id: 'later', startTime: 30, endTime: 34, endTimeEstimated: true, text: 'later' });
    expect(adapter.getCues('en').find(cue => cue.id === 'open')).toMatchObject({ endTime: 14, endTimeEstimated: true });
  });

  it('preserves finalized cue ends on replacement and native clear', async () => {
    const { adapter } = await setup([{ id: 'known', startTime: 8, endTime: 12, text: 'track caption' }]);
    expect(adapter.getCues('en')[0].endTime).toBe(12);
    adapter.addLiveCue('en', { id: 'finite', startTime: 18, endTime: 20, text: 'closed caption' });
    adapter.clearLiveCue('en', 19);
    expect(adapter.getCues('en').find(cue => cue.id === 'finite')?.endTime).toBe(20);
  });

  it('ignores invalid replacements and clears without fabricating a boundary', async () => {
    const { adapter } = await setup();
    adapter.clearLiveCue('en', NaN);
    adapter.clearLiveCue('en', 9);
    adapter.addLiveCue('en', { id: 'empty', startTime: 18, endTime: 22, text: '  ' });
    adapter.addLiveCue('en', { id: 'bad', startTime: NaN, endTime: 22, text: 'bad' });
    expect(adapter.getCues('en')).toHaveLength(1);
    expect(adapter.getCues('en')[0].endTimeEstimated).toBe(true);
    adapter.clearLiveCue('en', 17);
    expect(adapter.getCues('en')[0].endTime).toBe(16.999);
  });

  it('publishes a replay capture inserted before the old active index', async () => {
    const { adapter, video, seen } = await setup();
    video.currentTime = 2;
    adapter.addLiveCue('en', { id: 'earlier', startTime: 2, endTime: 6, endTimeEstimated: true, text: 'earlier' });
    expect(seen).toEqual(['open', 'earlier']);
    expect(adapter.getCues('en')[1].endTimeEstimated).toBe(true);
  });

  it('deduplicates repeated capture and reuses a finalized cue during replay', async () => {
    const { adapter, video, seen } = await setup();
    const recapture = { id: 'duplicate', startTime: 10.1, endTime: 14.1, endTimeEstimated: true, text: 'long caption' };
    adapter.addLiveCue('en', recapture);
    adapter.clearLiveCue('en', 17);
    video.currentTime = 10;
    video.dispatchEvent(new Event('seeking'));
    adapter.addLiveCue('en', recapture);
    expect(adapter.getCues('en')).toHaveLength(1);
    expect(adapter.getCues('en')[0]).toMatchObject({ endTime: 16.999, endTimeEstimated: false });
    expect(seen).toEqual(['open', null, 'open']);
  });
});
