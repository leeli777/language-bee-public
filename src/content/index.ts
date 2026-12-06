import React from 'react';
import overlayStyles from './overlay/styles.css?inline';
import { createRoot } from 'react-dom/client';
import { setExtensionCaptionsActive } from './native-captions';
import { App } from './overlay/App';
import { createAdapter, detectPlatform } from './adapters';
import { siteEnabled } from '@/shared/site-preferences';
import { sessionKey, watchPageSessions } from './session-watch';

const ID = 'language-bee-root';

function inject() {
  if (document.getElementById(ID)) return;
  const adapter = createAdapter();
  if (!adapter) return;

  const initialSession = sessionKey(location.href);
  const waitForVideo = () => {
    if ((adapter.platform === 'netflix' && !/^netflix:\d+$/.test(sessionKey(location.href))) || !document.querySelector('video')) {
      setTimeout(waitForVideo, 400);
      return;
    }

    if (sessionKey(location.href) !== initialSession) adapter.resetSession();

    const host = document.createElement('div');
    host.id = ID;
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');

    style.textContent = overlayStyles;

    shadow.append(style);
    const mount = document.createElement('div');
    shadow.append(mount);
    document.body.append(host);
    document.addEventListener('fullscreenchange', () => {
      (document.fullscreenElement || document.body).append(host);
    });
    createRoot(mount).render(React.createElement(App, { adapter, onCaptionVisibility: setExtensionCaptionsActive }));
  };

  waitForVideo();
}

async function start() {
  const platform = detectPlatform();
  if (!platform) return;
  const key = 'language_bee_preferences';
  // Listen before reading: a setting changed during startup must not mount stale state.
  let revision = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[key]) return;
    revision++;
    if (siteEnabled(changes[key].oldValue ?? {}, platform) !== siteEnabled(changes[key].newValue ?? {}, platform)) location.reload();
  });
  let data;
  let initialRevision;
  do {
    initialRevision = revision;
    data = await chrome.storage.local.get(key);
  } while (revision !== initialRevision);
  if (!siteEnabled(data[key] ?? {}, platform)) return;
  inject();
  watchPageSessions(window, () => location.href, (previous, current) => {
    window.dispatchEvent(new CustomEvent('language-bee-session-change', { detail: { previous, current } }));
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { void start(); }, { once: true });
else void start();
