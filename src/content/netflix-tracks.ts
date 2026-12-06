export interface NetflixTrack {
  language: string;
  label: string;
  trackId: string;
  type: string;
  active: boolean;
}

export function netflixLanguage(value: string): string {
  try { return Intl.getCanonicalLocales(value)[0] ?? ''; }
  catch { return ''; }
}

export function classifyNetflixTrack(track: Record<string, unknown>): NetflixTrack | undefined {
  const types = [track.trackType, track.rawTrackType, track.kind].map(type => String(type ?? '').toUpperCase());
  if (track.isNoneTrack || track.isForced || track.isForcedNarrative || types.some(type => /FORCED|^(NONE|OFF|DISABLED|CLOSED)$/.test(type))) return;
  const language = netflixLanguage(String(track.bcp47 || track.language || track.locale || ''));
  if (!language || language === 'und' || /^(off|none)$/i.test(String(track.displayName || track.label))) return;
  const type = types.includes('PRIMARY') ? 'PRIMARY' :
    types.some(type => /ASSISTIVE|CAPTIONS|^CC$|SDH/.test(type)) ? 'ASSISTIVE' : types.find(Boolean) || '';
  return {
    language,
    label: String(track.languageDescription || track.displayName || track.label || language),
    trackId: String(track.trackId || track.id || ''),
    type,
    active: track.active === true || track.isSelected === true || track.mode === 'showing'
  };
}

export function compareNetflixTracks(a: NetflixTrack, b: NetflixTrack): number {
  const priority = (track: NetflixTrack) => track.type === 'PRIMARY' ? 0 : track.type === 'ASSISTIVE' ? 2 : 1;
  return Number(b.active) - Number(a.active) || priority(a) - priority(b);
}

export function sameNetflixLanguage(a: string, b: string): boolean {
  return a.split('-')[0] === b.split('-')[0];
}

export function selectNetflixTrack<T extends NetflixTrack>(tracks: Iterable<T>, requested: string): T | undefined {
  const language = netflixLanguage(requested);
  if (!language) return;
  return [...tracks].filter(track => sameNetflixLanguage(track.language, language)).sort((a, b) =>
    compareNetflixTracks(a, b) || Number(b.language === language) - Number(a.language === language) ||
    a.trackId.localeCompare(b.trackId) || a.language.localeCompare(b.language))[0];
}

export function netflixMovieId(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return;
  const root = data as Record<string, any>;
  const ids = [root.movieId, root.viewableId, root.video?.movieId, root.video?.viewableId, root.video?.id,
    root.result?.movieId, root.result?.viewableId, root.result?.video?.movieId, root.result?.video?.id]
    .filter(id => id !== undefined && id !== null).map(String);
  if (ids.length && ids.every(id => id === ids[0] && /^\d+$/.test(id))) return ids[0];
}
