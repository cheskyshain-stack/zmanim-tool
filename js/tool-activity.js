/** Prepared tools may fetch their contents, but become viewed only when revealed. */
export function toolPageIsActive() {
  if (typeof window === 'undefined') return true;
  const frame = window.frameElement;
  return !frame?.classList.contains('luach-tool-frame') || frame.dataset.toolActive !== 'false';
}
