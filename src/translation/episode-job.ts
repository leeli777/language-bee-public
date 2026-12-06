import type { SubtitleCue } from '@/shared/types';
import { localLanguage, localTranslatorProvider, type LocalTranslator } from './local-translator';

export interface EpisodeCache {
  read(key: string): Promise<Array<[number, string]>>;
  write(key: string, index: number, text: string): Promise<void>;
}
export interface EpisodeProgress {
  phase: 'loading' | 'needs-activation' | 'downloading' | 'translating' | 'complete' | 'error';
  completed: number; total: number; download: number; error: string;
}
/** A job owns an immutable full-track snapshot. Playback/seek never changes its queue.
 * Each result is acknowledged by the session cache before it counts as prepared. */
export class EpisodeTranslationJob {
  readonly results = new Map<number, string>();
  readonly progress: EpisodeProgress;
  private abort = new AbortController();
  private running?: Promise<void>;
  private translator?: LocalTranslator;
  private key?: string;
  constructor(readonly cues: readonly SubtitleCue[], private from: string, private to: string,
    private cache: EpisodeCache, private changed: () => void,
    private provider = localTranslatorProvider) {
    this.progress = { phase: 'loading', completed: 0, total: cues.length, download: 0, error: '' };
  }
  start(activate = false): Promise<void> {
    if (this.abort.signal.aborted || this.running || this.progress.phase === 'complete') return this.running ?? Promise.resolve();
    // Keep create in the click's activation stack, before storage/digest awaits.
    let creation: Promise<LocalTranslator> | undefined;
    if (activate) {
      try { creation = this.create(); } catch (e) { creation = Promise.reject(e); }
      void creation.catch(() => {});
    }
    this.running = this.run(creation).finally(() => { this.running = undefined; });
    return this.running;
  }
  private create() {
    this.progress.phase = 'downloading'; this.changed();
    return this.provider.create(this.from, this.to, this.abort.signal, value => {
      if (this.abort.signal.aborted) return;
      this.progress.download = value; this.changed();
    });
  }
  private async run(creation?: Promise<LocalTranslator>) {
    const signal = this.abort.signal;
    try {
      this.progress.error = '';
      const bytes = new TextEncoder().encode(JSON.stringify(['chrome-translator-v1', localLanguage(this.from), localLanguage(this.to),
        this.cues.map(c => [c.startTime, c.endTime, c.text])]));
      this.key ??= Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
      if (signal.aborted) return;
      const saved = await this.cache.read(this.key);
      if (signal.aborted) return;
      for (const [index, text] of saved) if (index >= 0 && index < this.cues.length && text.trim()) this.results.set(index, text);
      this.progress.completed = this.results.size; this.changed();
      if (this.results.size === this.cues.length) { this.progress.phase = 'complete'; this.changed(); return; }
      if (!creation) {
        const availability = await this.provider.availability(this.from, this.to);
        if (signal.aborted) return;
        if (availability === 'unavailable') throw new Error('浏览器暂不支持这一语言组合。');
        if (availability !== 'available') { this.progress.phase = 'needs-activation'; this.changed(); return; }
        creation = this.create();
      }
      this.translator = await creation;
      if (signal.aborted) return;
      this.progress.phase = 'translating'; this.changed();
      const byText = new Map<string, string>();
      for (const [index,text] of this.results) byText.set(this.cues[index].text, text);
      for (let index = 0; index < this.cues.length; index++) {
        if (signal.aborted) return;
        if (this.results.has(index)) continue;
        const source = this.cues[index].text;
        const text = byText.get(source) ?? (await this.translator.translate(source.replace(/\s+/g, ' ').trim(), { signal })).trim();
        if (signal.aborted) return;
        if (!text) throw new Error('翻译返回空结果。');
        await this.cache.write(this.key, index, text);
        if (signal.aborted) return;
        byText.set(source, text); this.results.set(index, text);
        this.progress.completed = this.results.size; this.changed();
      }
      this.progress.phase = 'complete'; this.changed();
    } catch (e) {
      if (!signal.aborted) {
        this.progress.phase = 'error';
        this.progress.error = e instanceof DOMException && e.name === 'NotSupportedError'
          ? '浏览器未能启动本机翻译。请稍后点击“准备整集中文”重试。'
          : e instanceof Error ? e.message : String(e);
        this.changed();
      }
    } finally {
      // Also dispose a creation that completed after cancellation or a cache hit.
      if (creation) void creation.then(t => t.destroy()).catch(() => {});
      this.translator = undefined;
    }
  }
  stop() { this.abort.abort(); this.translator?.destroy(); }
}
