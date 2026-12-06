import type { SubtitleCue } from '@/shared/types';
import { sessionKey } from './session-watch';
/** A click can precede the SPA navigation event; never save an old cue under the new URL. */
export function cueBelongsToPage(cue: SubtitleCue, href = location.href) {
  return !cue.sourceSession || cue.sourceSession === sessionKey(href);
}
