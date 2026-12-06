import { useLayoutEffect, useRef } from 'react';

/** A complete Netflix track owns its silent gaps too, once replacement renders. */
export function useCaptionOwnership({ netflix, scope, enabled, rendered, complete, practicing, onChange }: {
  netflix: boolean; scope: string; enabled: boolean; rendered: boolean;
  complete: boolean; practicing: boolean; onChange?: (active: boolean) => void;
}) {
  const owned = useRef(false);
  const previousScope = useRef(scope);
  useLayoutEffect(() => {
    const changed = previousScope.current !== scope;
    previousScope.current = scope;
    if (changed || !enabled || !complete || !netflix) owned.current = false;
    // A scope change may still carry the previous render's visibility report.
    if (!changed && enabled && netflix && complete && rendered) owned.current = true;
    onChange?.(enabled && (owned.current || (!changed && rendered) || practicing));
  }, [netflix, scope, enabled, rendered, complete, practicing, onChange]);
  useLayoutEffect(() => () => onChange?.(false), [onChange]);
}
