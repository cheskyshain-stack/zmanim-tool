/** Compose cancellation without requiring the newer AbortSignal.any API. */
export function combineAbortSignals(signals) {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
  const inputs = [...new Set(signals)];
  if (inputs.some(signal => !signal || typeof signal.addEventListener !== 'function')) throw new TypeError('Expected abort signals.');
  const controller = new AbortController(), listeners = [];
  const abort = signal => {
    if (controller.signal.aborted) return;
    controller.abort(signal.reason);
    for (const [input, listener] of listeners) input.removeEventListener('abort', listener);
    listeners.length = 0;
  };
  for (const signal of inputs) {
    if (signal.aborted) { abort(signal); break; }
    const listener = () => abort(signal);
    listeners.push([signal, listener]); signal.addEventListener('abort', listener, {once:true});
  }
  return controller.signal;
}

/** Cancel one consumer's wait, leaving a shared request available to other consumers. */
export function awaitWithSignal(promise, signal) {
  const pending = Promise.resolve(promise);
  if (!signal) return pending;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true; signal.removeEventListener('abort', abort); callback(value);
    };
    const abort = () => finish(reject, signal.reason === undefined ? new DOMException('The request was canceled.', 'AbortError') : signal.reason);
    // Attach both handlers even if already canceled, so a late shared failure is handled.
    pending.then(value => finish(resolve, value), error => finish(reject, error));
    signal.addEventListener('abort', abort, {once:true});
    if (signal.aborted) abort();
  });
}
