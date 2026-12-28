import { test, expect, Locator, Page } from '@playwright/test';
import { stripSettled } from './stripSettled';

/**
 * Tab group underline in a scrolled tab strip (#1793). The underline is an
 * absolutely positioned child of the strip and scrolls with its content, so
 * it has to be placed in the strip's content coordinates. jsdom has no
 * layout, so only a real browser shows whether the line sits under its tabs
 * once the strip has scrolled.
 */
test.describe('tab group underline in a scrolled tab strip (#1793)', () => {
    const box = async (locator: Locator) => (await locator.boundingBox())!;

    const measure = async (page: Page) => ({
        scroll: await page.evaluate(() => {
            const strip = document.querySelector('.dv-tabs-container')!;
            return { left: strip.scrollLeft, top: strip.scrollTop };
        }),
        chip: await box(page.locator('.dv-tab-group-chip')),
        first: await box(page.locator('.dv-tab', { hasText: 'panel-10' })),
        last: await box(page.locator('.dv-tab', { hasText: 'panel-11' })),
        underline: await box(page.locator('.dv-tab-group-underline')),
    });

    for (const header of ['top', 'left'] as const) {
        const vertical = header === 'left';

        test(`[${header} header] the underline sits under its tabs once the strip has scrolled`, async ({
            page,
        }) => {
            await page.goto('/e2e/fixtures/index.html');
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate(
                (header) =>
                    (window as any).__dv.setupOverflowingTabGroup(header),
                header
            );
            await stripSettled(page);
            // Scroll the strip to its end so the grouped tabs are in view.
            await page.evaluate(() => {
                const strip = document.querySelector('.dv-tabs-container')!;
                strip.scrollLeft = strip.scrollWidth;
                strip.scrollTop = strip.scrollHeight;
            });

            // A group with no underline fails here, not on a null box below.
            await expect(page.locator('.dv-tab-group-chip')).toBeVisible();
            await expect(page.locator('.dv-tab-group-underline')).toBeVisible();

            await expect(async () => {
                const m = await measure(page);
                // The strip really is scrolled, so the offset is exercised.
                expect(vertical ? m.scroll.top : m.scroll.left).toBeGreaterThan(
                    0
                );
                // The line runs from the chip (less its margin) to the end of
                // the group's last tab.
                if (vertical) {
                    expect(m.underline.y).toBeGreaterThanOrEqual(m.chip.y - 10);
                    expect(m.underline.y).toBeLessThanOrEqual(m.first.y);
                    expect(m.underline.y + m.underline.height).toBeCloseTo(
                        m.last.y + m.last.height,
                        0
                    );
                } else {
                    expect(m.underline.x).toBeGreaterThanOrEqual(m.chip.x - 10);
                    expect(m.underline.x).toBeLessThanOrEqual(m.first.x);
                    expect(m.underline.x + m.underline.width).toBeCloseTo(
                        m.last.x + m.last.width,
                        0
                    );
                }
            }).toPass({ timeout: 5000 });
        });
    }
});
