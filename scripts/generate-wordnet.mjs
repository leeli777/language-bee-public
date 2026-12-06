import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import wordnet from 'wordnet-db';

const outputDirectory = new URL('../public/wordnet/', import.meta.url);
const parts = [
  ['noun', 'noun'], ['verb', 'verb'], ['adj', 'adjective'], ['adv', 'adverb']
];
const entries = new Map();
const SLOT_TOKENS = new Set(["one's", 'oneself', 'someone', 'somebody', 'something']);

for (const [file, partOfSpeech] of parts) {
  const synsets = new Map();
  const data = await readFile(join(wordnet.path, `data.${file}`), 'utf8');
  for (const line of data.split('\n')) {
    if (!/^\d{8}\s/.test(line)) continue;
    const separator = line.indexOf('|');
    if (separator < 0) continue;
    const gloss = line.slice(separator + 1).trim();
    const definition = gloss.split(/;\s*"/)[0].trim();
    if (!definition) continue;
    synsets.set(line.slice(0, 8), { definition, examples: [...gloss.matchAll(/"([^"\n]+)"/g)].map(match => match[1]).slice(0, 2) });
  }

  const index = await readFile(join(wordnet.path, `index.${file}`), 'utf8');
  for (const line of index.split('\n')) {
    if (!/^[a-z][a-z_' -]*\s/.test(line)) continue;
    const fields = line.trim().split(/\s+/);
    const word = fields[0].replaceAll('_', ' ');
    const synsetCount = Number(fields[2]);
    const pointerCount = Number(fields[3]);
    const offsets = fields.slice(6 + pointerCount, 6 + pointerCount + synsetCount);
    if (!offsets.length) continue;

    const record = entries.get(word) ?? { partOfSpeech, definitions: [], examples: [] };
    for (const offset of offsets) {
      const sense = synsets.get(offset);
      if (!sense) continue;
      const { definition, examples } = sense;
      if (record.examples.length < 2) record.examples.push(...examples.slice(0, 2 - record.examples.length));
      if (record.definitions.length < 4 && !record.definitions.includes(definition)) {
        record.definitions.push(definition);
      }
      if (record.definitions.length >= 4) break;
    }
    if (record.definitions.length) entries.set(word, record);
  }
}

const verbIndex = await readFile(join(wordnet.path, 'index.verb'), 'utf8');
const multiwordVerbs = new Set();
for (const line of verbIndex.split('\n')) {
  if (!/^[a-z]/.test(line)) continue;
  const lemma = line.trim().split(/\s+/, 1)[0];
  if (!lemma.includes('_')) continue;
  const phrase = lemma.replaceAll('_', ' ').toLowerCase();
  const tokens = phrase.split(' ');
  if (tokens.length < 2 || tokens.length > 5) continue;
  if (tokens.some(token => SLOT_TOKENS.has(token))) continue;
  multiwordVerbs.add(phrase);
}
const phraseLexicon = {
  version: 1,
  phrases: [...multiwordVerbs].sort()
};

const chunks = Object.fromEntries('abcdefghijklmnopqrstuvwxyz'.split('').map(letter => [letter, {}]));
for (const [word, record] of entries) {
  const letter = word[0];
  chunks[letter][word] = [record.partOfSpeech, record.definitions, record.examples];
}
await mkdir(outputDirectory, { recursive: true });
for (const [letter, chunk] of Object.entries(chunks)) {
  await writeFile(new URL(`${letter}.json`, outputDirectory), JSON.stringify(chunk));
}
await writeFile(
  new URL('multiword-verbs.json', outputDirectory),
  JSON.stringify(phraseLexicon)
);
console.log(`Generated ${entries.size} WordNet word/phrase entries in 26 chunks and ${phraseLexicon.phrases.length} multi-word verbs.`);
