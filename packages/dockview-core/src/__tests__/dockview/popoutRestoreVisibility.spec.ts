import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { SerializedDockview } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';
import type { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { setupMockWindow } from '../__mocks__/mockWindow';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

const BLOCKED_POPOUT_ERROR =
    'dockview: failed to create popout. perhaps you need to allow pop-ups for this website';

/** Whether `group` is shown in the layout it is in, not only reported shown. */
function isLaidOutShown(group: DockviewGroupPanel): boolean {
    return group.element.parentElement?.classList.contains('visible') ?? false;
}

function createComponent() {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
    });
    dockview.layout(1000, 1000);
    return dockview;
}

/** A saved layout with p1 in the grid and p2 in a popout window. */
async function savedLayout(): Promise<SerializedDockview> {
    window.open = () => setupMockWindow();
    const source = createComponent();
    source.addPanel({ id: 'p1', component: 'default' });
    const p2 = source.addPanel({
        id: 'p2',
        component: 'default',
        position: { direction: 'right' },
    });
    await source.addPopoutGroup(p2);
    const json = source.toJSON();
    source.dispose();
    return json;
}

/** A saved layout with p1 and p2 in one grid group and p2 popped out of
 *  it, so the popout returns to that group. */
async function savedLayoutFromGroup(): Promise<SerializedDockview> {
    window.open = () => setupMockWindow();
    const source = createComponent();
    source.addPanel({ id: 'p1', component: 'default' });
    const p2 = source.addPanel({ id: 'p2', component: 'default' });
    await source.addPopoutGroup(p2);
    const json = source.toJSON();
    source.dispose();
    return json;
}

/** A saved layout with p1 in the grid and a popout window holding p2's
 *  group beside p3's. */
async function savedMultiGroupLayout(): Promise<SerializedDockview> {
    window.open = () => setupMockWindow();
    const source = createComponent();
    source.addPanel({ id: 'p1', component: 'default' });
    const p2 = source.addPanel({
        id: 'p2',
        component: 'default',
        position: { direction: 'right' },
    });
    const p3 = source.addPanel({
        id: 'p3',
        component: 'default',
        position: { direction: 'right' },
    });
    await source.addPopoutGroup(p2.group);
    source.moveGroupOrPanel({
        from: { groupId: p3.group.id },
        to: { group: p2.group, position: 'right' },
    });
    const json = source.toJSON();
    source.dispose();
    return json;
}

/** Marks the group of panel `id` hidden in the first popout window's grid. */
function hideInPopout(json: SerializedDockview, id: string): void {
    const leaves = (json.popoutGroups?.[0].grid?.root.data ?? []) as {
        data: { views: string[] };
        visible?: boolean;
    }[];
    const leaf = leaves.find((candidate) => candidate.data.views.includes(id));
    if (!leaf) {
        throw new Error(`${id} is not in the popout grid`);
    }
    leaf.visible = false;
}

/**
 * Marks the grid group of panel `id` maximised and active in the saved
 * layout, as maximising it would.
 */
function maximiseInGrid(json: SerializedDockview, id: string): void {
    const leaves = json.grid.root.data as {
        data: { id: string; views: string[] };
    }[];
    const index = leaves.findIndex((leaf) => leaf.data.views.includes(id));
    if (index === -1) {
        throw new Error(`${id} is not in the grid`);
    }
    json.grid.maximizedNode = { location: [index] };
    json.activeGroup = leaves[index].data.id;
}

/** The panels of each group at the root of the main grid, in order, with
 *  whether the group is shown in the layout. */
function gridGroups(dockview: DockviewComponent): [string[], boolean][] {
    const leaves = dockview.toJSON().grid.root.data as {
        data: { views: string[] };
        visible?: boolean;
    }[];
    return leaves.map((leaf) => [leaf.data.views, leaf.visible !== false]);
}

/** Restore `json`, recording p2's visibility events from the moment it is added. */
function restore(json: SerializedDockview) {
    const dockview = createComponent();
    const seen: boolean[] = [];
    dockview.onDidAddPanel((panel) => {
        if (panel.id === 'p2') {
            panel.api.onDidVisibilityChange((e) => seen.push(e.isVisible));
        }
    });
    dockview.fromJSON(json);
    const p2 = dockview.getGroupPanel('p2');
    if (!p2) {
        throw new Error('p2 was not restored');
    }
    return { dockview, p2, seen };
}

