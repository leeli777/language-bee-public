export function shouldUseSecondaryFallback(
  primaryLanguage: string | null,
  secondaryLanguage: string | null,
  fetchedCueCount: number
) {
  return Boolean(
    primaryLanguage &&
    secondaryLanguage &&
    primaryLanguage !== secondaryLanguage &&
    fetchedCueCount === 0
  );
}
