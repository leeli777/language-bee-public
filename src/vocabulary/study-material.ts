import type { VocabularyEntry } from '@/shared/types';
import { preferredContext } from './review-session';
import { completeExamples } from '@/dictionary/study-quality';

export const savedExamples = (item: VocabularyEntry) => item.exampleSource === 'personal' ? item.examples ?? [] : completeExamples(item.examples);

/** Video context is a labelled fallback, never silently stored as a dictionary example. */
export function studyExamples(item: VocabularyEntry): { examples: string[]; source: string } {
  const examples = savedExamples(item).filter(example => example.trim());
  if (examples.length) return { examples, source: item.exampleSource === 'personal' ? '个人编辑' : item.exampleSource ?? '已保存例句' };
  const target = new RegExp(`(?:^|[^a-z])${item.word.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z])`, 'i');
  const contexts = [preferredContext(item), ...item.contexts];
  const original = contexts.find(context => {
    const text = context?.sourceText.trim() ?? '';
    return target.test(text) &&
      text.split(/\s+/).length >= 2 && text.length > item.word.length && /[.!?]["”']?$/.test(text) && !/\.{2,}|…/.test(text);
  });
  return original ? { examples: [original.sourceText], source: '视频原句（非词典例句）' } : { examples: [], source: '' };
}
