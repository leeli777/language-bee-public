import { isSpeechVoice, LOCAL_SPEECH_PORT, SPEECH_VOICES } from '@/shared/local-speech';
import { hasSpeech } from '@/shared/speech-policy';
import { useEffect, useState } from 'react';
import type { UserPreferences } from '@/shared/types';
import { AppearanceSettings } from '@/shared/ui/AppearanceSettings';
import { sendMessage } from '@/shared/messages';
import { SpeakButton } from '@/shared/ui/SpeakButton';

export function PreferencesPanel({ preferences, onPatch }: { preferences: UserPreferences; onPatch: (patch: Partial<UserPreferences>) => Promise<void> }) {
  const [error, setError] = useState(''), [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(preferences.customDictionaryName), [url, setUrl] = useState(preferences.customDictionaryUrlTemplate);
  useEffect(() => { setName(preferences.customDictionaryName); setUrl(preferences.customDictionaryUrlTemplate); }, [preferences.customDictionaryName, preferences.customDictionaryUrlTemplate]);
  async function save(patch: Partial<UserPreferences>) {
    setBusy(true); setError(''); setStatus('');
    try { await onPatch(patch); setStatus('设置已保存。'); }
    catch { setError('设置未能保存，请重试。'); }
    finally { setBusy(false); }
  }
  async function clearCache() {
    setBusy(true); setError(''); setStatus('');
    try {
      await sendMessage({ type: 'CLEAR_LOCAL_SPEECH' });
      const port = chrome.runtime.connect({ name: LOCAL_SPEECH_PORT });
      try {
        await new Promise<void>((resolve, reject) => {
          port.onDisconnect.addListener(() => reject(new Error(chrome.runtime.lastError?.message)));
          port.onMessage.addListener(message => message.type === 'ended' ? resolve() : reject(new Error('Cache clear failed')));
          port.postMessage({ clear: true });
        });
      } finally { port.disconnect(); }
      setStatus('语音缓存已清除。');
    } catch { setError('语音缓存未能清除，请重试。'); }
    finally { setBusy(false); }
  }
  return <section className="settings" aria-label="应用设置">
    <h2>设置</h2>
    <AppearanceSettings value={preferences.theme} disabled={busy} onChange={theme => { void save({ theme }); }} />
    <fieldset><legend>发音</legend>
      <label className="check"><input type="checkbox" checked={preferences.dictionarySpeechEnabled} disabled={busy} onChange={event => { void save({ dictionarySpeechEnabled: event.target.checked }); }} />允许本机英语发音</label>
      <label>英语音色 <select value={preferences.speechVoice} disabled={busy} onChange={event => {
        const voice = event.target.value;
        if (isSpeechVoice(voice)) void save({ speechVoice: voice });
      }}>{Object.entries(SPEECH_VOICES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <p className="note">首次朗读时确认下载语音模型。新音色在使用时下载，已下载的音色可离线使用。</p>
      <button type="button" disabled={busy} onClick={() => void clearCache()}>清除语音缓存</button>
      <p>试听 <SpeakButton enabled={hasSpeech(preferences)} text="comfortable" label="试听单词" /> <SpeakButton enabled={hasSpeech(preferences)} text="Learning a new language takes regular practice." label="试听句子" /></p>
    </fieldset>
    {import.meta.env.FEATURE_AUTO_TRANSLATE && <fieldset><legend>本机字幕翻译</legend>
      <label className="check"><input type="checkbox" checked={preferences.localTranslationEnabled} disabled={busy} onChange={event => { void save({ localTranslationEnabled: event.target.checked }); }} />自动翻译中文字幕（本机）</label><p className="note">缺少中文轨道时，整集字幕由浏览器本地翻译，进度仅在当前页面保留。纯英文模式不需要字幕翻译。</p>
    </fieldset>}
    <fieldset><legend>在线增强（可选）</legend><p>默认关闭。开启表示允许下列服务接收相应文本；词库与进度仍保存在本机，没有账号或遥测。</p>
      <label className="check"><input type="checkbox" checked={preferences.onlineDictionaryEnabled} disabled={busy} onChange={event => { void save({ onlineDictionaryEnabled: event.target.checked }); }} />允许在线词典补充</label><p className="note">查词时将所选词条发送给 DictionaryAPI.dev；仅其失败或没有释义时才查询 Datamuse；关闭后仍可使用内置英语词典。</p>

      <p className="note">关闭开关会取消等待中的请求并忽略迟到结果；已发送给服务的文本无法撤回。以前已保存的学习资料会保留。</p>
    </fieldset>
    <details className="dictionary-settings"><summary>自定义词典</summary><p>使用 <code>{'{word}'}</code> 表示查询词条。仅在主动点击词典链接时打开。</p><label>词典名称<input value={name} onChange={event => setName(event.target.value)} maxLength={100} /></label><label>网址模板<input value={url} onChange={event => setUrl(event.target.value)} maxLength={2000} placeholder="https://example.com/dictionary/{word}" /></label><button disabled={busy} onClick={() => { void save({ customDictionaryName: name, customDictionaryUrlTemplate: url }); }}>保存词典设置</button></details>

    {error && <p role="alert">{error}</p>}{status && <p role="status">{status}</p>}
  </section>;
}
