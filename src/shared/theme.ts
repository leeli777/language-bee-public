export const THEMES = [
  { id: 'honey', name: '蜂蜜夜读', description: '深色与琥珀色，适合夜间观看。' },
  { id: 'paper', name: '纸张日光', description: '暖白底，适合白天阅读与整理。' },
  { id: 'forest', name: '森林静读', description: '深绿色，安静的替代配色。' }
] as const;
export type Theme = typeof THEMES[number]['id'];
export function isTheme(value: unknown): value is Theme { return THEMES.some(theme => theme.id === value); }
export function applyTheme(element: HTMLElement, theme: Theme) { element.dataset.lbTheme = isTheme(theme) ? theme : 'honey'; }
