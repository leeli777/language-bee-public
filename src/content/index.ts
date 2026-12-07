import React from 'react';
import overlayStyles from './overlay/styles.css?inline';
import { createRoot, type Root } from 'react-dom/client';
import { setExtensionCaptionsActive } from './native-captions';
import { App } from './overlay/App';
import { createAdapter, detectPlatform } from './adapters';
import { extensionContextActive, isExtensionContextInvalidated, watchLocalStorage } from '@/shared/extension-context';
import { siteEnabled } from '@/shared/site-preferences';
import { sessionKey, watchPageSessions } from './session-watch';

const ID = 'language-bee-root';

async function start() {
  const platform = detectPlatform();
  if (!platform || !extensionContextActive() || document.getElementById(ID)) return;

  let adapter: ReturnType<typeof createAdapter>;
  let host: HTMLElement | undefined;
  let root: Root | undefined;
  let videoTimer: ReturnType<typeof setTimeout> | undefined;
  let contextTimer: ReturnType<typeof setInterval> | undefined;
  let stopWatchingSessions: (() => void) | undefined;
  const moveHost = () => {
    if (host) (document.fullscreenElement || document.body).append(host);
  };
  const teardown = () => {
    clearTimeout(videoTimer);
    clearInterval(contextTimer);
    stopWatchingStorage();
    stopWatchingSessions?.();
    document.removeEventListener('fullscreenchange', moveHost);
    window.removeEventListener('pageshow', checkContext);
    // App owns adapter cleanup once mounted.
    if (root) root.unmount();
    else adapter?.destroy();
    host?.remove();
    setExtensionCaptionsActive(false);
    document.getElementById('language-bee-hide-native-captions')?.remove();
  };
  const checkContext = () => {
    if (extensionContextActive()) return true;
    teardown();
    return false;
  };

  const key = 'language_bee_preferences';
  // Listen before reading so a setting changed during startup cannot mount stale state.
  let revision = 0;
  const stopWatchingStorage = watchLocalStorage((changes, area) => {
    if (area !== 'local' || !changes[key]) return;
    revision++;
    if (siteEnabled(changes[key].oldValue ?? {}, platform) !== siteEnabled(changes[key].newValue ?? {}, platform)) location.reload();
  });
  try {
    let data;
    let initialRevision;
    do {
      if (!checkContext()) return;
      initialRevision = revision;
      data = await chrome.storage.local.get(key);
    } while (revision !== initialRevision);
    if (!checkContext() || !siteEnabled(data[key] ?? {}, platform)) return;

    adapter = createAdapter();
    if (!adapter) return;
    const activeAdapter = adapter;
    const initialSession = sessionKey(location.href);
    const waitForVideo = () => {
      if (!checkContext()) return;
      if ((platform === 'netflix' && !/^netflix:\d+$/.test(sessionKey(location.href))) || !document.querySelector('video')) {
        videoTimer = setTimeout(waitForVideo, 400);
        return;
      }

      if (sessionKey(location.href) !== initialSession) activeAdapter.resetSession();
      host = document.createElement('div');
      host.id = ID;
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = overlayStyles;
      const mount = document.createElement('div');
      shadow.append(style, mount);
      moveHost();
      document.addEventListener('fullscreenchange', moveHost);
      root = createRoot(mount);
      root.render(React.createElement(App, { adapter: activeAdapter, onCaptionVisibility: setExtensionCaptionsActive }));
    };
    stopWatchingSessions = watchPageSessions(window, () => location.href, (previous, current) => {
      if (checkContext()) window.dispatchEvent(new CustomEvent('language-bee-session-change', { detail: { previous, current } }));
    });
    // Chrome provides no content-script invalidation event.
    contextTimer = setInterval(checkContext, 500);
    window.addEventListener('pageshow', checkContext);
    waitForVideo();
  } catch (error) {
    teardown();
    if (!isExtensionContextInvalidated(error)) throw error;
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { void start(); }, { once: true });
else void start();
