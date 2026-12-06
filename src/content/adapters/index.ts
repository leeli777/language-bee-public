import { YouTubeAdapter } from './youtube';
import { NetflixAdapter } from './netflix';
import type { Platform, SubtitleAdapter } from '@/shared/types';

export function detectPlatform(): Platform | null {
  const host = location.hostname;
  if (host.includes('youtube.com')) return 'youtube';
  if (host.includes('netflix.com')) return 'netflix';
  return null;
}
export function createAdapter(): SubtitleAdapter | null {
  const platform = detectPlatform();
  if (platform === 'youtube') return new YouTubeAdapter();
  if (platform === 'netflix') return new NetflixAdapter();
  return null;
}
