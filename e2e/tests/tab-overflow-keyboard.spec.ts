import { test, expect, Page } from '@playwright/test';

/** The tab overflow list from the keyboard: the free list, the enterprise list
 *  and the enterprise list with its search field. Which tabs overflow is
 *  decided from measured widths, so this needs a real browser. */
const LISTS = {
    free: '?free=1',
    enterprise: '',
    'enterprise, with search': '?overflow=advanced',
};

const open = async (page: Page, query: string) => {
    await page.goto(`/e2e/fixtures/a11y.html${query}`);
    await page.waitForFunction(() => (window as any).__ready === true);
    const trigger = page.getByRole('button', { name: 'more tabs' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const list = page.getByRole('listbox', { name: 'More tabs' });
    await expect(list).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    // what holds focus points at the first option
    await expect
        .poll(() =>
            page.evaluate(() =>
                document.activeElement?.getAttribute('aria-activedescendant')
            )
        )
        .toBe('dv-tabs-overflow-option-0');
    return { trigger, list };
};

for (const [name, query] of Object.entries(LISTS)) {
    test.describe(`tab overflow keyboard, ${name}`, () => {
        test('Escape closes the list and goes back to the button', async ({
            page,
        }) => {
            const { trigger, list } = await open(page, query);
            await page.keyboard.press('Tab');
            await expect(list).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(list).toHaveCount(0);
            await expect(trigger).toBeFocused();
            await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        });

        test('a click on the button closes the open list', async ({ page }) => {
            const { trigger, list } = await open(page, query);
            await trigger.click();
            await expect(list).toHaveCount(0);
            await expect(trigger).toHaveAttribute('aria-expanded', 'false');
            await expect(trigger).toBeFocused();
            await trigger.click();
            await expect(list).toBeVisible();
        });

        test('the dock shortcuts do nothing from the list', async ({ page }) => {
            const { list } = await open(page, query);
            const state = () =>
                page.evaluate(() => ({
                    layout: JSON.stringify((window as any).__a11y.api.toJSON()),
                    focused:
                        document.activeElement!.closest(
                            '.dv-popover-anchor'
                        ) !== null,
                }));
            const before = await state();
            expect(before.focused).toBe(true);
            for (const key of ['F6', 'Control+]', 'Control+m', 'ArrowRight']) {
                await page.keyboard.press(key);
            }
            expect(await state()).toEqual(before);
            await expect(list).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(list).toHaveCount(0);
        });

        test('arrow keys and Enter activate a tab and focus it', async ({
            page,
        }) => {
            const { list } = await open(page, query);
            await page.keyboard.press('ArrowDown');
            const option = list.getByRole('option', { selected: true });
            await expect(option).toHaveId('dv-tabs-overflow-option-1');
            const title = (await option.textContent())!.trim();
            await page.keyboard.press('Enter');
            await expect(list).toHaveCount(0);
            await expect(
                page.getByRole('tab', { name: title, exact: true })
            ).toBeFocused();
        });
    });
}

test('the list opens under the button for the mouse too', async ({ page }) => {
    await page.goto('/e2e/fixtures/a11y.html?free=1');
    await page.waitForFunction(() => (window as any).__ready === true);
    const trigger = page.getByRole('button', { name: 'more tabs' });
    await trigger.click();
    const list = page.getByRole('listbox');
    await expect(list).toBeFocused();
    const button = (await trigger.boundingBox())!;
    expect((await list.boundingBox())!.y).toBeCloseTo(
        button.y + button.height,
        0
    );
    // pointer choice
    const title = (await list.getByRole('option').last().textContent())!.trim();
    await list.getByRole('option').last().click();
    await expect(list).toHaveCount(0);
    await expect(
        page.getByRole('tab', { name: title, exact: true })
    ).toBeFocused();
});
