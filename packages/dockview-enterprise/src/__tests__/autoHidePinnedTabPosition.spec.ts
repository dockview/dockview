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

    test('a saved group setting is restored onto a new or an existing group', async () => {
        const source = make();
        addEdge(source, 'left', 'edge');
        source.pinEdgeGroup('left');
        const json = source.toJSON();
        expect(json.edgeGroups?.left?.pinnedTabPosition).toBe('edge');
        source.dispose();
        container.remove();

        const created = make();
        created.fromJSON(json);
        const createdGroup = created.getEdgeGroupPanel('left');
        expect(createdGroup?.api.getHeaderPosition()).toBe('left');
        await flush();
        expect(createdGroup?.api.getHeaderPosition()).toBe('left');
        expect(
            createdGroup?.element.querySelector('.dv-edge-peek-header')
        ).toBeTruthy();
        expect(created.toJSON().edgeGroups?.left?.pinnedTabPosition).toBe(
            'edge'
        );
        created.dispose();
        container.remove();

        const existing = make();
        existing.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        await flush();
        existing.fromJSON(json);
        await flush();
        const existingGroup = existing.getEdgeGroupPanel('left');
        expect(existingGroup?.api.isCollapsed()).toBe(false);
        expect(existingGroup?.api.getHeaderPosition()).toBe('left');
        expect(
            existingGroup?.element.querySelector('.dv-edge-peek-header')
        ).toBeTruthy();
        existing.dispose();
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
});
