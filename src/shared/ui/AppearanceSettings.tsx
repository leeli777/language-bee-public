import { THEMES, type Theme } from '../theme';
export function AppearanceSettings({ value, onChange, disabled = false }: { value: Theme; onChange: (theme: Theme) => void; disabled?: boolean }) {
  return <fieldset className="appearance"><legend>外观</legend><p className="note">词库、复习、弹窗与查词面板共用皮肤；视频字幕保持高对比。</p><div className="theme-choices">{THEMES.map(theme => <button key={theme.id} type="button" data-theme-choice={theme.id} aria-pressed={theme.id === value} disabled={disabled} onClick={() => onChange(theme.id)}><span className={'theme-dot ' + theme.id} aria-hidden="true" />{theme.name}<small>{theme.description}</small></button>)}</div></fieldset>;
}
