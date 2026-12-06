export function buildCustomDictionaryUrl(template: string, word: string) {
  if (!template || !template.includes('{word}')) return '';
  const candidate = template.replaceAll('{word}', encodeURIComponent(word));
  try {
    const url = new URL(candidate);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}
