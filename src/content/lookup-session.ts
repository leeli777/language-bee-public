/** A lookup borrows a pause; native player actions revoke that ownership. */
export class LookupSession {
  private video: HTMLVideoElement | null = null;
  private resume = false;
  private at = 0;
  private readonly events = ['play', 'seeking', 'emptied', 'ended'];
  constructor(private getVideo: () => HTMLVideoElement | null, private clear: () => void) {}
  private interrupt = () => this.dismiss(false);

  open() {
    const video = this.getVideo();
    if (this.video === video && video) return;
    this.dispose();
    if (!video) return;
    this.video = video;
    this.resume = !video.paused;
    this.at = video.currentTime;
    video.pause();
    this.events.forEach(name => video.addEventListener(name, this.interrupt));
  }

  dismiss(restorePlayback: boolean) {
    const video = this.video;
    const resume = restorePlayback && this.resume && video === this.getVideo() &&
      video?.paused && !video.seeking && Math.abs(video.currentTime - this.at) < 0.15;
    this.dispose();
    this.clear();
    if (resume && video) void video.play().catch(() => { /* Native Play remains available. */ });
  }

  dispose() {
    this.events.forEach(name => this.video?.removeEventListener(name, this.interrupt));
    this.video = null;
    this.resume = false;
  }
}
