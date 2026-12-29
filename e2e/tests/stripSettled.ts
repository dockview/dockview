import { Page } from '@playwright/test';

/**
 * Wait until the tab strip is laid out and has scrolled to its active tab,
 * after which it only scrolls when asked to.
 */
export function stripSettled(page: Page): Promise<void> {
  return page.evaluate(async () => {
    const strip = document.querySelector('.dv-tabs-container')!;
    const read = () =>
      [
        strip.scrollLeft,
        strip.scrollTop,
        strip.clientWidth,
        strip.clientHeight,
      ].join();
    let last = read();
    for (let still = 0; still < 10;) {
      await new Promise(requestAnimationFrame);
      const now = read();
      still = now === last ? still + 1 : 0;
      last = now;
    }
  });
}
