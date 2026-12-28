import { test, expect } from '@playwright/test';

/** Content that a ring drawn in the content area could disturb. */
const CONTENT = `
    <div class="absolute" style="position: absolute; top: 40px; left: 10px">x</div>
    <div class="floated" style="float: left">x</div>
    <div class="clears" style="clear: both">x</div>
    <div class="scrolls" style="overflow: auto; height: 50px">x</div>
    <div class="covers" style="position: relative; height: 60px; background: white">x</div>`;

test('the focus ring covers the content area and moves nothing in it', async ({
    page,
}) => {
    await page.goto('/e2e/fixtures/index.html');
    await page.waitForFunction(() => (window as any).__ready === true);
    await page.evaluate((html) => {
        const { api } = (window as any).__dockview;
        api.addPanel({ id: 'a', component: 'default' });
        document.querySelector('.dv-content-container')!.innerHTML = html;
    }, CONTENT);

    const container = page.locator('.dv-content-container');
    const boxes = () =>
        container.evaluate((element) => ({
            content: Array.from(element.children).map((child) => {
                const { x, y, width, height } = child.getBoundingClientRect();
                return [child.className, x, y, width, height];
            }),
            scrolls: [element.scrollWidth, element.scrollHeight],
        }));
    const before = await boxes();

    // focus from the keyboard, so that the ring is drawn
    await page.locator('.dv-tab').focus();
    await page.keyboard.press('Tab');
    await container.evaluate((element: HTMLElement) =>
        element.focus({ focusVisible: true } as FocusOptions)
    );
    expect(
        await container.evaluate((element) => {
            const ring = getComputedStyle(element, '::before');
            return [
                ring.outlineStyle,
                parseFloat(ring.width) === element.clientWidth,
                parseFloat(ring.height) === element.clientHeight,
            ];
        })
    ).toEqual(['solid', true, true]);
    expect(await boxes()).toEqual(before);

});
