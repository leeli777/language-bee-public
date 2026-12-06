export function stripWordEdges(raw: string) {
  return String(raw || '')
    .replaceAll('’', "'")
    .replace(/^[^\p{L}]+|[^\p{L}'-]+$/gu, '')
    .trim();
}

export function normalizeWord(raw: string) {
  return stripWordEdges(raw).toLowerCase();
}
