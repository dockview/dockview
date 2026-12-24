import {
    DockviewComponent,
    type DockviewOptions,
    type EdgeGroupPosition,
    type IContentRenderer,
} from 'dockview-core';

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

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

/**
 * Changing `autoHideEdgeGroups` at runtime acts on each edge group without a
 * per-group flag as `api.setAutoHide()` would.
 */
describe('changing the autoHideEdgeGroups option', () => {
    let container: HTMLElement;
    const docks: DockviewComponent[] = [];

    const make = (
        autoHideEdgeGroups: DockviewOptions['autoHideEdgeGroups']
    ): DockviewComponent => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const d = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            autoHideEdgeGroups,
        });
        d.layout(1000, 1000);
        docks.push(d);
        return d;
    };

    const addEdge = (
        d: DockviewComponent,
        position: EdgeGroupPosition,
        autoHide?: boolean
    ) => {
        d.addEdgeGroup(position, {
            id: `edge-${position}`,
            initialSize: 200,
            autoHide,
        });
        d.addPanel({
            id: `p-${position}`,
            component: 'default',
            position: {
                referenceGroup: `edge-${position}`,
                direction: 'within',
            },
        });
        const group = d.getEdgeGroupPanel(position);
        if (!group) {
            throw new Error(`no ${position} edge group`);
        }
        return group;
    };

    const titleBars = (d: DockviewComponent, position: EdgeGroupPosition) =>
        d
            .getEdgeGroupPanel(position)
            ?.element.querySelectorAll('.dv-edge-peek-header').length;

    const peekShown = () => document.querySelector('.dv-edge-peek') !== null;

    afterEach(() => {
        for (const d of docks.splice(0)) {
            d.dispose();
        }
        document.body.innerHTML = '';
    });

    test('turning it off undocks a pinned group', async () => {
        const d = make(true);
        const group = addEdge(d, 'left');
        await flush();
        expect(group.api.isCollapsed()).toBe(false);
        expect(group.api.getHeaderPosition()).toBe('bottom');
        expect(titleBars(d, 'left')).toBe(1);

        d.updateOptions({ autoHideEdgeGroups: false });

        expect(group.api.isAutoHide()).toBe(false);
        expect(group.api.isCollapsed()).toBe(false);
        expect(group.api.getHeaderPosition()).toBe('left');
        expect(titleBars(d, 'left')).toBe(0);

        const json = d.toJSON();
        expect(json.edgeGroups?.left?.headerPosition).toBeUndefined();
        const target = make(false);
        target.fromJSON(json);
        await flush();
        const restored = target.getEdgeGroupPanel('left');
        expect(restored?.api.isCollapsed()).toBe(false);
        expect(restored?.api.getHeaderPosition()).toBe('left');
        expect(titleBars(target, 'left')).toBe(0);
    });

    test('turning it off closes a peek', async () => {
        const d = make(true);
        const group = addEdge(d, 'right');
        d.autoHideEdgeGroup('right');
        d.peekEdgeGroup('right', true);
        expect(group.api.isPeeking()).toBe(true);
        expect(peekShown()).toBe(true);

        d.updateOptions({ autoHideEdgeGroups: false });

        expect(group.api.isPeeking()).toBe(false);
        expect(peekShown()).toBe(false);
        expect(group.api.isCollapsed()).toBe(true);
        expect(group.api.getHeaderPosition()).toBe('right');
        expect(titleBars(d, 'right')).toBe(0);
    });

    test('turning it on docks an expanded group', async () => {
        const d = make(false);
        const group = addEdge(d, 'left');
        await flush();
        expect(group.api.getHeaderPosition()).toBe('left');
        expect(titleBars(d, 'left')).toBe(0);

        d.updateOptions({ autoHideEdgeGroups: true });

        expect(group.api.isAutoHide()).toBe(true);
        expect(group.api.isCollapsed()).toBe(false);
        expect(group.api.getHeaderPosition()).toBe('bottom');
        expect(titleBars(d, 'left')).toBe(1);

        const json = d.toJSON();
        const target = make(true);
        target.fromJSON(json);
        await flush();
        const restored = target.getEdgeGroupPanel('left');
        expect(restored?.api.isCollapsed()).toBe(false);
        expect(restored?.api.getHeaderPosition()).toBe('bottom');
        expect(titleBars(target, 'left')).toBe(1);
        expect(target.toJSON().edgeGroups?.left).toEqual(json.edgeGroups?.left);
    });

    test('turning it on leaves a collapsed group collapsed and undocked', async () => {
        const d = make(false);
        const group = addEdge(d, 'top');
        group.api.collapse();
        await flush();

        d.updateOptions({ autoHideEdgeGroups: true });

        expect(group.api.isCollapsed()).toBe(true);
        expect(group.api.getHeaderPosition()).toBe('top');
        expect(titleBars(d, 'top')).toBe(0);
    });

    test('a group with its own flag keeps it', async () => {
        const d = make(false);
        const pinned = addEdge(d, 'left', true);
        const plain = addEdge(d, 'right', false);
        await flush();
        expect(pinned.api.getHeaderPosition()).toBe('bottom');

        d.updateOptions({ autoHideEdgeGroups: true });
        expect(plain.api.isAutoHide()).toBe(false);
        expect(plain.api.getHeaderPosition()).toBe('right');
        expect(titleBars(d, 'right')).toBe(0);

        d.updateOptions({ autoHideEdgeGroups: false });
        expect(pinned.api.isAutoHide()).toBe(true);
        expect(pinned.api.getHeaderPosition()).toBe('bottom');
        expect(titleBars(d, 'left')).toBe(1);
    });

    test('a per-edge change acts only on the edges it changes', async () => {
        const d = make({ left: true });
        const left = addEdge(d, 'left');
        const right = addEdge(d, 'right');
        await flush();
        expect(left.api.getHeaderPosition()).toBe('bottom');
        expect(right.api.getHeaderPosition()).toBe('right');

        d.updateOptions({ autoHideEdgeGroups: { left: true, right: true } });
        expect(left.api.getHeaderPosition()).toBe('bottom');
        expect(titleBars(d, 'left')).toBe(1);
        expect(right.api.getHeaderPosition()).toBe('bottom');
        expect(titleBars(d, 'right')).toBe(1);

        d.updateOptions({ autoHideEdgeGroups: { right: true } });
        expect(left.api.getHeaderPosition()).toBe('left');
        expect(titleBars(d, 'left')).toBe(0);
        expect(right.api.getHeaderPosition()).toBe('bottom');
    });

    test('fires onDidEdgeGroupAutoHideChange for each group whose auto-hide changes', async () => {
        const d = make({ left: true });
        const left = addEdge(d, 'left');
        const right = addEdge(d, 'right');
        const top = addEdge(d, 'top', true);
        await flush();
        const fired: string[] = [];
        d.onDidEdgeGroupAutoHideChange((group) => fired.push(group.id));

        d.updateOptions({ autoHideEdgeGroups: true });
        expect(fired).toEqual([right.id]);

        fired.length = 0;
        d.updateOptions({ theme: undefined });
        expect(fired).toEqual([]);

        d.updateOptions({ autoHideEdgeGroups: false });
        expect(fired.sort()).toEqual([left.id, right.id].sort());
        expect(fired).not.toContain(top.id);
    });
});
