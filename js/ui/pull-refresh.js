/** Downward pulls start only at the active view's top. Horizontal calendar swipes pass through. */
export function wirePullRefresh(root, { canPull, refresh }) {
  const status = document.createElement('span');
  status.className = 'cal-updates-pull'; status.hidden = true;
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  root.append(status);
  let gesture = null, suppressUntil = 0;
  const clear = () => { gesture = null; status.hidden = true; };
  const start = event => {
    clear();
    if (event.touches.length !== 1 || !canPull() || event.target.closest('input,textarea,select,[contenteditable]')) return;
    const touch = event.touches[0];
    gesture = { x: touch.clientX, y: touch.clientY, pulling: false, distance: 0 };
  };
  const move = event => {
    if (!gesture) return;
    if (event.touches.length !== 1 || !canPull()) { clear(); return; }
    const touch = event.touches[0], x = touch.clientX - gesture.x, y = touch.clientY - gesture.y;
    if (!gesture.pulling) {
      if (Math.abs(x) > 10 && Math.abs(x) >= Math.abs(y) || y < -10) { clear(); return; }
      if (y < 12 || y <= Math.abs(x) * 1.25) return;
      gesture.pulling = true;
    }
    if (event.cancelable) event.preventDefault();
    gesture.distance = Math.max(0, y);
    const ready = gesture.distance >= 64;
    status.hidden = false;
    const label = ready ? 'Release to refresh' : 'Pull to refresh';
    if (status.textContent !== label) status.textContent = label;
    status.classList.toggle('is-ready', ready);
  };
  const end = () => {
    const pull = gesture; gesture = null;
    if (pull?.pulling) suppressUntil = performance.now() + 500;
    if (pull?.pulling && pull.distance >= 64 && canPull()) {
      status.textContent = 'Refreshing…';
      if (refresh() === false) status.hidden = true;
    } else status.hidden = true;
  };
  const click = event => {
    if (performance.now() < suppressUntil) { event.preventDefault(); event.stopPropagation(); }
  };
  root.addEventListener('touchstart', start, { passive: true });
  root.addEventListener('touchmove', move, { passive: false });
  root.addEventListener('touchend', end, { passive: true });
  root.addEventListener('touchcancel', clear, { passive: true });
  root.addEventListener('click', click, true);
  return () => {
    clear(); status.remove();
    root.removeEventListener('touchstart', start); root.removeEventListener('touchmove', move);
    root.removeEventListener('touchend', end); root.removeEventListener('touchcancel', clear);
    root.removeEventListener('click', click, true);
  };
}
