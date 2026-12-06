import { InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import type { SpeechVoice } from '@/shared/local-speech';

export const speechDialect = (voice: SpeechVoice) => voice.startsWith('b') ? 'en-gb' : 'en-us';
type Dialect = ReturnType<typeof speechDialect>;
type Lexicon = Record<string, string | { DEFAULT?: string }>;
interface Decoder {
  bos_id: number;
  eos_id: number;
  start_id: number;
  unknown_id: number;
  max_steps: number;
  graphemes: string;
  phonemes: string;
}

const root = new URL('/kokoro/g2p/', location.href);
async function json<T>(name: string): Promise<T> {
  const response = await fetch(new URL(name, root));
  if (!response.ok) throw new Error('Missing English G2P resource');
  return response.json();
}

const lexicons = new Map<Dialect, Promise<Lexicon[]>>();
let decoder: Promise<[InferenceSession, Decoder]> | undefined;

async function unknownWord(word: string, signal: AbortSignal) {
  decoder ??= Promise.all([
    InferenceSession.create(new URL('ood.onnx', root).href, { executionProviders: ['wasm'] }),
    json<Decoder>('ood.json')
  ]).catch(error => { decoder = undefined; throw error; });
  const [session, config] = await decoder;
  const letters = Array.from(word.slice(0, 62), letter => {
    const id = config.graphemes.indexOf(letter);
    return id >= 4 ? id : config.unknown_id;
  });
  const input = [config.bos_id, ...letters, config.eos_id];
  const ids = [config.start_id];
  for (let step = 1; step < config.max_steps; step++) {
    signal.throwIfAborted();
    const tensor = (values: number[]) => new Tensor('int64', BigInt64Array.from(values, BigInt), [1, values.length]);
    const result = await session.run({ input_ids: tensor(input), decoder_input_ids: tensor(ids) });
    const logits = result[session.outputNames[0]];
    const width = logits.dims.at(-1)!;
    const values = logits.data as Float32Array;
    const offset = values.length - width;
    let best = 0;
    for (let i = 1; i < width; i++) if (values[offset + i] > values[offset + best]) best = i;
    if (best === config.eos_id) break;
    ids.push(best);
  }
  return ids.slice(1).filter(id => id >= 4).map(id => config.phonemes[id]).join('');
}

export async function englishPhones(text: string, dialect: Dialect, signal: AbortSignal) {
  const region = dialect === 'en-gb' ? 'gb' : 'us';
  if (!lexicons.has(dialect)) lexicons.set(dialect, Promise.all([
    json<Lexicon>(region + '_gold.json'), json<Lexicon>(region + '_silver.json')
  ]).catch(error => { lexicons.delete(dialect); throw error; }));
  const dictionaries = await lexicons.get(dialect)!;
  const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const tokens = text.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[0-9]/g, n => ' ' + digits[Number(n)] + ' ')
    .match(/[a-z]+(?:'[a-z]+)*|[;:,.!?—…"()]/gi) ?? [];
  const unknown = new Map<string, string>();
  const phones: string[] = [];
  for (const token of tokens) {
    signal.throwIfAborted();
    if (!/^[a-z]/i.test(token)) { phones.push(token); continue; }
    const word = token.toLowerCase();
    let pronunciation: string | undefined;
    for (const dictionary of dictionaries) {
      const value = Object.hasOwn(dictionary, token) ? dictionary[token] :
        Object.hasOwn(dictionary, word) ? dictionary[word] : undefined;
      pronunciation = typeof value === 'string' ? value : value?.DEFAULT;
      if (pronunciation) break;
    }
    // The shared neural fallback is US-trained. GB dictionary hits retain GB phones.
    if (!pronunciation) {
      if (!unknown.has(word)) unknown.set(word, await unknownWord(word, signal));
      pronunciation = unknown.get(word);
    }
    if (pronunciation) phones.push(pronunciation);
  }
  return phones.join(' ').replace(/ +([;:,.!?…)])/g, '$1');
}
