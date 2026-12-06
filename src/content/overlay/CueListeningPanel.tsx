import { useEffect, useRef } from 'react';
import type { ListeningState } from '../cue-listening-controller';

interface CueListeningPanelProps {
  state: ListeningState;
  onStart: () => void;
  onStop: () => void;
  onClose: () => void;
  onConfigure: (repetitions: number, pauseSeconds: number) => void;
  onToggleReveal: () => void;
}

export function CueListeningPanel({ state, onStart, onStop, onClose, onConfigure, onToggleReveal }: CueListeningPanelProps) {
  const actionRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const busy = state.phase === 'seeking' || state.phase === 'playing' || state.phase === 'waiting';
  const available = Boolean(state.cue && !state.cue.endTimeEstimated);
  useEffect(() => {
    const action = actionRef.current;
    if (action && !action.disabled) action.focus();
    else closeRef.current?.focus();
  }, []);
  const phaseLabel = {
    idle: '请选择句子', ready: '就绪', seeking: '正在准备播放', playing: '播放中',
    waiting: '重复间暂停', finished: '已完成', error: '已停止'
  }[state.phase];

  return <section className="lb-listening" role="dialog" aria-label="单句精听"
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    }}>
    <button type="button" className="lb-listening-close" ref={closeRef}
      aria-label="关闭精听" onClick={onClose}>×</button>
    <strong className="lb-listening-title">单句精听</strong>
    <div className="lb-listening-settings">
      <label>重复次数
        <select value={state.repetitions} disabled={busy}
          onChange={event => onConfigure(Number(event.target.value), state.pauseSeconds)}>
          {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label>重复间隔
        <select value={state.pauseSeconds} disabled={busy}
          onChange={event => onConfigure(state.repetitions, Number(event.target.value))}>
          {[0, 1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value} 秒</option>)}
        </select>
      </label>
    </div>
    {!state.cue && <p className="lb-listening-hint">请在逐字稿中选择一句英文字幕。</p>}
    {state.cue?.endTimeEstimated && <p className="lb-listening-hint">请等这句字幕结束后，再在逐字稿中选择。</p>}
    <p className="lb-listening-progress" role="status" aria-live="polite">{phaseLabel} · {state.completed} / {state.repetitions}</p>
    {state.error && <p className="lb-listening-error" role="alert">{state.error}</p>}
    <div className="lb-listening-actions">
      <button type="button" ref={actionRef} disabled={!busy && !available} onClick={busy ? onStop : onStart}>{busy ? '停止' : '开始'}</button>
      <button type="button" disabled={!state.cue} aria-pressed={state.revealed} onClick={onToggleReveal}>{state.revealed ? '隐藏英文' : '显示英文'}</button>
    </div>
    {state.revealed && state.cue && <p className="lb-listening-text" lang="en">{state.cue.text}</p>}
  </section>;
}