describe('fromJSON with a popout group', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test('its panels are hidden until the popout window opens', async () => {
        const json = await savedLayout();
        const { dockview, p2, seen } = restore(json);

        expect(p2.api.isVisible).toBe(false);
        expect(p2.group.api.isVisible).toBe(false);
        expect(seen).toEqual([]);

        jest.runAllTimers();
        await dockview.popoutRestorationPromise;

        expect(p2.api.location.type).toBe('popout');
        expect(p2.api.isVisible).toBe(true);
        expect(p2.group.api.isVisible).toBe(true);
        expect(isLaidOutShown(p2.group)).toBe(true);
        expect(seen).toEqual([true]);
        dockview.dispose();
    });

    test('a blocked popout returns its panels to the grid, visible', async () => {
        const json = await savedLayout();
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        try {
            const { dockview, p2, seen } = restore(json);

            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            expect(error.mock.calls).toEqual([[BLOCKED_POPOUT_ERROR]]);

            expect(p2.api.location.type).toBe('grid');
            expect(p2.api.isVisible).toBe(true);
            expect(isLaidOutShown(p2.group)).toBe(true);
            expect(seen).toEqual([true]);
            dockview.dispose();
        } finally {
            error.mockRestore();
        }
    });

    test('a group saved hidden in a multi-group popout stays hidden', async () => {
        const json = await savedMultiGroupLayout();
        hideInPopout(json, 'p3');

        const { dockview, p2: restoredP2 } = restore(json);
        jest.runAllTimers();
        await dockview.popoutRestorationPromise;

        expect(restoredP2.api.isVisible).toBe(true);
        expect(dockview.getGroupPanel('p3')?.api.isVisible).toBe(false);
        dockview.dispose();
    });

    test('a blocked multi-group popout returns every group to the grid, visible', async () => {
        const json = await savedMultiGroupLayout();
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        try {
            const { dockview, p2 } = restore(json);
            const p3 = dockview.getGroupPanel('p3');
            expect(p2.api.isVisible).toBe(false);
            expect(p3?.api.isVisible).toBe(false);

            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            expect(error.mock.calls).toEqual([[BLOCKED_POPOUT_ERROR]]);

            expect(p2.api.location.type).toBe('grid');
            expect(p2.api.isVisible).toBe(true);
            expect(p3?.api.isVisible).toBe(true);
            expect(isLaidOutShown(p2.group)).toBe(true);
            expect(p3 && isLaidOutShown(p3.group)).toBe(true);
            dockview.dispose();
        } finally {
            error.mockRestore();
        }
    });

    test('a blocked multi-group popout puts its groups where the window was taken from', async () => {
        const json = await savedMultiGroupLayout();
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        try {
            const { dockview } = restore(json);
            const removed: string[] = [];
            dockview.onDidRemoveGroup((group) => removed.push(group.id));

            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            // the empty grid group the window was taken from is gone
            expect(removed).toHaveLength(1);
            expect(dockview.groups).toHaveLength(3);
            expect(gridGroups(dockview)).toEqual([
                [['p1'], true],
                [['p2'], true],
                [['p3'], true],
            ]);
            dockview.dispose();
        } finally {
            error.mockRestore();
        }
    });

    test('a blocked multi-group popout keeps a group saved hidden hidden', async () => {
        const json = await savedMultiGroupLayout();
        hideInPopout(json, 'p3');
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        try {
            const { dockview, p2 } = restore(json);
            const p3 = dockview.getGroupPanel('p3');

            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            expect(error.mock.calls).toEqual([[BLOCKED_POPOUT_ERROR]]);

            expect(p2.api.isVisible).toBe(true);
            expect(isLaidOutShown(p2.group)).toBe(true);
            expect(p3?.api.location.type).toBe('grid');
            expect(p3?.group.api.isVisible).toBe(false);
            expect(p3 && isLaidOutShown(p3.group)).toBe(false);
            dockview.dispose();
        } finally {
            error.mockRestore();
        }
    });

    describe.each([
        // as a window popped out of a floating group is saved
        [
            'no grid reference',
            (json: SerializedDockview) => {
                delete json.popoutGroups![0].gridReferenceGroup;
            },
        ],
        // a saved window naming its own anchor as the group to return to
        [
            'a grid reference to its own anchor',
            (json: SerializedDockview) => {
                const popout = json.popoutGroups![0];
                const leaves = popout.grid!.root.data as {
                    data: { id: string };
                }[];
                popout.gridReferenceGroup = leaves[0].data.id;
            },
        ],
    ])('with %s', (_, editGridReference) => {
        test('a blocked popout keeps its anchor saved hidden hidden', async () => {
            const json = await savedMultiGroupLayout();
            editGridReference(json);
            // p2's group is the window's first group, the anchor
            hideInPopout(json, 'p2');
            window.open = () => null;
            const error = jest.spyOn(console, 'error').mockImplementation();
            try {
                const { dockview, p2 } = restore(json);
                const p3 = dockview.getGroupPanel('p3');

                jest.runAllTimers();
                await dockview.popoutRestorationPromise;

                expect(error.mock.calls).toEqual([[BLOCKED_POPOUT_ERROR]]);

                expect(p2.api.location.type).toBe('grid');
                expect(p2.group.api.isVisible).toBe(false);
                expect(isLaidOutShown(p2.group)).toBe(false);
                expect(p3?.group.api.isVisible).toBe(true);
                expect(p3 && isLaidOutShown(p3.group)).toBe(true);
                dockview.dispose();
            } finally {
                error.mockRestore();
            }
        });

        test('a popout keeps its anchor saved hidden hidden', async () => {
            const json = await savedMultiGroupLayout();
            editGridReference(json);
            hideInPopout(json, 'p2');

            const { dockview, p2 } = restore(json);
            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            expect(p2.api.location.type).toBe('popout');
            expect(p2.group.api.isVisible).toBe(false);
            expect(dockview.getGroupPanel('p3')?.group.api.isVisible).toBe(
                true
            );
            dockview.dispose();
        });

        test('closing a restored popout docks every group in the grid', async () => {
            const json = await savedMultiGroupLayout();
            editGridReference(json);

            const { dockview, p2 } = restore(json);
            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            expect(
                dockview.toJSON().popoutGroups?.[0].gridReferenceGroup
            ).toBeUndefined();

            const location = p2.group.api.location;
            if (location.type !== 'popout') {
                throw new Error('p2 is not in a popout window');
            }
            location.getWindow().close();

            expect(dockview.panels.map((panel) => panel.id).sort()).toEqual([
                'p1',
                'p2',
                'p3',
            ]);
            for (const panel of dockview.panels) {
                expect(panel.api.location.type).toBe('grid');
                expect(panel.api.isVisible).toBe(true);
            }
            dockview.dispose();
        });
    });

    test('a popout window left holding one hidden group saves it hidden', async () => {
        window.open = () => setupMockWindow();
        const source = createComponent();
        source.addPanel({ id: 'p1', component: 'default' });
        const p2 = source.addPanel({
            id: 'p2',
            component: 'default',
            position: { direction: 'right' },
        });
        const p3 = source.addPanel({
            id: 'p3',
            component: 'default',
            position: { direction: 'right' },
        });
        await source.addPopoutGroup(p2.group);
        p3.group.api.setVisible(false);
        source.moveGroupOrPanel({
            from: { groupId: p3.group.id },
            to: { group: p2.group, position: 'right' },
        });
        source.moveGroupOrPanel({
            from: { groupId: p2.group.id },
            to: {
                group: source.getGroupPanel('p1')!.group,
                position: 'bottom',
            },
        });
        expect(p3.api.location.type).toBe('popout');
        const json = source.toJSON();
        source.dispose();

        const { dockview } = restore(json);
        jest.runAllTimers();
        await dockview.popoutRestorationPromise;

        const restored = dockview.getGroupPanel('p3');
        expect(restored?.api.location.type).toBe('popout');
        expect(restored?.group.api.isVisible).toBe(false);
        dockview.dispose();
    });

    test('a popout taken from a grid group is hidden until its window opens', async () => {
        const json = await savedLayoutFromGroup();
        const { dockview, p2, seen } = restore(json);
        expect(p2.api.isVisible).toBe(false);

        jest.runAllTimers();
        await dockview.popoutRestorationPromise;

        expect(p2.api.location.type).toBe('popout');
        expect(p2.api.isVisible).toBe(true);
        expect(isLaidOutShown(p2.group)).toBe(true);
        expect(seen).toEqual([true]);
        dockview.dispose();
    });

    test('a blocked popout taken from a grid group returns there, visible', async () => {
        const json = await savedLayoutFromGroup();
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        try {
            const { dockview, p2 } = restore(json);

            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            expect(error.mock.calls).toEqual([[BLOCKED_POPOUT_ERROR]]);

            expect(p2.api.location.type).toBe('grid');
            expect(p2.group).toBe(dockview.getGroupPanel('p1')?.group);
            expect(p2.api.isVisible).toBe(p2.api.isActive);
            dockview.dispose();
        } finally {
            error.mockRestore();
        }
    });

    test('grid panels are unaffected', async () => {
        const json = await savedLayout();
        const { dockview } = restore(json);

        expect(dockview.getGroupPanel('p1')?.api.isVisible).toBe(true);
        dockview.dispose();
    });
});

