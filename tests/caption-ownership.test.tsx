// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useCaptionOwnership } from '../src/content/overlay/useCaptionOwnership';

it('keeps complete Netflix captions hidden across cue gaps but releases on session, failure and disable', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); const root = createRoot(host);
  const onChange = vi.fn();
  let props = { netflix: true, scope: 'one', enabled: true, rendered: false, complete: true, practicing: false, onChange };
  function Probe() { useCaptionOwnership(props); return null; }
  const update = async (next: Partial<typeof props>, expected: boolean) => {
    props = { ...props, ...next };
    await act(async () => root.render(<Probe />));
    expect(onChange).toHaveBeenLastCalledWith(expected);
  };
  try {
    await update({}, false);
    await update({ rendered: true }, true);
    await update({ rendered: false }, true);
    await update({ rendered: true }, true);
    await update({ scope: 'two' }, false);
    await update({ rendered: false }, false);
    await update({ rendered: true }, true);
    await update({ enabled: false }, false);
    await update({ enabled: true, rendered: false }, false);
    await update({ rendered: true }, true);
    await update({ complete: false, rendered: false }, false);
    await update({ netflix: false, rendered: true }, true);
    await update({ rendered: false }, false);
  } finally {
    await act(async () => root.unmount());
    expect(onChange).toHaveBeenLastCalledWith(false);
    vi.unstubAllGlobals();
  }
});
