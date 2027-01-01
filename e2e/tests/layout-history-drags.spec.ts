import { expect, Page } from '@playwright/test';
import { test } from './dragModes';

/**
 * Every kind of tab dragged to every kind of place, then undone and redone.
 * One undo has to bring back the layout from before the drag, and one redo the
 * one after it. Real-browser only: a drop goes through the drop target that
 * takes the point, and each of them can make a layout in its own way.
 */
const WIDTH = 1200;
const HEIGHT = 800;
test.use({ viewport: { width: WIDTH, height: HEIGHT } });

const SOURCES = {
    'one of three tabs': 'a2',
    'the only tab of a group': 'c1',
    'a tab in a floating window': 'f1',
    'the only tab of a floating window': 'g1',
    'a tab of an edge group': 'e1',
};

const TARGETS: Record<string, [x: number, y: number]> = {
    'the left edge': [154, 200],
    'the right edge': [WIDTH - 4, 200],
    'the bottom edge': [400, HEIGHT - 4],
    'the top edge': [660, 4],
    'a tab bar': [1000, 15],
    'the middle of a group': [950, 200],
    'the left of a group': [700, 250],
    'the right of a group': [1130, 250],
    'the top of a group': [950, 60],
    'the bottom of a group': [950, 380],
    'the middle of an edge group': [75, 500],
    'a floating window': [350, 550],
};

const OPTIONS: Record<string, object> = {
    'by default': {},
    'with dockToEdgeGroups': { dockToEdgeGroups: true },
};

const load = (page: Page) =>
    page.evaluate(() => {
        const dockview = (window as any).__dockview;
        dockview.clear();
        for (const edge of ['left', 'right', 'top', 'bottom']) {
            if (dockview.api.getEdgeGroup(edge)) {
                dockview.api.removeEdgeGroup(edge);
            }
        }
        const add = (id: string, position?: object, floating?: object) =>
            dockview.addPanel({ id, component: 'default', position, floating });
        add('a1');
        add('a2', { referencePanel: 'a1' });
        add('a3', { referencePanel: 'a1' });
        add('b1', { referencePanel: 'a1', direction: 'right' });
        add('c1', { referencePanel: 'b1', direction: 'below' });
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 150 });
        add('e1', { referenceGroup: 'edge' });
        add('e2', { referenceGroup: 'edge' });
        add('f1', undefined, { x: 260, y: 440, width: 200, height: 200 });
        add('f2', { referencePanel: 'f1' });
        add('g1', undefined, { x: 480, y: 440, width: 150, height: 150 });
        dockview.getGroupPanel('a1').api.setActive();
        dockview.clearHistory();
    });

type Layout = Record<string, unknown>;

const read = (page: Page): Promise<Layout> =>
    page.evaluate(() =>
        JSON.parse(JSON.stringify((window as any).__dockview.toJSON()))
    );

/** Undo leaves the user where they are, so what is active is not compared. */
const NOT_COMPARED = ['activeView', 'activeGroup', 'activePanel'];

/** Where two layouts differ. Sizes can differ by rounding. */
const differences = (a: unknown, b: unknown, path = ''): string[] => {
    if (typeof a === 'number' && typeof b === 'number') {
        return Math.abs(a - b) <= 2 ? [] : [`${path}: ${a} -> ${b}`];
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
        return [...new Set([...Object.keys(a), ...Object.keys(b)])]
            .filter((key) => !NOT_COMPARED.includes(key))
            .flatMap((key) =>
                differences(
                    (a as Layout)[key],
                    (b as Layout)[key],
                    `${path}.${key}`
                )
            );
    }
    return a === b
        ? []
        : [`${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`];
};

const history = (page: Page) =>
    page.evaluate(() => {
        const { canUndo, canRedo } = (window as any).__dockview;
        return { canUndo, canRedo };
    });

const drag = async (page: Page, id: string, [x, y]: [number, number]) => {
    const tab = (await page
        .locator('.dv-tab', { hasText: new RegExp(`^${id}$`) })
        .boundingBox())!;
    const from = { x: tab.x + 10, y: tab.y + Math.min(12, tab.height / 2) };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 14, from.y + 8, { steps: 2 });
    await page.mouse.move((from.x + x) / 2, (from.y + y) / 2);
    await page.mouse.move(x - 1, y);
    await page.mouse.move(x, y);
    await page.waitForTimeout(20);
    await page.mouse.up();
    await page.waitForTimeout(20);
};

for (const [when, options] of Object.entries(OPTIONS)) {
    for (const [source, id] of Object.entries(SOURCES)) {
        test(`${when}, ${source} is dragged, undone and redone`, async ({
            page,
        }) => {
            await page.goto('/e2e/fixtures/index.html?compass=0');
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate(
                (options) =>
                    (window as any).__dockview.updateOptions(options),
                options
            );
            let moves = 0;
            for (const [target, point] of Object.entries(TARGETS)) {
                await test.step(`to ${target}`, async () => {
                    await load(page);
                    const before = await read(page);
                    await drag(page, id, point);
                    const after = await read(page);
                    if (!differences(before, after).length) {
                        expect.soft(await history(page), target).toEqual({
                            canUndo: false,
                            canRedo: false,
                        });
                        return;
                    }
                    moves++;
                    await page.evaluate(() =>
                        (window as any).__dockview.undo()
                    );
                    expect
                        .soft(differences(before, await read(page)), target)
                        .toEqual([]);
                    expect.soft(await history(page), target).toEqual({
                        canUndo: false,
                        canRedo: true,
                    });
                    await page.evaluate(() =>
                        (window as any).__dockview.redo()
                    );
                    expect
                        .soft(differences(after, await read(page)), target)
                        .toEqual([]);
                });
            }
            // the drags did land
            expect(moves).toBeGreaterThan(Object.keys(TARGETS).length / 2);
        });
    }
}
