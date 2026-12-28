import { test, expect, Page } from '@playwright/test';

/** The arrow keys, Home and End go only to tabs that are shown. */
const setup = async (page: Page, query = '') => {
    await page.goto('/e2e/fixtures/index.html' + query);
    await page.waitForFunction(() => (window as any).__ready === true);
    await page.evaluate(() => {
        const { api } = (window as any).__dockview;
        for (const id of ['a', 'b', 'c', 'd', 'e']) {
            api.addPanel({ id, component: 'default' });
        }
    });
};

const press = async (page: Page, from: string, keys: string[]) => {
    await page.locator(`.dv-tab[data-tab-panel-id="${from}"]`).focus();
    const visited: string[] = [];
    for (const key of keys) {
        await page.keyboard.press(key);
        visited.push(
            await page.evaluate(
                () =>
                    (document.activeElement as HTMLElement).dataset
                        .tabPanelId ?? 'nothing'
            )
        );
    }
    return visited;
};

test('the keys skip the tabs of a collapsed tab group', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => {
        const { api } = (window as any).__dockview;
        const groupId = api.getPanel('a').group.id;
        for (const members of [
            ['a'],
            ['c', 'd'],
        ]) {
            const tabGroup = api.createTabGroup({ groupId });
            for (const panelId of members) {
                api.addPanelToTabGroup({
                    groupId,
                    tabGroupId: tabGroup.id,
                    panelId,
                });
            }
            tabGroup.collapse();
        }
    });

    expect(
        await press(page, 'b', [
            'ArrowRight',
            'ArrowLeft',
            'ArrowLeft',
            'End',
            'Home',
        ])
    ).toEqual(['e', 'b', 'b', 'e', 'b']);
});

test('the keys skip tabs shown in the separate pinned row', async ({
    page,
}) => {
    await setup(page, '?pinned=separate-row');
    await page.evaluate(() => {
        const { api } = (window as any).__dockview;
        api.getPanel('a').api.setPinned(true);
        api.getPanel('b').api.setPinned(true);
    });

    expect(await press(page, 'd', ['Home', 'ArrowLeft', 'End'])).toEqual([
        'c',
        'c',
        'e',
    ]);
    // the strip still has a tab to go to with the Tab key
    await expect(page.locator('.dv-tab[tabindex="0"]')).toBeVisible();
});

const collapseGroup = (page: Page, members: string[]) =>
    page.evaluate((ids) => {
        const { api } = (window as any).__dockview;
        const groupId = api.getPanel(ids[0]).group.id;
        const tabGroup = api.createTabGroup({ groupId });
        for (const panelId of ids) {
            api.addPanelToTabGroup({
                groupId,
                tabGroupId: tabGroup.id,
                panelId,
            });
        }
        tabGroup.collapse();
    }, members);

test('Delete moves on to a tab that is shown', async ({ page }) => {
    await setup(page);
    await collapseGroup(page, ['c', 'd']);
    expect(await press(page, 'b', ['Delete'])).toEqual(['e']);
    // nothing shown after it, so the one before
    expect(await press(page, 'e', ['Delete'])).toEqual(['a']);
});

for (const key of ['Enter', ' ']) {
    test(`"${key}" on its chip opens a collapsed tab group`, async ({
        page,
    }) => {
        await setup(page);
        await collapseGroup(page, ['c', 'd']);
        await page.locator('.dv-tab-group-chip').focus();
        await page.keyboard.press(key);
        expect(await press(page, 'b', ['ArrowRight'])).toEqual(['c']);
    });
}

test('ArrowUp in wrapped tabs stays off the separate pinned row', async ({
    page,
}) => {
    await setup(
        page,
        '?pinned=separate-row&overflow=wrap&theme=abyssSpaced'
    );
    await page.evaluate(() =>
        (window as any).__dockview.api.getPanel('a').api.setPinned(true)
    );
    expect(await press(page, 'c', ['ArrowUp'])).toEqual(['c']);
    await expect(page.locator('.dv-tab[tabindex="0"]')).toBeVisible();
});
