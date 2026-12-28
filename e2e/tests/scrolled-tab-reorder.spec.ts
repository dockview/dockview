import { test, expect, Page } from '@playwright/test';
import { stripSettled } from './stripSettled';

/**
 * Reordering a tab in a strip scrolled so that some tabs are out of view at
 * its start (DV-150): the tab lands in the slot it was dropped on, with both
 * drag backends and both tab animations, in horizontal and vertical strips.
 * Needs real layout and scrolling, which jsdom does not provide.
 */

type Mode = { dnd: 'html5' | 'pointer'; smooth: boolean };

const MODES: Mode[] = [
    { dnd: 'pointer', smooth: false },
    { dnd: 'pointer', smooth: true },
    { dnd: 'html5', smooth: false },
    { dnd: 'html5', smooth: true },
];

// same-length ids, so every tab is the same size
const IDS = Array.from(
    { length: 20 },
    (_, i) => `t${String(i).padStart(2, '0')}`
);

async function setup(page: Page, mode: Mode, vertical: boolean) {
    await page.setViewportSize({ width: 500, height: 500 });
    const query = [`dnd=${mode.dnd}`, mode.smooth ? 'smooth=1' : '']
        .filter(Boolean)
        .join('&');
    await page.goto(`/e2e/fixtures/index.html?${query}`);
    await page.waitForFunction(() => (window as any).__ready === true);
    await page.evaluate(
        ({ ids, vertical }) => {
            const dv = (window as any).__dockview;
            for (const id of ids) {
                dv.addPanel({ id, component: 'default', title: id });
            }
            if (vertical) {
                (window as any).__dv.setHeaderPosition('left');
            }
        },
        { ids: IDS, vertical }
    );
    if (vertical) {
        await expect(
            page.locator('.dv-tabs-container-vertical')
        ).toHaveCount(1);
    }
    await stripSettled(page);
}

const order = (page: Page): Promise<string[]> =>
    page.evaluate(() =>
        (window as any).__dockview
            .getGroupPanel('t00')
            .group.model.panels.map((p: any) => p.id)
    );

for (const mode of MODES) {
    for (const vertical of [false, true]) {
        const name = `${mode.dnd}${mode.smooth ? ', smooth' : ''}, ${
            vertical ? 'vertical' : 'horizontal'
        }`;

        test(`a tab dropped in a scrolled strip lands where it was dropped [${name}]`, async ({
            page,
        }) => {
            await setup(page, mode, vertical);

            // Scroll three tabs out of view, far enough from the end that
            // the dragged tab collapsing does not pull the scroll back.
            const tabSize = await page.evaluate((vertical) => {
                const strip = document.querySelector<HTMLElement>(
                    '.dv-tabs-container'
                )!;
                const rect = strip
                    .querySelector<HTMLElement>('.dv-tab')!
                    .getBoundingClientRect();
                const size = vertical ? rect.height : rect.width;
                if (vertical) {
                    strip.scrollTop = size * 3;
                } else {
                    strip.scrollLeft = size * 3;
                }
                return size;
            }, vertical);
            expect(tabSize).toBeGreaterThan(0);

            const source = (await page
                .locator('.dv-tab[data-tab-panel-id="t08"]')
                .boundingBox())!;
            const target = (await page
                .locator('.dv-tab[data-tab-panel-id="t06"]')
                .boundingBox())!;

            // From t08's title to just inside t06's leading edge.
            const sx = vertical ? source.x + source.width / 2 : source.x + 10;
            const sy = vertical ? source.y + 10 : source.y + source.height / 2;
            const x = vertical ? sx : target.x + 10;
            const y = vertical ? target.y + 8 : sy;
            await page.mouse.move(sx, sy);
            await page.mouse.down();
            await page.mouse.move(vertical ? sx : sx + 6, vertical ? sy + 6 : sy, {
                steps: 3,
            });
            await page.mouse.move(x, y, { steps: 20 });
            await page.waitForTimeout(400);
            await page.mouse.move(vertical ? x : x - 1, vertical ? y - 1 : y);
            await page.mouse.up();
            await page.waitForTimeout(300);

            const expected = [...IDS];
            expected.splice(6, 3, 't08', 't06', 't07');
            expect(await order(page)).toEqual(expected);
        });
    }
}
