import { normalizePreferences, PREFERENCES_KEY } from '@/shared/preferences';
import type { UserPreferences } from '@/shared/types';
interface Store { get(key: string): Promise<Record<string, unknown>>; set(value: Record<string, unknown>): Promise<void>; }
export function createPreferencesStore(storage: Store, changed: (previous: UserPreferences, next: UserPreferences) => void = () => {}) {
  let pending: Promise<unknown> = Promise.resolve();
  const read = async () => normalizePreferences((await storage.get(PREFERENCES_KEY))[PREFERENCES_KEY]);
  return {
    async get() { await pending; return read(); },
    set(patch: Partial<UserPreferences>): Promise<UserPreferences> {
      // Patch the latest persisted object inside the queue, so independent controls cannot lose each other's changes.
      const write = pending.then(async () => {
        const previous = await read();
        const next = normalizePreferences({ ...previous, ...patch });
        changed(previous, next);
        await storage.set({ [PREFERENCES_KEY]: next });
        return next;
      });
      pending = write.catch(() => {});
      return write;
    }
  };
}
