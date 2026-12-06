import type { SubtitleCue } from '@/shared/types';

const transcriptPanelId = 'PAmodern_transcript_view';

type Panel = {
  content?: { engagementPanelSectionListRenderer?: { content?: { sectionListRenderer?: {
    targetId?: unknown;
    contents?: Array<{ itemSectionRenderer?: { contents?: Array<{ macroMarkersPanelItemViewModel?: Marker }> } }>;
  } } } };
  frameworkUpdates?: { entityBatchUpdate?: { mutations?: Array<{ payload?: { timedMarkersListSyncEntity?: {
    timedListData?: { sections?: Array<{ timedSyncDataList?: Array<{ videoTimeMs?: string; endTimeMs?: string }> }> };
  } } }> } };
};

type Marker = {
  panelId?: unknown;
  onTap?: { innertubeCommand?: { watchEndpoint?: { videoId?: unknown; startTimeSeconds?: unknown } } };
  item?: { timelineItemViewModel?: { contentItems?: Array<{ transcriptSegmentViewModel?: { simpleText?: unknown } }> } };
};

export function parseYouTubeNativeTranscript(data: unknown, videoId: string): SubtitleCue[] {
  if (!data || typeof data !== 'object') return [];
  const payload = data as Panel;
  const panel = payload.content?.engagementPanelSectionListRenderer?.content?.sectionListRenderer;
  if (panel?.targetId !== transcriptPanelId || !Array.isArray(panel.contents)) return [];

  const ends = new Map<number, number>();
  const mutations = payload.frameworkUpdates?.entityBatchUpdate?.mutations;
  for (const mutation of Array.isArray(mutations) ? mutations : []) {
    const sections = mutation?.payload?.timedMarkersListSyncEntity?.timedListData?.sections;
    for (const section of Array.isArray(sections) ? sections : []) {
      const rows = section?.timedSyncDataList;
      for (const row of Array.isArray(rows) ? rows : []) {
        const start = Number(row?.videoTimeMs) / 1000;
        const end = Number(row?.endTimeMs) / 1000;
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) ends.set(start, end);
      }
    }
  }

  const lines: Array<{ startTime: number; text: string }> = [];
  for (const section of panel.contents) {
    const rows = section?.itemSectionRenderer?.contents;
    for (const row of Array.isArray(rows) ? rows : []) {
      const marker = row?.macroMarkersPanelItemViewModel;
      const watch = marker?.onTap?.innertubeCommand?.watchEndpoint;
      const items = marker?.item?.timelineItemViewModel?.contentItems;
      if (marker?.panelId !== transcriptPanelId || !Array.isArray(items)) continue;
      const text = items.find(part => typeof part?.transcriptSegmentViewModel?.simpleText === 'string')?.transcriptSegmentViewModel?.simpleText;
      if (typeof text !== 'string' || !text.trim()) continue;
      // Mixed or unowned rows can be stale results from a different SPA video.
      if (watch?.videoId !== videoId) return [];
      const startTime = watch.startTimeSeconds;
      if (typeof startTime !== 'number' || !Number.isFinite(startTime) || startTime < 0) continue;
      lines.push({ startTime, text: text.trim() });
    }
  }

  // These are reading segments with rounded start times, so never enable precise listening.
  return lines.map(({ startTime, text }, index) => ({
    id: 'youtube-native-transcript-' + index,
    startTime, text,
    endTime: ends.get(startTime) ?? Math.max(startTime + 1, lines[index + 1]?.startTime ?? 0),
    endTimeEstimated: true,
    sourceSession: 'youtube:' + videoId,
  }));
}
