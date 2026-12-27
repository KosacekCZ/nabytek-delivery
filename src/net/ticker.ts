/**
 * Calls `tick` about 60 times a second, also while the page is hidden. Browsers stop animation frames and slow
 * down timers in hidden pages, which would freeze the game for everyone when the host looks at another tab.
 */
export function startTicker(tick: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 16)'], { type: 'text/javascript' })), worker = new Worker(url);
    worker.onmessage = tick;
    return () => { worker.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const timer = setInterval(tick, 16);
    return () => clearInterval(timer);
  }
}