describe('fromJSON with a blocked popout beside a maximised group', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    async function restoreBlocked(json: SerializedDockview) {
        maximiseInGrid(json, 'p1');
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        try {
            const restored = restore(json);
            jest.runAllTimers();
            await restored.dockview.popoutRestorationPromise;
            expect(error.mock.calls).toEqual([[BLOCKED_POPOUT_ERROR]]);
            return restored;
        } finally {
            error.mockRestore();
        }
    }

    test.each([
        ['back to its grid group', savedLayout, () => undefined],
        [
            'with no grid reference',
            savedLayout,
            (json: SerializedDockview) => {
                for (const popout of json.popoutGroups ?? []) {
                    delete popout.gridReferenceGroup;
                }
            },
        ],
        ['of several groups', savedMultiGroupLayout, () => undefined],
    ])('a window %s returns its panels behind the maximise', async (_, save, edit) => {
        const json = await save();
        edit(json);
        const { dockview, p2, seen } = await restoreBlocked(json);

        expect(dockview.hasMaximizedGroup()).toBe(true);
        expect(p2.api.location.type).toBe('grid');
        expect(p2.api.isVisible).toBe(false);
        expect(dockview.isBehindMaximizedGroup(p2.group)).toBe(true);
        expect(seen).toEqual([]);

        dockview.exitMaximizedGroup();

        expect(p2.api.isVisible).toBe(true);
        expect(isLaidOutShown(p2.group)).toBe(true);
        expect(seen).toEqual([true]);
        dockview.dispose();
    });

    /** The grid group a blocked window returns to, hidden until then. */
    function hiddenReferenceGroup(dockview: DockviewComponent) {
        const reference = dockview.groups.find(
            (group) =>
                group.api.location.type === 'grid' &&
                !group.api.isVisible &&
                !group.api.isMaximized()
        );
        if (!reference) {
            throw new Error('no hidden grid group to return to');
        }
        return reference;
    }

    function panelGroup(dockview: DockviewComponent, id: string) {
        const panel = dockview.getGroupPanel(id);
        if (!panel) {
            throw new Error(`no panel ${id}`);
        }
        return panel.group;
    }

    // A size requested while the window opens is the size the group gets,
    // with or without the maximise. (Where the space it frees lands among
    // the other groups of a window can differ, so only the target is read.)
    test.each([
        [
            'the group a single-group window returns to',
            savedLayout,
            () => undefined,
            hiddenReferenceGroup,
        ],
        [
            'a group of a window of several groups',
            savedMultiGroupLayout,
            () => undefined,
            (dockview: DockviewComponent) => panelGroup(dockview, 'p3'),
        ],
        [
            'a group saved hidden in a window of several groups',
            savedMultiGroupLayout,
            (json: SerializedDockview) => hideInPopout(json, 'p3'),
            (dockview: DockviewComponent) => panelGroup(dockview, 'p3'),
        ],
    ])('a size requested for %s applies as without the maximise', async (_, save, edit, target) => {
        const run = async (maximise: boolean) => {
            const json = await save();
            edit(json);
            if (maximise) {
                maximiseInGrid(json, 'p1');
            }
            window.open = () => null;
            const error = jest.spyOn(console, 'error').mockImplementation();
            try {
                const dockview = createComponent();
                dockview.fromJSON(json);
                const group = target(dockview);
                group.api.setSize({ width: 200 });
                jest.runAllTimers();
                await dockview.popoutRestorationPromise;
                dockview.exitMaximizedGroup();
                const shownAfterRestore = group.api.isVisible;
                group.api.setVisible(true);
                const result = [shownAfterRestore, group.api.width];
                dockview.dispose();
                return result;
            } finally {
                error.mockRestore();
            }
        };

        const control = await run(false);
        expect(control[1]).toBe(200);
        expect(await run(true)).toEqual(control);
    });

    test('a multi-group window puts its groups where it was taken from, keeping the maximise', async () => {
        const json = await savedMultiGroupLayout();
        maximiseInGrid(json, 'p1');
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        try {
            const { dockview } = restore(json);
            const p1 = dockview.getGroupPanel('p1');

            jest.runAllTimers();
            await dockview.popoutRestorationPromise;

            expect(p1?.group.api.isMaximized()).toBe(true);
            expect(dockview.groups).toHaveLength(3);

            dockview.exitMaximizedGroup();

            expect(gridGroups(dockview)).toEqual([
                [['p1'], true],
                [['p2'], true],
                [['p3'], true],
            ]);
            dockview.dispose();
        } finally {
            error.mockRestore();
        }
    });

    test('a group saved hidden in the window stays hidden once the maximise ends', async () => {
        const json = await savedMultiGroupLayout();
        hideInPopout(json, 'p3');
        const { dockview, p2 } = await restoreBlocked(json);
        const p3 = dockview.getGroupPanel('p3');

        expect(dockview.hasMaximizedGroup()).toBe(true);
        dockview.exitMaximizedGroup();

        expect(p2.api.isVisible).toBe(true);
        expect(p3?.api.location.type).toBe('grid');
        expect(p3?.group.api.isVisible).toBe(false);
        expect(p3 && isLaidOutShown(p3.group)).toBe(false);
        dockview.dispose();
    });
});
