import { LOCAL_SPEECH_DOCUMENT } from '@/shared/local-speech';

let lastRequested = 0;
let closing: Promise<void> | undefined;
let creating: Promise<void> | undefined;

export async function ensureSpeechDocument() {
  lastRequested = Date.now();
  await closing;
  creating ??= (async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType],
      documentUrls: [chrome.runtime.getURL(LOCAL_SPEECH_DOCUMENT)]
    });
    if (!contexts.length) await chrome.offscreen.createDocument({
      url: LOCAL_SPEECH_DOCUMENT,
      reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK, chrome.offscreen.Reason.BLOBS],
      justification: 'Cache Kokoro speech assets and play locally synthesized WAV blobs.'
    });
  })().finally(() => { creating = undefined; });
  await creating;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'SPEECH_DOCUMENT_IDLE' ||
      sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL(LOCAL_SPEECH_DOCUMENT)) return;
  if (creating || Date.now() - lastRequested < 30_000) {
    reply(false);
    return;
  }
  closing ??= chrome.offscreen.closeDocument().finally(() => { closing = undefined; });
  void closing.then(() => reply(true), () => reply(false));
  return true;
});
