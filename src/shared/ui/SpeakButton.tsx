import { withExtensionContext } from '../extension-context';
import { useEffect, useRef, useState } from 'react';
import { sendMessage } from '../messages';
import { LOCAL_SPEECH_PORT, MAX_SPEECH_TEXT, type SpeechStatus, type SpeechVoice } from '../local-speech';

let currentPlayback: { owner: object; stop: () => void } | undefined;

function stopSpeech() {
  const previous = currentPlayback;
  currentPlayback = undefined;
  previous?.stop();
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', stopSpeech);

export function SpeakButton({ text, label = '发音', enabled }: { text: string; label?: string; enabled: boolean }) {
  const owner = useRef({});
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState<SpeechStatus>();
  const [usingFallback, setUsingFallback] = useState(false);
  const english = /^en(?:-|$)/i.test(withExtensionContext(() => chrome.i18n?.getUILanguage()) ?? '');
  const downloadHint = english
    ? 'Download failed or is too slow. Switch your VPN to global mode and retry (split tunneling or rule mode may bypass the proxy for download domains).'
    : '下载失败或过慢：请开启 VPN 全局模式后重试（分流/规则模式下下载域名可能不走代理）';
  const confirm = useRef<() => void>();
  useEffect(() => {
    const button = owner.current;
    return () => {
      if (currentPlayback?.owner === button) stopSpeech();
    };
  }, [text, enabled]);

  if (!enabled) return null;

  async function speak(retry = false) {
    const wasPlaying = currentPlayback?.owner === owner.current;
    stopSpeech();
    if (wasPlaying && !retry) return;
    setUsingFallback(false);
    setStatus({ type: 'initializing' });
    setActive(true);
    let port: chrome.runtime.Port | undefined;
    const playback = {
      owner: owner.current,
      stop: () => {
        withExtensionContext(() => port?.disconnect());
        confirm.current = undefined;
        setActive(false);
        setStatus(undefined);
      }
    };
    currentPlayback = playback;

    const finish = (result: SpeechStatus) => {
      if (currentPlayback !== playback) return;
      stopSpeech();
      if (result.type !== 'ended') setStatus(result);
    };

    try {
      const { voice } = await sendMessage<{ voice: SpeechVoice }>({ type: 'OPEN_LOCAL_SPEECH' });
      if (currentPlayback !== playback) return;
      port = withExtensionContext(() => chrome.runtime.connect({ name: LOCAL_SPEECH_PORT }));
      if (!port) { stopSpeech(); return; }
      confirm.current = () => {
        setStatus({ type: 'initializing' });
        withExtensionContext(() => port?.postMessage('confirm'));
      };
      port.onMessage.addListener((result: SpeechStatus) => {
        if (currentPlayback !== playback) return;
        if (result.type === 'ended' || result.type === 'error' || result.type === 'download-error') finish(result);
        else if (result.type === 'download-fallback') setUsingFallback(true);
        else setStatus(result);
      });
      port.onDisconnect.addListener(() => {
        withExtensionContext(() => chrome.runtime.lastError);
        finish({ type: 'error' });
      });
      port.postMessage({ text: text.trim().slice(0, MAX_SPEECH_TEXT), voice });
    } catch { finish({ type: 'error' }); }
  }

  const failed = status?.type === 'download-error' || status?.type === 'error';
  const retryButton = <button type="button" onClick={event => {
    event.stopPropagation();
    void speak(true);
  }}>{english ? 'Retry' : '重试'}</button>;
  return <span className="lb-speech">
    <button type="button" className="lb-speak" aria-label={`${label}：${text}`} aria-pressed={active} onClick={event => { event.stopPropagation(); void speak(); }}>◖))</button>
    {status?.type === 'consent' && <span className="lb-speech-status" role="group" aria-label="语音下载">
      首次发音会匿名从 Hugging Face 下载约 88 MiB 的语音模型和约 0.5 MiB 的所选音色。下载失败时依次尝试 ModelScope 和 hf-mirror。下载后即可离线使用。
      <button type="button" onClick={event => { event.stopPropagation(); confirm.current?.(); }}>确认下载</button>
      <button type="button" onClick={event => { event.stopPropagation(); stopSpeech(); }}>取消</button>
    </span>}
    {status?.type === 'progress' && <span className="lb-speech-status">
      <progress aria-label={status.asset === 'model' ? '下载语音模型' : '下载所选音色'} max={100} value={status.percent} /> {status.source} · {status.percent}%
      {usingFallback && <> <span role="status">{downloadHint}</span> {retryButton}</>}
      <button type="button" onClick={event => { event.stopPropagation(); stopSpeech(); }}>取消</button>
    </span>}
    {status?.type === 'initializing' && <span className="lb-speech-status" role="status">正在准备发音…</span>}
    {failed && <span className="lb-speech-status" role="status">
      {status.type === 'download-error' ? ({
        offline: '当前离线。请恢复网络后重试。',
        network: '无法连接语音下载源。请检查本地网络是否能访问下载源。',
        'rate-limit': '语音下载源暂时限流（429）。请稍后重试。',
        csp: '浏览器安全策略阻止了语音下载。',
        quota: '无法写入语音缓存。请检查磁盘空间后重试。',
        integrity: '语音文件长度或 SHA-256 校验失败。请重试。',
        stall: '语音下载连续 20 秒未收到数据。请检查网络连接后重试。'
      })[status.failure ?? 'network'] : '英语语音播放失败。'}
      {status.type === 'download-error' && <> <span>{downloadHint}</span> </>}
      {retryButton}
    </span>}
  </span>;
}
