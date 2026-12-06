import { describe, expect, it, vi } from 'vitest';
import { LookupSession } from '../src/content/lookup-session';
class Media extends EventTarget {
  paused = false;
  currentTime = 12;
  seeking = false;
  pause() { this.paused = true; }
  async play() { this.paused = false; this.dispatchEvent(new Event('play')); }
}
function setup(paused = false) {
  const media = new Media(); media.paused = paused;
  let current = media;
  const cleared = vi.fn();
  const session = new LookupSession(() => current as unknown as HTMLVideoElement, cleared);
  return { media, session, cleared, replace: () => { current = new Media(); return current; } };
}
describe('temporary lookup pause', () => {
  it('pauses playing media and resumes only on explicit dismissal', () => {
    const {media, session} = setup(); session.open(); expect(media.paused).toBe(true);
    session.dismiss(true); expect(media.paused).toBe(false);
  });
  it('keeps a pre-existing pause when dismissed', () => {
    const {media, session} = setup(true); session.open();session.dismiss(true); expect(media.paused).toBe(true);
  });
  it('retains the original resume intent when another word is selected', () => {
    const {media, session} = setup();session.open();session.open();session.dismiss(true);expect(media.paused).toBe(false);
  });
  it.each(['play','seeking','emptied','ended'])('closes on native %s without later resuming', event => {
    const {media,session,cleared} = setup();session.open();media.dispatchEvent(new Event(event));
    expect(cleared).toHaveBeenCalledOnce();session.dismiss(true);expect(media.paused).toBe(true);
  });
  it('does not resume when seek properties changed before the event', () => {
    const {media,session} = setup();session.open();media.currentTime=40;media.seeking=true;
    session.dismiss(true);expect(media.paused).toBe(true);
  });
  it('never resumes a replacement video or a disposed session', () => {
    const {media,session,replace}=setup();session.open();const other=replace();other.paused=true;
    session.dismiss(true);expect(media.paused).toBe(true);expect(other.paused).toBe(true);
    session.open();session.dispose();session.dismiss(true);expect(other.paused).toBe(true);
  });
});
