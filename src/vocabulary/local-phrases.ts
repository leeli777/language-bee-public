import { normalizeWord } from '@/shared/words';
import { phraseTokens, selectedPhrase, type PhraseSelection } from './phrases';

export interface LocalPhraseLexicon {
  version: 1;
  phrases: string[];
}

export interface PhraseSuggestion extends PhraseSelection {
  phrase: string;
  canonical: string;
  matchKind: 'exact' | 'inflected';
  source: 'wordnet';
}

export interface PhraseIndex {
  byFirstToken: ReadonlyMap<string, readonly (readonly string[])[]>;
}

const IRREGULAR_BASES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  became: ['become'], began: ['begin'], begun: ['begin'],
  broke: ['break'], broken: ['break'], brought: ['bring'], came: ['come'],
  did: ['do'], done: ['do'], fell: ['fall'], fallen: ['fall'], found: ['find'],
  gave: ['give'], given: ['give'], got: ['get'], gotten: ['get'],
  grew: ['grow'], grown: ['grow'], held: ['hold'], kept: ['keep'], made: ['make'],
  ran: ['run'], saw: ['see'], seen: ['see'], spoke: ['speak'], spoken: ['speak'],
  stood: ['stand'], took: ['take'], taken: ['take'], went: ['go'], gone: ['go'],
  woke: ['wake'], woken: ['wake'], wrote: ['write'], written: ['write']
});

function parseLexicon(value: unknown): LocalPhraseLexicon | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<LocalPhraseLexicon>;
  if (candidate.version !== 1 || !Array.isArray(candidate.phrases)) return null;
  if (!candidate.phrases.every(phrase => {
    if (typeof phrase !== 'string' || phrase !== phrase.toLowerCase()) return false;
    const tokens = phrase.split(' ');
    return tokens.length >= 2 && tokens.length <= 5 && tokens.every(Boolean);
  })) return null;
  return { version: 1, phrases: [...candidate.phrases] };
}

export function buildPhraseIndex(payload: LocalPhraseLexicon): PhraseIndex {
  const mutable = new Map<string, string[][]>();
  for (const phrase of new Set(payload.phrases)) {
    const tokens = phrase.split(' ');
    const first = tokens[0];
    const values = mutable.get(first) ?? [];
    values.push(tokens);
    mutable.set(first, values);
  }
  for (const values of mutable.values()) {
    values.sort((a, b) => b.length - a.length || a.join(' ').localeCompare(b.join(' ')));
  }
  return { byFirstToken: mutable };
}

function verbCandidates(surface: string): string[] {
  const forms = new Set<string>([surface, ...(IRREGULAR_BASES[surface] ?? [])]);
  if (surface.endsWith('ies')) forms.add(surface.slice(0, -3) + 'y');
  if (surface.endsWith('es')) forms.add(surface.slice(0, -2));
  if (surface.endsWith('s')) forms.add(surface.slice(0, -1));
  if (surface.endsWith('ied')) forms.add(surface.slice(0, -3) + 'y');
  if (surface.endsWith('ed')) {
    const stem = surface.slice(0, -2);
    forms.add(stem);
    forms.add(surface.slice(0, -1));
    if (/(.)\1$/.test(stem)) forms.add(stem.slice(0, -1));
  }
  if (surface.endsWith('ing')) {
    const stem = surface.slice(0, -3);
    forms.add(stem);
    forms.add(stem + 'e');
    if (/(.)\1$/.test(stem)) forms.add(stem.slice(0, -1));
  }
  return [...forms].filter(Boolean);
}

export function findPhraseSuggestions(text: string, index: PhraseIndex): PhraseSuggestion[] {
  const surface = phraseTokens(text);
  const normalized = surface.map(normalizeWord);
  const candidates: PhraseSuggestion[] = [];
  const seen = new Set<string>();

  for (let startToken = 0; startToken < normalized.length; startToken++) {
    for (const base of verbCandidates(normalized[startToken])) {
      for (const canonicalTokens of index.byFirstToken.get(base) ?? []) {
        const restMatches = canonicalTokens.slice(1).every(
          (token, offset) => {
            const next = startToken + offset + 1;
            // Only whitespace may separate matched words. Edge punctuation
            // around the whole phrase is fine, but internal punctuation can
            // separate sentences, clauses or speakers within the same cue.
            return normalized[next] === token &&
              /[\p{L}\p{N}]$/u.test(surface[next - 1]) &&
              /^[\p{L}\p{N}]/u.test(surface[next]);
          }
        );
        if (!restMatches) continue;
        const endToken = startToken + canonicalTokens.length - 1;
        const phrase = selectedPhrase(text, startToken, endToken);
        if (!phrase) continue;
        const canonical = canonicalTokens.join(' ');
        const identity = `${startToken}:${endToken}:${canonical}`;
        if (seen.has(identity)) continue;
        seen.add(identity);
        candidates.push({
          phrase,
          canonical,
          startToken,
          endToken,
          matchKind: base === normalized[startToken] ? 'exact' : 'inflected',
          source: 'wordnet'
        });
      }
    }
  }

  candidates.sort((a, b) =>
    a.startToken - b.startToken ||
    (b.endToken - b.startToken) - (a.endToken - a.startToken) ||
    a.canonical.localeCompare(b.canonical)
  );

  const accepted: PhraseSuggestion[] = [];
  let coveredUntil = -1;
  for (const candidate of candidates) {
    if (candidate.startToken <= coveredUntil) continue;
    accepted.push(candidate);
    coveredUntil = candidate.endToken;
    if (accepted.length === 2) break;
  }
  return accepted;
}

export function createLocalPhraseService(
  fetcher: (url: string) => Promise<Response>,
  resolveUrl: () => string
) {
  let loaded: Promise<PhraseIndex | null> | undefined;
  const maxCachedCues = 500;
  const cues = new Map<string, Promise<PhraseSuggestion[]>>();

  const load = () => loaded ??= fetcher(resolveUrl())
    .then(response => response.ok ? response.json() : Promise.reject(new Error('asset unavailable')))
    .then(parseLexicon)
    .then(value => value ? buildPhraseIndex(value) : null)
    .catch(() => null);

  return {
    suggest(text: string): Promise<PhraseSuggestion[]> {
      const cached = cues.get(text);
      if (cached) {
        cues.delete(text);
        cues.set(text, cached);
        return cached;
      }
      const pending = load().then(index => index ? findPhraseSuggestions(text, index) : []);
      cues.set(text, pending);
      if (cues.size > maxCachedCues) cues.delete(cues.keys().next().value!);
      return pending;
    }
  };
}

const defaultService = createLocalPhraseService(
  async url => {
    try {
      const response = await fetch(url);
      console.info(`LanguageBee: Local phrase lexicon response ${response.status}`);
      return response;
    } catch (error) {
      console.warn('LanguageBee: Local phrase lexicon request failed', error);
      throw error;
    }
  },
  () => chrome.runtime.getURL('wordnet/multiword-verbs.json')
);

export const suggestLocalPhrases = (text: string) => defaultService.suggest(text);
