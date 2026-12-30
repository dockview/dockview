import { expect, Page } from '@playwright/test';
import { test, tabGrip } from './dragModes';

/**
 * A drop at the edge of the layout docks along all of it, whatever group is
 * there, with a mouse (HTML5) and with the pointer backend that touch uses.
 * Real-browser only, as which drop target takes a point depends on live
 * geometry. `tab-strip-edge-dock.spec.ts` has the edge a tab bar covers.
 */

const WIDTH = 1200;
const HEIGHT = 800;
test.use({ viewport: { width: WIDTH, height: HEIGHT } });

/** Two groups side by side, the right one split, and a floating window. */
const setup = async (page: Page, options: object = {}) => {
    await page.goto('/e2e/fixtures/index.html?compass=0');
    await page.waitForFunction(() => (window as any).__ready === true);
    await page.evaluate((options) => {
        const dockview = (window as any).__dockview;
        dockview.updateOptions(options);
        const add = (id: string, position?: object, floating?: object) =>
            dockview.addPanel({ id, component: 'default', position, floating });
        add('a1');
        add('a2', { referencePanel: 'a1' });
        add('b1', { referencePanel: 'a1', direction: 'right' });
        add('c1', { referencePanel: 'b1', direction: 'below' });
        add('f1', undefined, { x: 250, y: 300, width: 200, height: 200 });
    }, options);
};

/** The grid as nested arrays of panel ids. */
const grid = (page: Page) =>
    page.evaluate(() => {
        const show = (node: any): unknown =>
            node.type === 'leaf' ? node.data.views.join() : node.data.map(show);
        return JSON.stringify(
            show((window as any).__dockview.toJSON().grid.root)
        );
    });

const drag = async (page: Page, id: string, to: { x: number; y: number }) => {
    const tab = (await page
        .locator('.dv-tab', { hasText: new RegExp(`^${id}$`) })
        .boundingBox())!;
    const grip = tabGrip(tab);
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x + 15, grip.y + 10, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 10 });
};

const drop = async (
    page: Page,
    id: string,
    to: { x: number; y: number },
    options?: object
) => {
    await setup(page, options);
    const before = await grid(page);
    await drag(page, id, to);
    await page.mouse.up();
    await expect.poll(() => grid(page)).not.toBe(before);
    return grid(page);
};

const EDGES = {
    left: { x: 4, y: 400 },
    right: { x: WIDTH - 4, y: 200 },
    bottom: { x: 300, y: HEIGHT - 4 },
};
const DOCKED = {
    left: ['["a2","a1",["b1","c1"]]', '["c1","a1,a2","b1"]'],
    right: ['["a1",["b1","c1"],"a2"]', '["a1,a2","b1","c1"]'],
    bottom: ['[["a1",["b1","c1"]],"a2"]', '[["a1,a2","b1"],"c1"]'],
};

for (const edge of ['left', 'right', 'bottom'] as const) {
    test(`a tab dropped at the ${edge} edge docks along the whole layout`, async ({
        page,
    }) => {
        expect(await drop(page, 'a2', EDGES[edge])).toBe(
            DOCKED[edge][0]
        );
    });

    test(`so does the only tab of a group, at the ${edge} edge`, async ({
        page,
    }) => {
        expect(await drop(page, 'c1', EDGES[edge])).toBe(
            DOCKED[edge][1]
        );
    });
}

test('the overlay is along the edge there, and in the group past it', async ({
    page,
}) => {
    await setup(page);
    const overlay = page.locator('.dv-drop-target-selection');
    const width = async () => (await overlay.boundingBox())?.width;

    await drag(page, 'a2', { x: WIDTH - 40, y: 200 });
    await expect.poll(width).toBeGreaterThan(200);
    await page.mouse.move(WIDTH - 4, 200, { steps: 3 });
    await expect.poll(width).toBe(20);
    await expect(overlay).toHaveCount(1);
    await page.mouse.move(WIDTH - 40, 200, { steps: 3 });
    await expect.poll(width).toBeGreaterThan(200);
    await expect(overlay).toHaveCount(1);
    await page.mouse.up();
    expect(await grid(page)).toBe('["a1",[["b1","a2"],"c1"]]');
});

test('with dndEdges off the group takes the drop', async ({
    page,
}) => {
    expect(
        await drop(page, 'a2', EDGES.right, { dndEdges: false })
    ).toBe('["a1",[["b1","a2"],"c1"]]');
});

test('with dockToEdgeGroups a drop 12px in makes an edge group, with its own overlay alone', async ({
    page,
    dnd,
}) => {
    test.skip(dnd !== 'pointer', 'the mouse draws both overlays');
    await setup(page, { dockToEdgeGroups: true });
    await page.evaluate(() => {
        const w = window as any;
        w.__drops = [];
        w.__dockview.onWillDrop((event: any) => w.__drops.push(event.edgeGroup));
    });
    await drag(page, 'a2', { x: 12, y: 400 });
    await expect(page.locator('.dv-auto-edge-band')).toBeVisible();
    await expect(page.locator('.dv-drop-target-selection')).toHaveCount(0);
    await page.mouse.up();
    await expect
        .poll(() => page.evaluate(() => (window as any).__drops))
        .toEqual([true]);
    expect(await grid(page)).toBe('["a1",["b1","c1"]]');
});

test('with the compass on, a cell at the edge keeps the drop', async ({
    page,
    dnd,
}) => {
    test.skip(dnd !== 'pointer', 'the edge wins with the mouse');
    await setup(page, { dndCompass: true });
    await page.evaluate(() =>
        (window as any).__dockview.getGroupPanel('c1').api.setSize({
            height: 155,
        })
    );
    await drag(page, 'a2', { x: 900, y: HEIGHT - 5 });
    await expect(page.locator('.dv-dnd-compass')).toBeVisible();
    await expect(page.locator('.dv-drop-target-edge')).toHaveCount(0);
    await page.mouse.up();
    // not along the whole layout
    expect(await grid(page)).toBe('["a1",["b1","c1","a2"]]');
});
