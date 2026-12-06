const ID = 'language-bee-hide-native-captions';
/** Native captions remain available until an actual replacement cue is visible. */
export function setExtensionCaptionsActive(active: boolean) {
  if (active && !document.getElementById(ID)) {
    const style = document.createElement('style'); style.id = ID;
    style.textContent = `
      html[data-language-bee-captions] .html5-video-player .ytp-caption-window-container,
      html[data-language-bee-captions] .watch-video .player-timedtext,
      html[data-language-bee-captions] .watch-video .player-timedtext-text-container { opacity: 0 !important; pointer-events: none !important; }
      html[data-language-bee-captions][data-language-bee-practice] .html5-video-player .ytp-caption-window-container,
      html[data-language-bee-captions][data-language-bee-practice] .watch-video .player-timedtext,
      html[data-language-bee-captions][data-language-bee-practice] .watch-video .player-timedtext-text-container { visibility: hidden !important; }`;
    document.documentElement.append(style);
  }
  document.documentElement.toggleAttribute('data-language-bee-captions', active);
}
