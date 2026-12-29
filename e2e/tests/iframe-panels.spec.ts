import { test, expect, Page } from '@playwright/test';

/**
 * Clicking into an iframe panel makes it the active one. The browser sends the
 * page no pointer or focus event for that click, and nothing at all when focus
 * goes straight from one iframe to another, which jsdom doesn't model.
 */
test.describe('iframe panels', () => {
    interface Setup {
        /** Put the dock in a shadow root of this mode. */
        dockShadow?: ShadowRootMode;
        /** Put each iframe in a shadow root of this mode, inside its panel. */
        panelShadow?: ShadowRootMode;
        renderer?: 'onlyWhenVisible' | 'always';
        /** Float the panel 'b'. */
        float?: boolean;
    }

    const setup = async (page: Page, options: Setup = {}) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(async (options) => {
            const lib = (window as any).dockview;
            const host = document.createElement('div');
            host.style.cssText =
                'position:fixed;inset:0;z-index:99999;background:white';
            document.body.appendChild(host);

            let mount: HTMLElement = host;
            if (options.dockShadow) {
                const root = host.attachShadow({ mode: options.dockShadow });
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = '/packages/dockview-core/dist/styles/dockview.css';
                const loaded = new Promise((resolve) => {
                    link.onload = resolve;
                });
                mount = document.createElement('div');
                mount.style.height = '100%';
                root.append(link, mount);
                await loaded;
            }

            const api = lib.createDockview(mount, {
                popoutUrl: '/e2e/fixtures/popout.html',
                createComponent: ({ name }: { name: string }) => {
                    const element = document.createElement('div');
                    element.style.cssText = 'height:100%;width:100%';
                    if (name === 'text') {
                        element.innerHTML = '<input />';
                        return { element, init: () => {} };
                    }
                    const iframe = document.createElement('iframe');
                    iframe.srcdoc =
                        '<input style="width:90vw;height:90vh;border:0" />';
                    iframe.style.cssText = 'height:100%;width:100%;border:0';
                    const parent = options.panelShadow
                        ? element.attachShadow({ mode: options.panelShadow })
                        : element;
                    parent.appendChild(iframe);
                    return { element, init: () => {} };
                },
            });
            (window as any).__api = api;

            const { renderer } = options;
            api.addPanel({ id: 'text', component: 'text', renderer });
            api.addPanel({
                id: 'a',
                component: 'iframe',
                renderer,
                position: { direction: 'right' },
            });
            api.addPanel({
                id: 'b',
                component: 'iframe',
                renderer,
                ...(options.float
                    ? { floating: { x: 750, y: 20, width: 300, height: 200 } }
                    : { position: { direction: 'right' } }),
            });
        }, options);
    };

    /** Click where the panel's content is, in the window that holds it. */
    const click = async (main: Page, id: string, inWindow = main) => {
        const [x, y] = await main.evaluate((id) => {
            const rect = (window as any).__api
                .getPanel(id)
                .view.content.element.getBoundingClientRect();
            return [rect.x + rect.width / 2, rect.y + rect.height * 0.7];
        }, id);
        await inWindow.mouse.click(x, y);
    };

    const expectActive = (page: Page, id: string) =>
        expect
            .poll(() =>
                page.evaluate(() => (window as any).__api.activePanel?.id)
            )
            .toBe(id);

    const cases: [string, Setup][] = [
        ['in the grid', {}],
        ['rendered always', { renderer: 'always' }],
        ['in a floating group', { float: true }],
        ['in a dock in an open shadow root', { dockShadow: 'open' }],
        ['in a dock in a closed shadow root', { dockShadow: 'closed' }],
        ['in an open shadow root of the panel', { panelShadow: 'open' }],
        ['in a closed shadow root of the panel', { panelShadow: 'closed' }],
    ];

    for (const [name, options] of cases) {
        test(`a click makes the panel active: ${name}`, async ({ page }) => {
            await setup(page, options);
            for (const id of ['text', 'a', 'b', 'a', 'text', 'b', 'text']) {
                await click(page, id);
                await expectActive(page, id);
            }
        });
    }

    test('an iframe clicked after the focused one closed becomes active', async ({
        page,
    }) => {
        await setup(page);
        await click(page, 'a');
        await expectActive(page, 'a');
        await page.evaluate(() => {
            const api = (window as any).__api;
            api.removePanel(api.getPanel('a'));
            api.getPanel('text').api.setActive();
        });
        await click(page, 'b');
        await expectActive(page, 'b');
    });

    for (const dockShadow of [undefined, 'open', 'closed'] as const) {
        test(`iframes in a popout become active and keep the typing, dock in ${dockShadow ?? 'no'} shadow root`, async ({
            page,
            context,
        }) => {
            await setup(page, { dockShadow });
            const [popout] = await Promise.all([
                context.waitForEvent('page'),
                page.evaluate(async () => {
                    const api = (window as any).__api;
                    await api.addPopoutGroup(api.getPanel('a'));
                    api.addPanel({
                        id: 'c',
                        component: 'iframe',
                        position: { referencePanel: 'a', direction: 'right' },
                    });
                }),
            ]);
            await expect(popout.locator('iframe')).toHaveCount(2);

            for (const id of ['a', 'c', 'a']) {
                await click(page, id, popout);
                await expectActive(page, id);
                await popout.keyboard.type(id);
            }
            const values = await Promise.all(
                popout
                    .frames()
                    .filter((frame) => frame !== popout.mainFrame())
                    .map((frame) => frame.locator('input').inputValue())
            );
            expect(values.sort()).toEqual(['aa', 'c']);

            await click(page, 'b');
            await expectActive(page, 'b');
        });
    }
});
