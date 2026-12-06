import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CueListeningPanel } from '../src/content/overlay/CueListeningPanel';
import type { ListeningState } from '../src/content/cue-listening-controller';

const state: ListeningState = {
  phase: 'ready', cue: { id: 'cue', startTime: 1, endTime: 3, text: 'Secret listening answer.', translatedText: '秘密答案' },
  repetitions: 3, pauseSeconds: 1, completed: 0, revealed: false, error: null
};
function render(patch: Partial<ListeningState> = {}) {
  return renderToStaticMarkup(<CueListeningPanel state={{ ...state, ...patch }}
    onStart={() => undefined} onStop={() => undefined} onClose={() => undefined}
    onConfigure={() => undefined} onToggleReveal={() => undefined} />);
}

describe('cue listening panel', () => {
  it('keeps unrevealed English and translation out of all markup', () => {
    const html = render();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="单句精听"');
    expect(html).not.toContain('Secret listening answer.');
    expect(html).not.toContain('秘密答案');
    expect(html).toContain('显示英文');
    expect(html).toMatch(/<button[^>]*>开始<\/button>/);
  });

  it('reveals only the selected English after the learner asks', () => {
    const html = render({ revealed: true });
    expect(html).toContain('Secret listening answer.');
    expect(html).not.toContain('秘密答案');
    expect(html).toContain('隐藏英文');
  });

  it.each(['seeking', 'playing', 'waiting'] as const)('offers Stop and locks configuration during %s', phase => {
    const html = render({ phase, completed: 1 });
    expect(html).toMatch(/<button[^>]*>停止<\/button>/);
    expect(html).not.toMatch(/>开始<\/button>/);
    expect(html.match(/<select[^>]*disabled=""/g)).toHaveLength(2);
    expect(html).toMatch(/role="status"[^>]*>.*1 \/ 3/);
  });

  it('labels configuration and exposes the allowed ranges', () => {
    const html = render();
    expect(html).toContain('重复次数');
    expect(html).toContain('重复间隔');
    expect(html).toContain('value="3" selected=""');
    expect(html).toContain('value="1" selected=""');
    expect(html).toContain('value="0"');
    expect(html).toContain('value="5"');
    expect(html).not.toContain('value="6"');
    expect(html).toContain('aria-label="关闭精听"');
  });

  it('announces errors and lets an eligible cue retry', () => {
    const html = render({ phase: 'error', error: 'Playback was blocked. Try Start again.' });
    expect(html).toContain('role="alert"');
    expect(html).toContain('Playback was blocked. Try Start again.');
    expect(html).toMatch(/<button[^>]*>开始<\/button>/);
  });

  it('prevents starting an absent or still-open cue', () => {
    expect(render({ cue: null })).toMatch(/<button[^>]*disabled=""[^>]*>开始<\/button>/);
    const html = render({ cue: { ...state.cue!, endTimeEstimated: true } });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>开始<\/button>/);
    expect(html).toContain('请等这句字幕结束');
  });
});
