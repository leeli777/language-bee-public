import { lookupFunctionWord } from './function-words';
import { STUDY_EXAMPLES, STUDY_DEFINITIONS } from './study-examples';
import { completeExamples } from './study-quality';
import type { DictionaryEntry } from '@/shared/types';

type LocalRecord = [partOfSpeech: string, definitions: string[], examples?: string[]];
type LocalChunk = Record<string, LocalRecord>;

const chunks = new Map<string, Promise<LocalChunk>>();

function candidates(word: string): string[] {
  const forms = [word];
  if (word.endsWith('ies')) forms.push(word.slice(0, -3) + 'y');
  if (word.endsWith('es')) forms.push(word.slice(0, -2));
  if (word.endsWith('s')) forms.push(word.slice(0, -1));
  if (word.endsWith('ied')) forms.push(word.slice(0, -3) + 'y');
  if (word.endsWith('ed')) {
    const stem = word.slice(0, -2);
    forms.push(stem, word.slice(0, -1));
    if (/(.)\1$/.test(stem)) forms.push(stem.slice(0, -1));
  }
  if (word.endsWith('ing')) {
    const stem = word.slice(0, -3);
    forms.push(stem, stem + 'e');
    if (/(.)\1$/.test(stem)) forms.push(stem.slice(0, -1));
  }
  if (word.endsWith('er')) forms.push(word.slice(0, -2), word.slice(0, -1));
  if (word.endsWith('est')) forms.push(word.slice(0, -3), word.slice(0, -2));
  return [...new Set(forms)];
}

async function loadChunk(letter: string): Promise<LocalChunk> {
  let pending = chunks.get(letter);
  if (!pending) {
    pending = fetch(chrome.runtime.getURL(`wordnet/${letter}.json`))
      .then(response => {
        if (!response.ok) throw new Error(`WordNet chunk ${letter} unavailable`);
        return response.json() as Promise<LocalChunk>;
      });
    chunks.set(letter, pending);
    pending.catch(() => chunks.delete(letter));
  }
  return pending;
}

export async function lookupLocalWord(word: string): Promise<DictionaryEntry | null> {
  const common = lookupFunctionWord(word);
  if (common) return common;
  const clean = word.toLowerCase().replace(/[^a-z' -]/g, '').trim().replace(/\s+/g, ' ');
  if (!/^[a-z]/.test(clean)) return null;

  const words = clean.split(' ');
  const irregular: Record<string, string> = { made: 'make', took: 'take', taken: 'take', got: 'get', went: 'go', gone: 'go', came: 'come', brought: 'bring', found: 'find', gave: 'give', given: 'give', put: 'put', kept: 'keep', ran: 'run', broke: 'break', broken: 'break' };
  const forms = words.length > 1 ? [clean, ...[irregular[words[0]], ...candidates(words[0])].filter(Boolean).map(first => [first, ...words.slice(1)].join(' '))] : candidates(clean);
  for (const form of forms) {
    const chunk = await loadChunk(form[0]);
    const record = chunk[form];
    if (record?.[1]?.length) {
      return {
        word: clean,
        language: 'en',
        partOfSpeech: record[0],
        definitions: STUDY_DEFINITIONS[form] ?? record[1],
        examples: STUDY_EXAMPLES[form] ?? completeExamples(record[2]),
        exampleSource: STUDY_EXAMPLES[form] ? 'Language Bee · 内置学习例句' : completeExamples(record[2]).length ? 'Princeton WordNet' : undefined,
        definitionSource: STUDY_DEFINITIONS[form] ? 'Language Bee · 常用释义' : 'Princeton WordNet'
      };
    }
  }
  return null;
}
