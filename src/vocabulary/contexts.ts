import type { VocabContext, VocabularyEntry } from '@/shared/types';
/** Keep the selected study context stable when the bounded history rolls forward. */
export function addContext(existing: Pick<VocabularyEntry, 'contexts' | 'preferredContext'> | undefined, context: VocabContext) {
  const contexts = [...(existing?.contexts ?? [])];
  let preferredContext = existing?.preferredContext;
  if (contexts.some(item => item.url === context.url && Math.abs(item.timestamp - context.timestamp) < .25)) return { contexts, preferredContext };
  if (contexts.length >= 20) {
    const removeAt = preferredContext === 0 ? 1 : 0;
    contexts.splice(removeAt, 1);
    if (preferredContext !== undefined && preferredContext > removeAt) preferredContext--;
  }
  contexts.push({ ...context, previousCue: context.previousCue ? { ...context.previousCue } : undefined, nextCue: context.nextCue ? { ...context.nextCue } : undefined });
  return { contexts, preferredContext };
}
