export function sessionKey(href: string): string {
  const url = new URL(href);
  if (url.hostname.endsWith('youtube.com')) return 'youtube:' + (url.searchParams.get('v') || url.pathname);
  if (url.hostname.endsWith('netflix.com')) return 'netflix:' + (url.pathname.match(/\/watch\/(\d+)/)?.[1] || url.pathname);
  return href;
}

/** Events give immediate YouTube/back navigation; a bounded poll covers silent SPA history changes. */
export function watchSessions(target: EventTarget, href: () => string, changed: (previous: string, current: string) => void): () => void {
  let last = sessionKey(href());
  const check = () => {
    const next = sessionKey(href());
    if (next === last) return;
    const previous = last;
    last = next;
    changed(previous, next);
  };
  target.addEventListener('yt-navigate-finish', check);
  target.addEventListener('popstate', check);
  const timer = setInterval(check, 500);
  return () => {
    clearInterval(timer);
    target.removeEventListener('yt-navigate-finish', check);
    target.removeEventListener('popstate', check);
  };
}

/** Resume polling after BFCache restoration without accumulating timers. */
export function watchPageSessions(target: EventTarget, href: () => string, changed: (previous: string, current: string) => void): () => void {
  let stop: (() => void) | undefined = watchSessions(target, href, changed);
  const hide = () => { stop?.(); stop = undefined; };
  const show = () => { if (!stop) stop = watchSessions(target, href, changed); };
  target.addEventListener('pagehide', hide);
  target.addEventListener('pageshow', show);
  return () => {
    hide();
    target.removeEventListener('pagehide', hide);
    target.removeEventListener('pageshow', show);
  };
}
