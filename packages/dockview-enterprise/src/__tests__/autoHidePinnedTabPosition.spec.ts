import { fireEvent } from '@testing-library/dom';
import { DockviewComponent, IContentRenderer } from 'dockview-core';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {}
    layout(): void {}
    dispose(): void {}
}

type Pos = 'left' | 'right' | 'top' | 'bottom';
const POSITIONS: Pos[] = ['left', 'right', 'top', 'bottom'];
const flush = () => new Promise<void>((r) => queueMicrotask(r));

describe('DV-119: pinnedTabPosition', () => {
    let container: HTMLElement;
    const make = (extra: Partial<DockviewComponent['options']> = {}) => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const d = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            autoHideEdgeGroups: true,
            ...extra,
        });
        d.layout(1000, 1000);
        return d;
    };
    const addEdge = (
        d: DockviewComponent,
        pos: Pos,
        opts: { pinnedTabPosition?: 'bottom' | 'edge' } = {}
    ) => {
        d.addEdgeGroup(pos, { id: `edge-${pos}`, initialSize: 200, ...opts });
        d.addPanel({
            id: `p-${pos}`,
            component: 'default',
            title: `Panel ${pos}`,
            position: { referenceGroup: `edge-${pos}`, direction: 'within' },
        });
        d.autoHideEdgeGroup(pos);
    };
    afterEach(() => container?.remove());

    test.each(
        POSITIONS
    )("global 'edge': a pinned %s group keeps its tabs on its edge, never at the bottom", (pos) => {
        const d = make({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        addEdge(d, pos);
        const g = d.getEdgeGroupPanel(pos)!;
        const seen: string[] = [];
        g.api.onDidHeaderDirectionChange((e) => seen.push(e.position));
        d.api.pinEdgeGroup(pos);
        expect(g.api.getHeaderPosition()).toBe(pos);
        expect(g.element.classList.contains('dv-edge-tool-window')).toBe(true);
        expect(g.element.classList.contains(`dv-groupview-header-${pos}`)).toBe(
            true
        );
        expect(seen).toEqual([]);
        d.autoHideEdgeGroup(pos);
        expect(g.api.getHeaderPosition()).toBe(pos);
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeNull();
        d.dispose();
    });

    test("default stays 'bottom'", () => {
        const d = make();
        addEdge(d, 'left');
        d.api.pinEdgeGroup('left');
        expect(d.getEdgeGroupPanel('left')!.api.getHeaderPosition()).toBe(
            'bottom'
        );
        d.dispose();
    });

    test('per-group override wins over the global, both ways', () => {
        const d = make({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        addEdge(d, 'left', { pinnedTabPosition: 'bottom' });
        addEdge(d, 'right');
        d.api.pinEdgeGroup('left');
        d.api.pinEdgeGroup('right');
        expect(d.getEdgeGroupPanel('left')!.api.getHeaderPosition()).toBe(
            'bottom'
        );
        expect(d.getEdgeGroupPanel('right')!.api.getHeaderPosition()).toBe(
            'right'
        );
        d.dispose();
        container.remove();

        const d2 = make();
        addEdge(d2, 'top', { pinnedTabPosition: 'edge' });
        d2.api.pinEdgeGroup('top');
        expect(d2.getEdgeGroupPanel('top')!.api.getHeaderPosition()).toBe(
            'top'
        );
        d2.dispose();
    });

    test('changing the global option while pinned moves the tabs', () => {
        const d = make();
        addEdge(d, 'left');
        d.api.pinEdgeGroup('left');
        const g = d.getEdgeGroupPanel('left')!;
        expect(g.api.getHeaderPosition()).toBe('bottom');
        d.updateOptions({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        expect(g.api.getHeaderPosition()).toBe('left');
        d.updateOptions({ edgeGroupPeek: {} });
        expect(g.api.getHeaderPosition()).toBe('bottom');
        d.dispose();
    });

    test('the per-group override survives toJSON/fromJSON (auto-create and pre-added paths)', async () => {
        const d1 = make();
        addEdge(d1, 'left', { pinnedTabPosition: 'edge' });
        d1.api.pinEdgeGroup('left');
        const json = d1.toJSON();
        expect(json.edgeGroups!.left!.pinnedTabPosition).toBe('edge');
        d1.dispose();
        container.remove();

        // auto-create
        const d2 = make();
        d2.fromJSON(json);
        const g2 = d2.getEdgeGroupPanel('left')!;
        // no flash at the bottom: the header is on the edge before and after
        expect(g2.api.getHeaderPosition()).toBe('left');
        await flush();
        expect(g2.api.getHeaderPosition()).toBe('left');
        expect(g2.element.querySelector('.dv-edge-peek-header')).toBeTruthy();
        expect(d2.toJSON().edgeGroups!.left!.pinnedTabPosition).toBe('edge');
        d2.dispose();
        container.remove();

        // pre-added (the usual app flow), restored pinned
        const d3 = make();
        d3.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        await flush();
        d3.fromJSON(json);
        await flush();
        const g3 = d3.getEdgeGroupPanel('left')!;
        expect(g3.api.isCollapsed()).toBe(false);
        expect(g3.api.getHeaderPosition()).toBe('left');
        expect(g3.element.querySelector('.dv-edge-peek-header')).toBeTruthy();
        d3.dispose();
    });

    test('a layout without the override restores to inherit (clears a live override)', async () => {
        const d0 = make();
        addEdge(d0, 'left');
        const json = d0.toJSON();
        expect(json.edgeGroups!.left!.pinnedTabPosition).toBeUndefined();
        d0.dispose();
        container.remove();

        const d = make();
        addEdge(d, 'left', { pinnedTabPosition: 'edge' });
        d.fromJSON(json);
        d.api.pinEdgeGroup('left');
        expect(d.getEdgeGroupPanel('left')!.api.getHeaderPosition()).toBe(
            'bottom'
        );
        d.dispose();
    });

    test("pinned with 'edge': the tab close button still closes; peek still works after unpin", () => {
        const d = make({ edgeGroupPeek: { pinnedTabPosition: 'edge' } });
        addEdge(d, 'left');
        d.addPanel({
            id: 'p2',
            component: 'default',
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        d.api.pinEdgeGroup('left');
        const g = d.getEdgeGroupPanel('left')!;
        fireEvent.click(
            g.element.querySelector(
                '.dv-active-tab .dv-default-tab-action'
            ) as HTMLElement
        );
        expect(d.panels.map((p) => p.id)).toEqual(['p-left']);
        d.autoHideEdgeGroup('left');
        d.api.peekEdgeGroup('left', true);
        expect(container.querySelector('.dv-edge-peek')).toBeTruthy();
        d.dispose();
    });

    test('group api setPinnedTabPosition moves a pinned group at runtime', () => {
        const d = make();
        addEdge(d, 'right');
        d.api.pinEdgeGroup('right');
        const api = d.getEdgeGroup('right')!;
        const g = d.getEdgeGroupPanel('right')!;
        expect(api.getPinnedTabPosition()).toBe('bottom');
        api.setPinnedTabPosition('edge');
        expect(api.getPinnedTabPosition()).toBe('edge');
        expect(g.api.getHeaderPosition()).toBe('right');
        api.setPinnedTabPosition(undefined);
        expect(g.api.getHeaderPosition()).toBe('bottom');
        d.dispose();
    });
});
