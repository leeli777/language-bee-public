import type { VocabularyMark } from '@/shared/messages';
import { normalizeWord, stripWordEdges } from '@/shared/words';
import { shouldHighlightLikelyUnknown, type VocabularyProfile } from '@/vocabulary/assessment';

export type VocabularyMarks = Readonly<Record<string, VocabularyMark>>;
export const EMPTY_MARKS: VocabularyMarks = {};

export function wordMarkStatus(item: VocabularyMark | undefined) {
  if (!item || (item.marked === false && item.status !== 'mastered')) return undefined;
  return item.status;
}

export function wordHighlight(token: string, index: number, marks: VocabularyMarks, profile?: VocabularyProfile) {
  const word = stripWordEdges(token);
  const status = wordMarkStatus(marks[normalizeWord(word)]);
  if (status === 'learning') {
    return { className: 'lb-word lb-word-marked', title: '已标为生词 · 右键取消标记' };
  }
  if (profile && shouldHighlightLikelyUnknown({ word, displayWord: token, tokenIndex: index * 2, profile, savedStatus: status })) {
    return { className: 'lb-word lb-word-likely', title: '可能不熟悉 · 右键收藏' };
  }
  return { className: 'lb-word', title: '点击查词 · 右键标为生词' };
}
