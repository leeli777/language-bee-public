export function extensionContextActive(): boolean {
  return Boolean(globalThis.chrome?.runtime?.id);
}

export function isExtensionContextInvalidated(error: unknown): boolean {
  return error instanceof Error && /^Extension context invalidated\.?$/.test(error.message);
}

export function withExtensionContext<T>(operation: () => T): T | undefined {
  if (!extensionContextActive()) return;
  try {
    return operation();
  } catch (error) {
    if (!isExtensionContextInvalidated(error)) throw error;
  }
}

export function watchLocalStorage(listener: Parameters<typeof chrome.storage.onChanged.addListener>[0]): () => void {
  withExtensionContext(() => chrome.storage.onChanged.addListener(listener));
  return () => { withExtensionContext(() => chrome.storage.onChanged.removeListener(listener)); };
}
