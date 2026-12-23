import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { SerializedDockview } from '../../dockview/dockviewComponent';
import type { EdgeGroupPinnedTabPosition } from '../../dockview/options';
import type { IContentRenderer } from '../../dockview/types';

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

function createComponent(options?: {
    pinnedTabPosition?: EdgeGroupPinnedTabPosition;
}) {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
        edgeGroupPeek: { pinnedTabPosition: options?.pinnedTabPosition },
    });
    dockview.layout(1000, 800);
    return dockview;
}

function savedLayout(
    pinnedTabPosition: EdgeGroupPinnedTabPosition | undefined
): SerializedDockview {
    const source = createComponent();
    source.addEdgeGroup('left', { id: 'left-group', pinnedTabPosition });
    source.addPanel({
        id: 'p1',
        component: 'default',
        position: { referenceGroup: 'left-group' },
    });
    const json = source.toJSON();
    source.dispose();
    expect(json.edgeGroups?.left?.pinnedTabPosition).toBe(pinnedTabPosition);
    return json;
}

describe('edge group pinned tab position', () => {
    test('a change pings onDidLayoutChange, so a saved layout picks it up', async () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', { id: 'left-group' });
        await Promise.resolve();
        const pings: string[][] = [];
        dockview.onDidLayoutChange((e) => pings.push([...e.reasons]));

        edge.setPinnedTabPosition('edge');
        await Promise.resolve();
        edge.setPinnedTabPosition('edge');
        const group = dockview.getEdgeGroupPanel('left');
        if (!group) {
            throw new Error('no left edge group');
        }
        dockview.setEdgeGroupAutoHide(group, true);
        await Promise.resolve();
        dockview.setEdgeGroupAutoHide(group, true);
        await Promise.resolve();

        expect(pings).toEqual([['edgeGroupSettings'], ['edgeGroupSettings']]);
        dockview.dispose();
    });

    test('a group setting wins over the option, and undefined clears it', () => {
        const dockview = createComponent({ pinnedTabPosition: 'edge' });
        const edge = dockview.addEdgeGroup('left', { id: 'left-group' });
        expect(edge.getPinnedTabPosition()).toBe('edge');

        edge.setPinnedTabPosition('bottom');
        expect(edge.getPinnedTabPosition()).toBe('bottom');

        edge.setPinnedTabPosition(undefined);
        expect(edge.getPinnedTabPosition()).toBe('edge');
        dockview.dispose();
    });

    test('the setter fires once per change', () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', { id: 'left-group' });
        const fired: string[] = [];
        dockview.onDidEdgeGroupPinnedTabPositionChange((g) => fired.push(g.id));

        edge.setPinnedTabPosition('edge');
        edge.setPinnedTabPosition('edge');
        edge.setPinnedTabPosition(undefined);

        expect(fired).toEqual(['left-group', 'left-group']);
        dockview.dispose();
    });

    test('the setter is a no-op for a grid group', () => {
        const dockview = createComponent();
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });
        const fired: string[] = [];
        dockview.onDidEdgeGroupPinnedTabPositionChange((g) => fired.push(g.id));

        panel.group.api.setPinnedTabPosition('edge');

        expect(fired).toEqual([]);
        expect(dockview.toJSON().edgeGroups).toBeUndefined();
        dockview.dispose();
    });

    test('fromJSON restores it onto an existing group with one event', () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', { id: 'left-group' });
        const fired: string[] = [];
        dockview.onDidEdgeGroupPinnedTabPositionChange((g) => fired.push(g.id));

        dockview.fromJSON(savedLayout('edge'));
        expect(edge.getPinnedTabPosition()).toBe('edge');
        expect(fired).toEqual(['left-group']);

        dockview.fromJSON(savedLayout('edge'));
        expect(fired).toEqual(['left-group']);

        dockview.fromJSON(savedLayout(undefined));
        expect(edge.getPinnedTabPosition()).toBe('bottom');
        expect(fired).toEqual(['left-group', 'left-group']);
        dockview.dispose();
    });

    test.each([
        ['pinned tab position', { pinnedTabPosition: 'edge' as const }],
        ['auto-hide flag', { autoHide: true }],
    ])('a restore that changes only the %s pings edgeGroupSettings', async (_, saved) => {
        const json = savedLayout(undefined);
        const left = json.edgeGroups?.left;
        if (!left) {
            throw new Error('no saved left edge group');
        }
        Object.assign(left, saved);
        const dockview = createComponent();
        dockview.addEdgeGroup('left', { id: 'left-group' });
        await Promise.resolve();
        const reasons: string[] = [];
        dockview.onDidLayoutChange((e) => reasons.push(...e.reasons));

        dockview.fromJSON(json);
        await Promise.resolve();

        expect(reasons).toContain('edgeGroupSettings');
        dockview.dispose();
    });

    test('the change is reported after the restored collapse state', () => {
        const source = createComponent();
        source
            .addEdgeGroup('left', {
                id: 'left-group',
                pinnedTabPosition: 'edge',
            })
            .collapse();
        const json = source.toJSON();
        source.dispose();

        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', { id: 'left-group' });
        edge.expand();
        const events: string[] = [];
        edge.onDidCollapsedChange(() => events.push('collapse'));
        dockview.onDidEdgeGroupPinnedTabPositionChange(() =>
            events.push('tabs')
        );

        dockview.fromJSON(json);

        expect(events).toEqual(['collapse', 'tabs']);
        dockview.dispose();
    });

    test('a title bar is mounted, and its height taken off the content box', () => {
        const dockview = createComponent();
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });
        const renderer = panel.view.content as TestPanel;
        const group = panel.group;
        const bar = document.createElement('div');

        group.model.setTitleBar({ element: bar, height: 28 });
        expect(bar.parentElement).toBe(group.element);
        expect(bar.style.height).toBe('28px');
        expect(bar.classList).toContain('dv-groupview-title-bar');
        expect(group.element.classList).toContain('dv-edge-tool-window');
        group.layout(400, 300);
        expect(renderer.sizes.at(-1)).toEqual({ width: 400, height: 272 });

        group.api.setHeaderPosition('left');
        group.layout(400, 300);
        expect(renderer.sizes.at(-1)).toEqual({ width: 400, height: 272 });

        group.model.setTitleBar(undefined);
        expect(renderer.sizes.at(-1)).toEqual({ width: 400, height: 300 });
        expect(bar.parentElement).toBeNull();
        expect(bar.classList).not.toContain('dv-groupview-title-bar');
        expect(group.element.classList).not.toContain('dv-edge-tool-window');
        dockview.dispose();
    });

    test('setEdgeGroupTitleBar mounts a title bar only on an edge group', () => {
        const dockview = createComponent();
        const gridPanel = dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        const edgePanel = dockview.addPanel({
            id: 'e',
            component: 'default',
            position: { referenceGroup: 'edge' },
        });
        const gridSpy = jest.spyOn(gridPanel.group.model, 'setTitleBar');
        const edgeSpy = jest.spyOn(edgePanel.group.model, 'setTitleBar');
        const bar = { element: document.createElement('div'), height: 28 };

        dockview.setEdgeGroupTitleBar(gridPanel.group, bar);
        dockview.setEdgeGroupTitleBar(edgePanel.group, bar);

        expect(gridSpy).not.toHaveBeenCalled();
        expect(edgeSpy).toHaveBeenCalledWith(bar, undefined);
        dockview.dispose();
    });
});
