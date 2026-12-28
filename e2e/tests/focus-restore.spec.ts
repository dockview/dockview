import { test, expect, Page } from '@playwright/test';

/**
 * Keyboard focus survives every layout change, wherever it was: it stays on
 * the element that had it where that is still shown, and is never lost to the
 * page. jsdom cannot check this: it keeps focus on hidden elements.
 */
type Action = {
    /** Whether the element with focus is still shown, so focus stays on it. */
    stays: boolean;
    run: (api: any) => void | Promise<unknown>;
};

const inPlace = (run: Action['run']): Action => ({ stays: true, run });
const takesItAway = (run: Action['run']): Action => ({ stays: false, run });

/** Each acts on panel `a`, which has focus and shares a group with `b`. */
const ACTIONS: Record<string, Action> = {
    'add a panel beside it': inPlace((api) =>
        api.addPanel({
            id: 'new',
            component: 'default',
            inactive: true,
            position: { referencePanel: 'a', direction: 'right' },
        })
    ),
    'move it to another group': inPlace((api) =>
        api
            .getPanel('a')
            .api.moveTo({ group: api.getPanel('c').group, position: 'center' })
    ),
    'split it off': inPlace((api) =>
        api.getPanel('a').api.moveTo({
            group: api.getPanel('a').group,
            position: 'bottom',
        })
    ),
    'float it': inPlace((api) => api.addFloatingGroup(api.getPanel('a'))),
    'move its group': inPlace((api) =>
        api.getPanel('a').group.api.moveTo({
            group: api.getPanel('c').group,
            position: 'right',
        })
    ),
    'maximise its group': inPlace((api) =>
        api.getPanel('a').group.api.maximize()
    ),
    'close another panel': inPlace((api) => api.getPanel('c').api.close()),
    'undo a change': inPlace((api) => {
        api.undo();
        if (api.getPanel('d')) throw new Error('nothing undone');
    }),
    'change the renderer': inPlace((api) => {
        const { api: panel } = api.getPanel('a');
        panel.setRenderer(
            panel.renderer === 'always' ? 'onlyWhenVisible' : 'always'
        );
    }),
    'close it': takesItAway((api) => api.getPanel('a').api.close()),
    'close its group': takesItAway((api) =>
        api.getPanel('a').group.api.close()
    ),
    'maximise another group': takesItAway((api) =>
        api.getPanel('c').group.api.maximize()
    ),
    'hide its group': takesItAway((api) =>
        api.getPanel('a').group.api.setVisible(false)
    ),
    'switch to another tab': takesItAway((api) =>
        api.getPanel('b').api.setActive()
    ),
    'collapse its tab group': takesItAway((api) => {
        const groupId = api.getPanel('a').group.id;
        api.getTabGroups({ groupId })[0].collapse();
    }),
};

const FROM = ['a field', 'the tab', 'the content area'] as const;

const setup = async (page: Page, renderer: string) => {
    await page.goto('/e2e/fixtures/index.html');
    await page.waitForFunction(() => (window as any).__ready === true);
    await page.evaluate((renderer) => {
        const api = (window as any).__dockview.api;
        const add = (id: string, options = {}) => {
            const panel = api.addPanel({
                id,
                component: 'default',
                renderer,
                ...options,
            });
            const field = document.createElement('input');
            field.className = `field-${id}`;
            panel.view.content.element.append(field);
            return panel;
        };
        const a = add('a');
        add('b');
        add('c', { position: { referencePanel: 'a', direction: 'right' } });
        const tabGroup = api.createTabGroup({ groupId: a.group.id });
        api.addPanelToTabGroup({
            groupId: a.group.id,
            tabGroupId: tabGroup.id,
            panelId: 'a',
        });
        a.api.setActive();
        // made by the user, so it can be undone
        (window as any).__dockview.addPanel({
            id: 'd',
            component: 'default',
            inactive: true,
            position: { referencePanel: 'c', direction: 'below' },
        });
    }, renderer);
    await frames(page);
};

const frames = (page: Page) =>
    page.evaluate(async () => {
        for (let i = 0; i < 4; i++) {
            await new Promise((r) => requestAnimationFrame(r));
        }
    });

const focusFrom = (page: Page, from: (typeof FROM)[number]) =>
    page.evaluate((from) => {
        if (from === 'the content area') {
            (window as any).__dockview.api
                .getPanel('a')
                .group.model.focusContent();
        } else {
            document
                .querySelector<HTMLElement>(
                    from === 'a field'
                        ? '.field-a'
                        : '.dv-tab[data-tab-panel-id="a"]'
                )!
                .focus();
        }
    }, from);

/** What has focus: a field, a tab, a chip or the content area it is in. */
const focused = (page: Page) =>
    page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        if (element === document.body) {
            return 'nothing';
        }
        const { width, height } = element.getBoundingClientRect();
        if (
            !element.checkVisibility({ visibilityProperty: true }) ||
            width === 0 ||
            height === 0
        ) {
            return 'something out of view';
        }
        if (element.matches('input')) {
            return element.className;
        }
        if (element.matches('.dv-tab')) {
            return `tab ${element.dataset.tabPanelId}`;
        }
        return element.matches('.dv-tab-group-chip') ? 'chip' : 'content';
    });

const STARTS = {
    'a field': 'field-a',
    'the tab': 'tab a',
    'the content area': 'content',
};

for (const renderer of ['onlyWhenVisible', 'always', 'lazy']) {
    test.describe(`${renderer} panel`, () => {
        for (const from of FROM) {
            for (const [name, { run, stays }] of Object.entries(ACTIONS)) {
                test(`${name}, with focus in ${from}`, async ({ page }) => {
                    await setup(page, renderer);
                    await focusFrom(page, from);
                    expect(await focused(page)).toBe(STARTS[from]);

                    await page.evaluate(
                        `(${run.toString()})(window.__dockview.api)`
                    );
                    // tabs animate to their width
                    await page.waitForTimeout(300);

                    const after = await focused(page);
                    if (stays) {
                        expect(after).toBe(STARTS[from]);
                    } else if (from === 'the tab') {
                        expect(after).toMatch(/^(tab .|chip)$/);
                    } else {
                        expect(after).toBe('content');
                    }
                });
            }
        }
    });
}

test('a field keeps focus as its panel comes back from a popout', async ({
    page,
    context,
}) => {
    await setup(page, 'always');
    const [win] = await Promise.all([
        context.waitForEvent('page'),
        page.evaluate(() => {
            const { api } = (window as any).__dockview;
            void api.addPopoutGroup(api.getPanel('a'));
        }),
    ]);
    const field = win.locator('.field-a');
    await field.waitFor();
    await field.focus();

    await page.evaluate(() => {
        const { api } = (window as any).__dockview;
        api.getPanel('a').api.moveTo({ group: api.getPanel('c').group });
    });

    await expect.poll(() => focused(page)).toBe('field-a');
});
