import { isSpeechVoice, LOCAL_SPEECH_PORT, MAX_SPEECH_TEXT, type SpeechStatus } from '@/shared/local-speech';
import { allowDownload, clearSpeechAssets, downloadAllowed, getAsset, model, SpeechDownloadError, voiceAsset } from './assets';

let queue = Promise.resolve();
let active: AbortController | undefined;
let ports = 0;
let idleTimer: ReturnType<typeof setTimeout>;
function scheduleIdleClose() {
  clearTimeout(idleTimer);
  if (ports) return;
  idleTimer = setTimeout(() => {
    void chrome.runtime.sendMessage({ type: 'SPEECH_DOCUMENT_IDLE' }).then(
      closed => { if (!closed) scheduleIdleClose(); }, scheduleIdleClose
    );
  }, 30_000);
}
scheduleIdleClose();

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== LOCAL_SPEECH_PORT || port.sender?.id !== chrome.runtime.id) return;
  ports++;
  scheduleIdleClose();
  const controller = new AbortController();
  const { signal } = controller;
  let audio: HTMLAudioElement | undefined;
  let url: string | undefined;

  function stopAudio() {
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    if (url) URL.revokeObjectURL(url);
  }

  signal.addEventListener('abort', stopAudio, { once: true });
  let connected = true;
  function disconnected() {
    if (!connected) return;
    connected = false;
    ports--;
    if (active === controller) active = undefined;
    controller.abort();
    scheduleIdleClose();
  }
  port.onDisconnect.addListener(disconnected);

  function post(status: SpeechStatus) {
    if (!signal.aborted) port.postMessage(status);
  }

  function receive(request: { text?: unknown; voice?: unknown; clear?: boolean } | null) {
    port.onMessage.removeListener(receive);
    if (request?.clear && port.sender?.url === chrome.runtime.getURL('src/vocabulary/index.html')) {
      active?.abort();
      queue = queue.then(async () => {
        await clearSpeechAssets();
        const { releaseSession } = await import('./kokoro');
        await releaseSession();
      }).then(() => post({ type: 'ended' }), () => post({ type: 'error' }));
      return;
    }
    active?.abort();
    active = controller;
    signal.addEventListener('abort', () => {
      if (connected) {
        port.disconnect();
        disconnected();
      }
    }, { once: true });
    const text = request?.text;
    const voice = request?.voice;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_SPEECH_TEXT || !isSpeechVoice(voice)) {
      post({ type: 'error' });
      return;
    }

    const play = () => {
      // Serialize writes and inference. A superseded download aborts before the next request.
      queue = queue.then(async () => {
        if (signal.aborted) return;
        const { synthesize, encodeWav } = await import('./kokoro');
        signal.throwIfAborted();
        const onPrimaryFailure = () => post({ type: 'download-fallback' });
        const chunks = await synthesize(text, async () => {
          const weights = await getAsset(model, (percent, source) => post({ type: 'progress', asset: 'model', percent, source }), signal, onPrimaryFailure);
          signal.throwIfAborted();
          post({ type: 'initializing' });
          return weights;
        }, async () => {
          const style = await getAsset(voiceAsset(voice), (percent, source) => post({ type: 'progress', asset: 'voice', percent, source }), signal, onPrimaryFailure);
          signal.throwIfAborted();
          post({ type: 'initializing' });
          return new Float32Array(style);
        }, voice, signal);
        signal.throwIfAborted();
        url = URL.createObjectURL(new Blob([encodeWav(chunks)], { type: 'audio/wav' }));
        audio = new Audio(url);
        audio.onended = () => post({ type: 'ended' });
        audio.onerror = () => post({ type: 'error' });
        await audio.play();
        post({ type: 'playing' });
      }).catch(error => {
        if (error instanceof SpeechDownloadError) post({ type: 'download-error', failure: error.failure });
        else post({ type: 'error' });
      });
    };

    async function prepare() {
      if (await downloadAllowed()) {
        play();
      } else if (!signal.aborted) {
        const confirm = (message: unknown) => {
          if (message !== 'confirm') return;
          port.onMessage.removeListener(confirm);
          void allowDownload().then(play).catch(() => post({ type: 'download-error' }));
        };
        port.onMessage.addListener(confirm);
        post({ type: 'consent' });
      }
    }
    void prepare().catch(() => post({ type: 'download-error' }));
  }

  port.onMessage.addListener(receive);
});
