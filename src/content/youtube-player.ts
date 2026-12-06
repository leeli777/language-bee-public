import controlStyles from './overlay/youtube-control.css?inline';

export interface PlayerRect { left: number; top: number; width: number; height: number; }
export interface YouTubeLayout {
  player: PlayerRect;
  visible: boolean;
  clipTop: number;
  controlsClearance: number;
  panel: PlayerRect;
  control: ShadowRoot | null;
}

/** The only module that depends on YouTube's player/control DOM. No caption interception. */
export function watchYouTubePlayer(getVideo: () => HTMLVideoElement | null, changed: (layout: YouTubeLayout | null) => void) {
  let player: HTMLElement | null = null;
  let frame = 0;
  let stopped = false;
  let previous = '';
  const controlHost = document.createElement('span');
  controlHost.className = 'ytp-button language-bee-control';
  controlHost.style.cssText = 'display:inline-flex;flex:0 0 40px;width:40px;height:100%;vertical-align:top;';
  const control = controlHost.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = controlStyles;
  control.append(style);

  const schedule = () => { if (!stopped && !frame) frame = requestAnimationFrame(update); };
  const resize = new ResizeObserver(schedule);
  const attributes = new MutationObserver(schedule);
  function update() {
    frame = 0;
    const next = getVideo()?.closest<HTMLElement>('.html5-video-player') ?? null;
    if (next !== player) {
      resize.disconnect(); attributes.disconnect();
      player = next;
      if (player) {
        resize.observe(player);
        attributes.observe(player, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      }
    }
    // The player can replace its controls during navigation. Move our own host only.
    const controls = player?.querySelector('.ytp-left-controls');
    if (controls && controlHost.parentElement !== controls) controls.append(controlHost);
    if (!controls) controlHost.remove();
    if (!player) {
      if (previous !== 'none') { previous = 'none'; changed(null); }
      return;
    }
    const rect = player.getBoundingClientRect();
    const header = document.fullscreenElement ? 0 : Math.max(0, document.querySelector('ytd-masthead')?.getBoundingClientRect().bottom ?? 0);
    const visibleTop = Math.max(rect.top, header, 0);
    const visibleBottom = Math.min(rect.bottom, innerHeight);
    const chrome = player.querySelector('.ytp-chrome-bottom')?.getBoundingClientRect();
    // Reserve controls even when hidden: captions do not jump on mouse movement.
    const controlsClearance = Math.max(64, chrome?.height ? rect.bottom - chrome.top + 8 : 0);
    const sideSpace = innerWidth - rect.right - 24;
    const width = Math.max(0, Math.min(400, sideSpace >= 320 ? sideSpace : innerWidth - 24));
    const top = Math.max(12, Math.min(Math.max(header + 12, rect.top), innerHeight - 240));
    const panel = { left: sideSpace >= 320 ? rect.right + 12 : innerWidth - width - 12, top, width, height: Math.max(0, innerHeight - top - 12) };
    const values = {
      player: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      visible: rect.width > 0 && visibleBottom - visibleTop > controlsClearance + 24 && rect.right > 0 && rect.left < innerWidth && getComputedStyle(player).visibility !== 'hidden',
      clipTop: Math.max(0, visibleTop - rect.top), controlsClearance, panel,
    };
    const key = JSON.stringify([values, !!controls]);
    if (key !== previous) { previous = key; changed({ ...values, control: controls ? control : null }); }
  }
  const structure = new MutationObserver(schedule);
  structure.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('scroll', schedule, true);
  document.addEventListener('fullscreenchange', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('yt-navigate-finish', schedule);
  schedule();
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    structure.disconnect(); resize.disconnect(); attributes.disconnect();
    document.removeEventListener('scroll', schedule, true);
    document.removeEventListener('fullscreenchange', schedule);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('yt-navigate-finish', schedule);
    controlHost.remove();
  };
}
