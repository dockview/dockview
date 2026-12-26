import {
    DockviewComponent,
    type EdgeGroupPinnedTabPosition,
    type EdgeGroupPosition,
    type IContentRenderer,
} from 'dockview-core';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    readonly sizes: { width: number; height: number }[] = [];
    init(): void {
        // noop
    }
    layout(width: number, height: number): void {
        this.sizes.push({ width, height });
    }
    dispose(): void {
        // noop
    }
}

const EDGES: EdgeGroupPosition[] = ['left', 'right', 'top', 'bottom'];
const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe('pinned tab position of auto-hide edge groups', () => {
    let container: HTMLElement;
    const renderers = new Map<string, TestPanel>();

    const make = (
        extra: Partial<DockviewComponent['options']> = {}
    ): DockviewComponent => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const dockview = new DockviewComponent(container, {
            createComponent: (options) => {
                const renderer = new TestPanel();
                renderers.set(options.id, renderer);
                return renderer;
            },
            autoHideEdgeGroups: true,
            ...extra,
        });
        dockview.layout(1000, 1000);
        return dockview;
    };

    const addEdge = (
        dockview: DockviewComponent,
        position: EdgeGroupPosition,
        pinnedTabPosition?: EdgeGroupPinnedTabPosition
    ) => {
        dockview.addEdgeGroup(position, {
            id: `edge-${position}`,
            initialSize: 200,
            pinnedTabPosition,
        });
        dockview.addPanel({
            id: `p-${position}`,
            component: 'default',
            position: {
                referenceGroup: `edge-${position}`,
                direction: 'within',
            },
        });
        dockview.autoHideEdgeGroup(position);
        return dockview.getEdgeGroupPanel(position);
    };

    afterEach(() => {
        container.remove();
        renderers.clear();
    });

    test.each(
        EDGES
    )("with 'edge', a pinned %s group keeps its tabs on its edge", (position) => {
        const dockview = make({
            edgeGroupPeek: { pinnedTabPosition: 'edge' },
        });
        const group = addEdge(dockview, position);
        const moves: string[] = [];
        group?.api.onDidHeaderDirectionChange((e) => moves.push(e.position));

        dockview.pinEdgeGroup(position);
        expect(group?.api.getHeaderPosition()).toBe(position);
        expect(group?.element.classList).toContain('dv-edge-tool-window');

        dockview.autoHideEdgeGroup(position);
        expect(group?.api.getHeaderPosition()).toBe(position);
        expect(moves).toEqual([]);
        dockview.dispose();
    });

    test('tabs go to the bottom by default', () => {
        const dockview = make();
        const group = addEdge(dockview, 'left');

        dockview.pinEdgeGroup('left');

        expect(group?.api.getHeaderPosition()).toBe('bottom');
        dockview.dispose();
    });

    test("a group's own setting wins over the option", () => {
        const dockview = make({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        const left = addEdge(dockview, 'left', 'bottom');
        const right = addEdge(dockview, 'right');

        dockview.pinEdgeGroup('left');
        dockview.pinEdgeGroup('right');

        expect(left?.api.getHeaderPosition()).toBe('bottom');
        expect(right?.api.getHeaderPosition()).toBe('right');
        dockview.dispose();
    });

    test('changing the option moves the tabs of a pinned group', () => {
        const dockview = make();
        const group = addEdge(dockview, 'left');
        dockview.pinEdgeGroup('left');

        dockview.updateOptions({
            edgeGroupPeek: { pinnedTabPosition: 'edge' },
        });
        expect(group?.api.getHeaderPosition()).toBe('left');

        dockview.updateOptions({ edgeGroupPeek: {} });
        expect(group?.api.getHeaderPosition()).toBe('bottom');
        dockview.dispose();
    });

    test('setPinnedTabPosition moves a pinned group and leaves a collapsed one', () => {
        const dockview = make();
        const right = addEdge(dockview, 'right');
        const left = addEdge(dockview, 'left');
        dockview.pinEdgeGroup('right');

        right?.api.setPinnedTabPosition('edge');
        left?.api.setPinnedTabPosition('edge');
        expect(right?.api.getPinnedTabPosition()).toBe('edge');
        expect(right?.api.getHeaderPosition()).toBe('right');
        expect(left?.api.getHeaderPosition()).toBe('left');

        right?.api.setPinnedTabPosition(undefined);
        expect(right?.api.getPinnedTabPosition()).toBe('bottom');
        expect(right?.api.getHeaderPosition()).toBe('bottom');
        dockview.dispose();
    });

    test('the title bar height is taken off the content box', () => {
        const dockview = make();
        const group = addEdge(dockview, 'bottom');
        dockview.pinEdgeGroup('bottom');
        const renderer = renderers.get('p-bottom');
        group?.layout(400, 200);

        // jsdom measures the header as 0px, so only the 28px bar is taken off
        expect(renderer?.sizes.at(-1)).toEqual({ width: 400, height: 172 });

        dockview.autoHideEdgeGroup('bottom');
        group?.layout(400, 200);
        expect(renderer?.sizes.at(-1)).toEqual({ width: 400, height: 200 });
        dockview.dispose();
    });

    test('a pinned side rail also takes the title bar off the content height', () => {
        const dockview = make({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        const group = addEdge(dockview, 'left');
        dockview.pinEdgeGroup('left');

        group?.layout(300, 600);

        expect(group?.api.getHeaderPosition()).toBe('left');
        expect(renderers.get('p-left')?.sizes.at(-1)).toEqual({
            width: 300,
            height: 572,
        });
        dockview.dispose();
    });

    const savedPinnedLeft = () => {
        const source = make();
        addEdge(source, 'left', 'edge');
        source.pinEdgeGroup('left');
        const json = source.toJSON();
        source.dispose();
        container.remove();
        expect(json.edgeGroups?.left?.pinnedTabPosition).toBe('edge');
        return json;
    };

    test('a saved group setting is restored onto a new group', async () => {
        const json = savedPinnedLeft();
        const dockview = make();

        dockview.fromJSON(json);
        const group = dockview.getEdgeGroupPanel('left');
        expect(group?.api.getHeaderPosition()).toBe('left');
        await flush();

        expect(group?.api.getHeaderPosition()).toBe('left');
        expect(
            group?.element.querySelector('.dv-edge-peek-header')
        ).toBeTruthy();
        expect(dockview.toJSON().edgeGroups?.left?.pinnedTabPosition).toBe(
            'edge'
        );
        dockview.dispose();
    });

    test('a saved group setting is restored onto an existing group', async () => {
        const json = savedPinnedLeft();
        const dockview = make();
        dockview.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        await flush();

        dockview.fromJSON(json);
        await flush();

        const group = dockview.getEdgeGroupPanel('left');
        expect(group?.api.isCollapsed()).toBe(false);
        expect(group?.api.getHeaderPosition()).toBe('left');
        expect(
            group?.element.querySelector('.dv-edge-peek-header')
        ).toBeTruthy();
        dockview.dispose();
    });

    test('restoring a collapsed layout onto a pinned group puts its strip back on its edge', () => {
        const source = make();
        addEdge(source, 'top');
        const json = source.toJSON();
        source.dispose();
        container.remove();

        const dockview = make();
        const group = addEdge(dockview, 'top', 'edge');
        dockview.pinEdgeGroup('top');
        const api = group?.api;
        if (!api) {
            throw new Error('no top edge group');
        }
        const moves: string[] = [];
        const setHeader = api.setHeaderPosition.bind(api);
        jest.spyOn(api, 'setHeaderPosition').mockImplementation((position) => {
            moves.push(position);
            setHeader(position);
        });

        dockview.fromJSON(json);

        expect(group?.api.isCollapsed()).toBe(true);
        expect(group?.api.getHeaderPosition()).toBe('top');
        expect(group?.api.getPinnedTabPosition()).toBe('bottom');
        expect(moves).toEqual(['top']);
        dockview.dispose();
    });

    test.each(
        EDGES
    )('a pinned %s group restored where it is not auto-hide has its tabs on its edge', (position) => {
        const source = make();
        addEdge(source, position);
        source.pinEdgeGroup(position);
        const json = source.toJSON();
        expect(json.edgeGroups?.[position]?.autoHide).toBeUndefined();
        expect(json.edgeGroups?.[position]?.headerPosition).toBeUndefined();
        source.dispose();
        container.remove();

        for (const existing of [false, true]) {
            const dockview = make({ autoHideEdgeGroups: false });
            if (existing) {
                addEdge(dockview, position);
            }

            dockview.fromJSON(json);

            const group = dockview.getEdgeGroupPanel(position);
            expect(group?.api.isAutoHide()).toBe(false);
            expect(group?.api.getHeaderPosition()).toBe(position);
            dockview.dispose();
            container.remove();
        }
    });

    test.each(
        EDGES
    )('a pinned %s group in a layout saved by 8.11 restores where it is not auto-hide with its tabs on its edge', (position) => {
        const source = make();
        addEdge(source, position);
        source.pinEdgeGroup(position);
        const json = source.toJSON();
        source.dispose();
        container.remove();
        // 8.11 saved the edge entry without a header position and the
        // pinned group's state with its docked tabs at the bottom
        const entry = json.edgeGroups?.[position];
        const group = entry?.group as { headerPosition?: string } | undefined;
        if (!entry || !group) {
            throw new Error('no saved edge group');
        }
        delete entry.headerPosition;
        group.headerPosition = 'bottom';

        for (const existing of [false, true]) {
            for (const reuseExistingPanels of [false, true]) {
                const dockview = make({ autoHideEdgeGroups: false });
                if (existing) {
                    addEdge(dockview, position);
                }

                dockview.fromJSON(json, { reuseExistingPanels });

                const group = dockview.getEdgeGroupPanel(position);
                expect(group?.api.isAutoHide()).toBe(false);
                expect(group?.api.getHeaderPosition()).toBe(position);
                expect(
                    dockview.toJSON().edgeGroups?.[position]?.headerPosition
                ).toBeUndefined();
                dockview.dispose();
                container.remove();
            }
        }
    });

    test.each(
        EDGES
    )('a pinned %s group restored into a new dock saves its edge before and after it docks', async (position) => {
        const source = make();
        addEdge(source, position);
        source.pinEdgeGroup(position);
        const json = source.toJSON();
        source.dispose();
        container.remove();

        const dockview = make();
        dockview.fromJSON(json);
        const group = dockview.getEdgeGroupPanel(position);
        // the controller docks a group added during the restore a microtask later
        expect(group?.api.getHeaderPosition()).toBe(position);
        expect(
            dockview.toJSON().edgeGroups?.[position]?.headerPosition
        ).toBeUndefined();

        await flush();

        expect(group?.api.isCollapsed()).toBe(false);
        expect(group?.api.getHeaderPosition()).toBe('bottom');
        expect(
            dockview.toJSON().edgeGroups?.[position]?.headerPosition
        ).toBeUndefined();
        dockview.dispose();
    });

    test.each(
        EDGES
    )('a pinned %s group keeps its docked tabs when a layout without a header position restores onto it', async (position) => {
        const dockview = make();
        const group = addEdge(dockview, position);
        dockview.pinEdgeGroup(position);
        const json = dockview.toJSON();
        delete json.edgeGroups?.[position]?.headerPosition;
        for (const reuseExistingPanels of [false, true]) {
            dockview.fromJSON(json, { reuseExistingPanels });
            await flush();

            expect(group?.api.isCollapsed()).toBe(false);
            expect(group?.api.getHeaderPosition()).toBe('bottom');
        }
        dockview.dispose();
    });

    test('other option changes leave a header position the app set', () => {
        const dockview = make();
        const group = addEdge(dockview, 'left');
        dockview.pinEdgeGroup('left');

        group?.api.setHeaderPosition('top');
        dockview.updateOptions({ disableFloatingGroups: true });

        expect(group?.api.getHeaderPosition()).toBe('top');
        dockview.dispose();
    });

    test('restoring a pinned layout onto a pinned group keeps one title bar', () => {
        const dockview = make({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        const group = addEdge(dockview, 'top');
        dockview.pinEdgeGroup('top');

        dockview.fromJSON(dockview.toJSON());

        expect(group?.api.getHeaderPosition()).toBe('top');
        expect(
            group?.element.querySelectorAll('.dv-edge-peek-header')
        ).toHaveLength(1);
        dockview.dispose();
    });

    test('a restore that turns auto-hide on docks with the saved tab position', () => {
        const source = make();
        addEdge(source, 'left', 'edge')?.api.setAutoHide(true);
        source.pinEdgeGroup('left');
        const json = source.toJSON();
        expect(json.edgeGroups?.left?.autoHide).toBe(true);
        source.dispose();
        container.remove();

        const dockview = make({ autoHideEdgeGroups: false });
        dockview.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        dockview.addPanel({
            id: 'p-left',
            component: 'default',
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        const group = dockview.getEdgeGroupPanel('left');
        group?.api.expand();
        const moves: string[] = [];
        group?.api.onDidHeaderDirectionChange((e) => moves.push(e.position));

        expect(group?.api.isAutoHide()).toBe(false);
        expect(group?.api.isCollapsed()).toBe(false);

        dockview.fromJSON(json);

        expect(group?.api.isAutoHide()).toBe(true);
        expect(group?.element.classList).toContain('dv-edge-tool-window');
        expect(group?.api.getHeaderPosition()).toBe('left');
        expect(moves).toEqual([]);
        dockview.dispose();
    });

    test('a restore that turns auto-hide on for an empty group moves no tabs', () => {
        const source = make();
        addEdge(source, 'left', 'edge')?.api.setAutoHide(true);
        source.pinEdgeGroup('left');
        const json = source.toJSON();
        source.dispose();
        container.remove();

        const dockview = make({ autoHideEdgeGroups: false });
        dockview.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        const group = dockview.getEdgeGroupPanel('left');
        group?.api.expand();
        const moves: string[] = [];
        group?.api.onDidHeaderDirectionChange((e) => moves.push(e.position));
        // the saved layout is an expanded, empty edge group
        const saved = json.edgeGroups?.left;
        if (!saved?.group) {
            throw new Error('no saved left edge group');
        }
        json.panels = {};
        saved.group.views = [];
        saved.group.activeView = undefined;
        saved.collapsed = false;

        dockview.fromJSON(json);

        expect(group?.api.isAutoHide()).toBe(true);
        expect(group?.api.getHeaderPosition()).toBe('left');
        expect(moves).toEqual([]);
        dockview.dispose();
    });

    test("switching a pinned top group's tabs re-anchors its always panels", () => {
        const dockview = make();
        const group = addEdge(dockview, 'top');
        dockview.addPanel({
            id: 'always',
            component: 'default',
            renderer: 'always',
            position: { referenceGroup: 'edge-top', direction: 'within' },
        });
        dockview.pinEdgeGroup('top');
        const reposition = jest.spyOn(dockview, 'repositionPanelOverlay');

        group?.api.setPinnedTabPosition('edge');

        expect(group?.api.getHeaderPosition()).toBe('top');
        expect(reposition).toHaveBeenCalledWith(
            dockview.getGroupPanel('always'),
            false
        );
        dockview.dispose();
    });

    test('turning auto-hide off removes the pinned chrome', () => {
        const dockview = make({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        const group = addEdge(dockview, 'left');
        dockview.pinEdgeGroup('left');
        expect(group?.element.classList).toContain('dv-edge-tool-window');

        group?.api.setAutoHide(false);

        expect(group?.element.classList).not.toContain('dv-edge-tool-window');
        expect(group?.element.querySelector('.dv-edge-peek-header')).toBeNull();
        expect(group?.api.getHeaderPosition()).toBe('left');
        expect(renderers.get('p-left')?.sizes.at(-1)?.height).toBe(
            group?.height
        );
        dockview.dispose();
    });

    test('a layout saved without a setting clears the group setting', () => {
        const source = make();
        addEdge(source, 'left');
        const json = source.toJSON();
        expect(json.edgeGroups?.left?.pinnedTabPosition).toBeUndefined();
        source.dispose();
        container.remove();

        const dockview = make();
        const group = addEdge(dockview, 'left', 'edge');
        dockview.fromJSON(json);
        dockview.pinEdgeGroup('left');

        expect(group?.api.getHeaderPosition()).toBe('bottom');
        dockview.dispose();
    });
    test('removing a pinned empty group removes its title bar', async () => {
        const dockview = make();
        dockview.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        const group = dockview.getEdgeGroupPanel('left');
        await flush();
        const bar = group?.element.querySelector('.dv-edge-peek-header');
        expect(bar).toBeTruthy();

        dockview.removeEdgeGroup('left');

        expect(bar?.parentElement).toBeNull();
        expect(group?.element.classList).not.toContain('dv-edge-tool-window');
        dockview.dispose();
    });

    test('pinning lays the panel out only at the docked size', () => {
        const dockview = make();
        const group = addEdge(dockview, 'left');
        // jsdom measures 0px, so give the header an extent: the tabs move
        // from a 30px rail on the left to a 30px row at the bottom
        const header = group?.element.querySelector(
            '.dv-tabs-and-actions-container'
        );
        if (!header) {
            throw new Error('no header');
        }
        Object.defineProperty(header, 'offsetWidth', { value: 30 });
        Object.defineProperty(header, 'offsetHeight', { value: 30 });
        const renderer = renderers.get('p-left');
        renderer?.sizes.splice(0);

        dockview.pinEdgeGroup('left');

        // the first layout is the shell's, before the group docks
        const sizes = renderer?.sizes.slice(1);
        expect(sizes?.length).toBeGreaterThan(0);
        for (const size of sizes ?? []) {
            expect(size).toEqual({ width: 200, height: 1000 - 30 - 28 });
        }
        dockview.dispose();
    });

    test('turning auto-hide off lays the panel out only at its final size', () => {
        const dockview = make();
        const group = addEdge(dockview, 'left');
        // the tabs move from a 30px row at the bottom back to a 30px rail
        const header = group?.element.querySelector(
            '.dv-tabs-and-actions-container'
        );
        if (!header) {
            throw new Error('no header');
        }
        Object.defineProperty(header, 'offsetWidth', { value: 30 });
        Object.defineProperty(header, 'offsetHeight', { value: 30 });
        dockview.pinEdgeGroup('left');
        const renderer = renderers.get('p-left');
        renderer?.sizes.splice(0);

        group?.api.setAutoHide(false);

        expect(renderer?.sizes).toEqual([{ width: 170, height: 1000 }]);
        dockview.dispose();
    });
});
