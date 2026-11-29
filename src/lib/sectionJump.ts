// One in-page jump at a time. While it runs the header is pinned open, so the target lands below it
// (scroll-padding-top plus each section's negative scroll-margin-top in globals.css). Once the scroll settles, a late layout shift is corrected.
// Any user input (wheel, touch, key, pointer) or a new jump cancels it, so nobody is pulled back.

export interface JumpHost {
  addEventListener(type: string, listener: () => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, listener: () => void, options?: EventListenerOptions): void;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
  requestAnimationFrame(callback: () => void): number;
  scrollBy(options: ScrollToOptions): void;
}

export interface JumpTarget {
  getBoundingClientRect(): { top: number };
}

export const JUMP_STOP_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
const FIRST_SETTLE_MS = 400;
const IDLE_SETTLE_MS = 160;
const MAX_CORRECTION_PX = 200;

export function createSectionJump(host: JumpHost, setPinned: (pinned: boolean) => void) {
  let stop: (() => void) | null = null;
  let generation = 0;

  const cancel = (): void => {
    stop?.();
  };

  // `padTop` is read when the scroll settles; null means no correction (block 'nearest').
  const start = (target: JumpTarget, padTop: (() => number) | null): void => {
    cancel();
    const mine = ++generation;
    let idle = 0;

    const detach = (): void => {
      host.clearTimeout(idle);
      host.removeEventListener('scroll', onScroll);
      for (const type of JUMP_STOP_EVENTS) host.removeEventListener(type, cancel, { capture: true });
      stop = null;
    };
    const settle = (): void => {
      detach();
      if (padTop) {
        const off = target.getBoundingClientRect().top - padTop();
        // Only a small late shift is corrected; a big gap means the user scrolled away (e.g. Back), so leave it.
        if (Math.abs(off) > 2 && Math.abs(off) <= MAX_CORRECTION_PX) host.scrollBy({ top: off, behavior: 'instant' });
      }
      // Next frame: the correction's own scroll event has gone by while still pinned.
      host.requestAnimationFrame(() => {
        if (generation === mine && !stop) setPinned(false);
      });
    };
    const onScroll = (): void => {
      host.clearTimeout(idle);
      idle = host.setTimeout(settle, IDLE_SETTLE_MS);
    };

    stop = () => {
      detach();
      setPinned(false);
    };
    setPinned(true);
    host.addEventListener('scroll', onScroll, { passive: true });
    for (const type of JUMP_STOP_EVENTS) host.addEventListener(type, cancel, { capture: true, passive: true });
    idle = host.setTimeout(settle, FIRST_SETTLE_MS);
  };

  return { start, cancel };
}
