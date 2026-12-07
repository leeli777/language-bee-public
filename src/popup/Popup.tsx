import { useEffect, useRef, useState } from 'react';
import { type DisplayMode } from '@/shared/types';
import { usePreferences } from '@/shared/usePreferences';
import { localTranslatorProvider } from '@/translation/local-translator';
import { sendMessage } from '@/shared/messages';

export function Popup() {
  const { preferences: prefs, patch: savePreferences, error: preferencesError } = usePreferences();
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  useEffect(() => {
    sendMessage<{ count: number }>({type:'GET_VOCABULARY_COUNT'}).then(r => setCount(r.count)).catch(() => setError('词库数量暂时无法读取。'));
  }, []);
  async function patch(next: Parameters<typeof savePreferences>[0]) {
    try { await savePreferences(next); setError(''); } catch { setError('设置未能保存，请重试。'); }
  }
  return <main>
    <h1>Language Bee</h1>
    <div className="sub">Netflix + YouTube · {chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version}</div>
    {(error || preferencesError) && <p role="alert">{error || preferencesError}</p>}
    <section aria-labelledby="subtitle-settings"><h2 id="subtitle-settings">字幕显示</h2>
    <label>字幕模式
      <select value={prefs.displayMode} onChange={e => patch({displayMode:e.target.value as DisplayMode})}>
        <option value="bilingual">英文 + 中文</option>
        <option value="english">仅英文</option>
        <option value="chinese">仅中文</option>
      </select>
    </label>
    {import.meta.env.FEATURE_AUTO_TRANSLATE && <TranslationSetting enabled={prefs.localTranslationEnabled ?? false} patch={patch} />}
    <label htmlFor="subtitle-font-size">字幕字号 <output htmlFor="subtitle-font-size">{prefs.fontSize} px</output>
      <input id="subtitle-font-size" type="range" min="18" max="38" value={prefs.fontSize} onChange={e => patch({fontSize:Number(e.target.value)})}/>
    </label>
    </section>
    <section aria-labelledby="playback-settings"><h2 id="playback-settings">播放调整</h2>
    <label>播放速度
      <select value={prefs.playbackSpeed} onChange={e => patch({playbackSpeed:Number(e.target.value)})}>
        <option value={0.75}>0.75×</option>
        <option value={1}>1.0×</option>
        <option value={1.25}>1.25×</option>
        <option value={1.5}>1.5×</option>
      </select>
    </label>
    <label htmlFor="subtitle-offset">字幕时间偏移 <output htmlFor="subtitle-offset">{prefs.subtitleOffset > 0 ? '+' : ''}{prefs.subtitleOffset.toFixed(1)} 秒</output>
      <input id="subtitle-offset" type="range" aria-describedby="offset-hint" min="-3" max="3" step="0.1" value={prefs.subtitleOffset} onChange={e => patch({subtitleOffset:Number(e.target.value)})}/>
    </label>
    <p className="hint" id="offset-hint">正值：字幕提前出现；负值：字幕延后出现。</p>
    </section>
    <section aria-labelledby="learning-settings"><h2 id="learning-settings">词库与学习</h2>
    <label className="check"><input type="checkbox" checked={prefs.highlightLikelyUnknown} onChange={e => patch({highlightLikelyUnknown:e.target.checked})}/> 高亮可能不熟悉的单词</label>
    <div className="stat"><span>已收藏 <b>{count}</b> 条</span><button className="library" onClick={() => chrome.runtime.openOptionsPage()}>打开词库与复习</button></div>
    </section>
    <p className="hint">在线增强默认关闭，可在词库“设置”中查看数据说明、开启联网功能或更换皮肤。</p>
    <details className="site-settings"><summary>站点开关</summary>
      <label className="check"><input type="checkbox" checked={prefs.youtubeEnabled} onChange={e => patch({youtubeEnabled:e.target.checked})}/> 在 YouTube 启用</label>
      <label className="check"><input type="checkbox" checked={prefs.netflixEnabled} onChange={e => patch({netflixEnabled:e.target.checked})}/> 在 Netflix 启用</label>
      <p className="hint">切换后会刷新该站点已打开的页面，以启用 Language Bee 或恢复原生字幕。</p>
    </details>
    <div className="hint shortcuts">Alt+←/→ 切换句子 · Alt+R 重听<br/>Alt+Space 播放 / 暂停</div>
  </main>;
}

function TranslationSetting({ enabled, patch }: {
  enabled: boolean;
  patch: (next: { localTranslationEnabled: boolean }) => Promise<void>;
}) {
  const [translation, setTranslation] = useState<'checking' | 'ready' | 'creating' | 'unavailable' | 'unsupported' | 'failed'>('checking');
  const [translationProgress, setTranslationProgress] = useState(0);
  const translationController = useRef<AbortController>();
  useEffect(() => {
    const controller = new AbortController();
    translationController.current = controller;
    Promise.resolve().then(() => localTranslatorProvider.availability('en', 'zh')).then(
      result => { if (!controller.signal.aborted) setTranslation(['available', 'downloadable', 'downloading'].includes(result) ? 'ready' : 'unavailable'); },
      () => { if (!controller.signal.aborted) setTranslation('unavailable'); }
    );
    return () => controller.abort();
  }, []);
  async function toggleTranslation(enabled: boolean) {
    if (!enabled) {
      await patch({ localTranslationEnabled: false });
      return;
    }
    const signal = translationController.current?.signal;
    if (!signal || signal.aborted) return;
    setTranslation('creating');
    try {
      const translator = await localTranslatorProvider.create('en', 'zh', signal, value => {
        if (!signal.aborted) setTranslationProgress(Math.round(value * 100));
      });
      translator.destroy();
    } catch (cause) {
      if (!signal.aborted) setTranslation(cause instanceof DOMException && cause.name === 'NotSupportedError' ? 'unsupported' : 'failed');
      return;
    }
    if (signal.aborted) return;
    await patch({ localTranslationEnabled: true });
    if (!signal.aborted) setTranslation('ready');
  }
  return <>
    <label className="check"><input type="checkbox" checked={enabled} disabled={translation === 'creating' || (!enabled && translation !== 'ready')} onChange={e => void toggleTranslation(e.target.checked)}/> 自动翻译中文字幕</label>
    <p className="hint" aria-live="polite">{translation === 'checking' ? '正在检查浏览器的本机翻译能力…' :
      translation === 'unavailable' ? '当前浏览器无法提供英译中文的本机翻译。' :
      translation === 'creating' ? `正在准备浏览器的英译中文模型（${translationProgress}%）…` :
      translation === 'unsupported' ? '浏览器无法创建英译中文翻译器，可能已达到翻译服务上限。关闭其他使用本机翻译的页面后，重新打开此菜单再试。' :
      translation === 'failed' ? '浏览器未能准备本机翻译。请重新打开此菜单再试。' :
      '实验性本机翻译。缺少中文轨道时，可在逐字稿中尝试准备整集中文。'}</p>
  </>;
}
