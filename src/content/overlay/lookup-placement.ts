interface Rect { left: number; right: number; top: number; bottom: number; width: number; }

/** Prefer a side for transcript words, then the larger vertical space. Never cover the anchor when space permits. */
export function placeLookup(anchor: Rect, viewport: { width: number; height: number }, height = 300) {
  const margin = 12;
  const gap = 10;
  const width = Math.max(0, Math.min(340, viewport.width - margin * 2));
  const availableHeight = Math.max(0, Math.min(420, viewport.height - margin * 2));
  const cardHeight = Math.min(height, availableHeight);
  if (anchor.left - gap - margin >= width || viewport.width - anchor.right - gap - margin >= width) {
    return {
      left: anchor.left - gap - margin >= width ? anchor.left - gap - width : anchor.right + gap,
      top: Math.max(margin, Math.min(anchor.top, viewport.height - cardHeight - margin)),
      width, maxHeight: availableHeight,
    };
  }
  const above = Math.max(0, anchor.top - gap - margin);
  const below = Math.max(0, viewport.height - anchor.bottom - gap - margin);
  const useAbove = above >= cardHeight || above >= below;
  const maxHeight = Math.min(availableHeight, useAbove ? above : below);
  return {
    left: Math.max(margin, Math.min(anchor.left + anchor.width / 2 - width / 2, viewport.width - width - margin)),
    top: useAbove ? Math.max(margin, anchor.top - gap - Math.min(cardHeight, maxHeight)) : Math.min(viewport.height - margin, anchor.bottom + gap),
    width, maxHeight,
  };
}
