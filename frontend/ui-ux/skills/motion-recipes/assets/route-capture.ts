// One coordinator for the document. Call from a client navigation event.
// The router owns the request, URL, scroll restoration and focus.
export type RouteMotion = "page" | "next" | "previous" | "quiet";

let cancelCurrent: (() => void) | undefined;

function latch() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/**
 * Start capture only when the matching destination reads beforeCommit.
 * Call arrived after DOM commit, or cancel on redirect/error/unmount.
 * Cancelling the visual effect always lets the router finish.
 */
export function prepareRouteCapture(mode: RouteMotion, timeoutMs = 380) {
  cancelCurrent?.();
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const events = new AbortController();
  const { signal } = events;
  const captured = latch();
  const mounted = latch();
  let queued = false;
  let started = false;
  let timer: number | undefined;
  let transition: ViewTransition | undefined;

  function clear() {
    if (signal.aborted) return;
    events.abort();
    window.clearTimeout(timer);
    captured.release();
    mounted.release();
    if (cancelCurrent !== cancel) return;
    cancelCurrent = undefined;
    if (!started) return;
    delete root.dataset.routeMotion;
    delete root.dataset.routeLive;
    root.style.removeProperty("--route-bar-end");
  }

  function cancel() {
    if (signal.aborted) return;
    transition?.skipTransition();
    clear();
  }

  function capture() {
    if (signal.aborted) return;
    const doc = document as Document & { activeViewTransition?: ViewTransition | null };
    if (!document.startViewTransition || doc.activeViewTransition || document.hidden || reduce.matches) {
      clear();
      return;
    }

    started = true;
    const bar = document.querySelector("[data-route-bar]");
    const bottom = Math.max(0, bar?.getBoundingClientRect().bottom ?? 0);
    root.style.setProperty("--route-bar-end", bottom + "px");
    root.dataset.routeMotion = mode;
    timer = window.setTimeout(cancel, timeoutMs);
    try {
      transition = document.startViewTransition(() => {
        captured.release();
        return mounted.promise;
      });
    } catch {
      clear();
      return;
    }
    void transition.ready.catch(clear);
    void transition.finished.then(clear, clear);
  }

  // React retries can read the same thenable more than once.
  const beforeCommit: PromiseLike<void> = {
    then(resolve, reject) {
      if (!queued && !signal.aborted) {
        queued = true;
        queueMicrotask(capture);
      }
      return captured.promise.then(resolve, reject);
    },
  };

  function arrived() {
    if (signal.aborted) return;
    if (!started) return clear();
    window.clearTimeout(timer);
    root.dataset.routeLive = "";
    mounted.release();
  }

  cancelCurrent = cancel;
  for (const name of ["pointerdown", "touchstart", "wheel", "keydown", "resize", "pagehide", "popstate"]) {
    window.addEventListener(name, cancel, { capture: true, passive: true, signal });
  }
  reduce.addEventListener("change", cancel, { signal });
  document.addEventListener("visibilitychange", cancel, { signal });
  return { beforeCommit, arrived, cancel };
}
