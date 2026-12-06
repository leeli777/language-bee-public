/** Conservative: dictionary gloss fragments must not be presented as full example sentences. */
export function completeExamples(examples?: string[]): string[] {
  return (examples ?? []).filter(text => text.trim().split(/\s+/).length >= 2 && /[.!?]["”']?$/.test(text.trim()) && !/\.{2,}|…/.test(text));
}
