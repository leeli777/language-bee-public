import { expect, it } from 'vitest';
import { parseYouTubeNativeTranscript } from '../src/content/youtube-native-transcript';

const panelId = 'PAmodern_transcript_view';
function panel(videoIds = ['current', 'current'], targetId = panelId) {
  const marker = (videoId: string, startTimeSeconds: number, simpleText: string) => ({
    macroMarkersPanelItemViewModel: {
      panelId,
      onTap: { innertubeCommand: { watchEndpoint: { videoId, startTimeSeconds } } },
      item: { timelineItemViewModel: { contentItems: [{ transcriptSegmentViewModel: { simpleText } }] } },
    },
  });
  const contents = [marker(videoIds[0], 2, 'First line\nSecond line'), marker(videoIds[1], 7, 'Later line')];
  const sectionListRenderer = { targetId, contents: [{ itemSectionRenderer: { contents } }] };
  return {
    content: { engagementPanelSectionListRenderer: { content: { sectionListRenderer } } },
    frameworkUpdates: { entityBatchUpdate: { mutations: [{
      payload: { timedMarkersListSyncEntity: { timedListData: { sections: [{
        timedSyncDataList: [{ videoTimeMs: '2000', endTimeMs: '6100' }],
      }] } } },
    }] } },
  };
}

it('keeps transcript order, line breaks and bounded ownership for reading and lookup', () => {
  const cues = parseYouTubeNativeTranscript(panel(), 'current');
  expect(cues.map(({ startTime, endTime, text, endTimeEstimated, sourceSession }) => [
    startTime, endTime, text, endTimeEstimated, sourceSession,
  ])).toEqual([
    [2, 6.1, 'First line\nSecond line', true, 'youtube:current'],
    [7, 8, 'Later line', true, 'youtube:current'],
  ]);
});

it('discards other panel types, mixed video payloads and invalid data', () => {
  expect(parseYouTubeNativeTranscript(panel(['current', 'another']), 'current')).toEqual([]);
  expect(parseYouTubeNativeTranscript(panel(['another', 'another']), 'current')).toEqual([]);
  expect(parseYouTubeNativeTranscript(panel(undefined, 'another-panel'), 'current')).toEqual([]);
  expect(parseYouTubeNativeTranscript({ content: [] }, 'current')).toEqual([]);
});
