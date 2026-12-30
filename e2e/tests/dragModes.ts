import { test as base } from '@playwright/test';

/**
 * `test` for specs that drag. The `chromium-pointer` project runs them again
 * on the pointer backend; elsewhere they use the library's default, HTML5 for
 * a mouse. A page opened with `?dnd=` keeps the backend it names.
 */
export const test = base.extend<{ dnd: 'pointer' | undefined }>({
    dnd: [undefined, { option: true }],
    page: async ({ page, dnd }, use) => {
        if (dnd) {
            await page.addInitScript((mode) => {
                (window as any).__dnd = mode;
            }, dnd);
        }
        await use(page);
    },
});

/**
 * Where to grab a tab: its label. The centre of a short tab is its close
 * button, which HTML5 does not drag from.
 */
export const tabGrip = (box: {
    x: number;
    y: number;
    height: number;
}): { x: number; y: number } => ({ x: box.x + 10, y: box.y + box.height / 2 });
