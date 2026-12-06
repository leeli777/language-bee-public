import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SubtitleOverlay } from '../src/content/overlay/SubtitleOverlay';
import { TranscriptPanel } from '../src/content/overlay/TranscriptPanel';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
import type { SubtitleController } from '../src/content/subtitle-controller';
const cue = { id:'a',startTime:10,endTime:12,text:'Hidden answer phrase.' };

describe('practice hides normal subtitle surfaces', () => {
  it('omits English, translation and phrase entry points without removing the overlay component', () => {
    const html=renderToStaticMarkup(<SubtitleOverlay primary={cue} secondary={{...cue,text:'隐藏翻译'}}
      prefs={DEFAULT_PREFERENCES} platform="youtube" currentTime={()=>10} neighbors={()=>({})}
      hiddenForPractice />);
    expect(html).not.toContain('Hidden'); expect(html).not.toContain('隐藏翻译');
    expect(html).not.toContain('Select phrase'); expect(html).not.toContain('Suggested phrase');
  });
  it('disables transcript opening while practice is selected', () => {
    const html=renderToStaticMarkup(<TranscriptPanel controller={{} as SubtitleController} platform="youtube"
      prefs={DEFAULT_PREFERENCES} onLookup={()=>{}} onSelectPhrase={()=>{}} practiceOpen onPractice={()=>{}} />);
    expect(html).toContain('disabled'); expect(html).not.toContain('<aside');
  });
});
