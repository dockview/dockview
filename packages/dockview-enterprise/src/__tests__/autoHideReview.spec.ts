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

describe('auto-hide review (DV-119/120/129 baseline)', () => {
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
    const addEdge = (d: DockviewComponent, pos: Pos) => {
        d.addEdgeGroup(pos, { id: `edge-${pos}`, initialSize: 200 });
        d.addPanel({
            id: `p-${pos}`,
            component: 'default',
            title: `Panel ${pos}`,
            position: { referenceGroup: `edge-${pos}`, direction: 'within' },
        });
    };
    afterEach(() => container?.remove());

    test.each(
        POSITIONS
    )('baseline: pinned %s edge group puts tabs at the bottom; unpin restores the edge', async (pos) => {
        const d = make();
        addEdge(d, pos);
        d.autoHideEdgeGroup(pos);
        const g = d.getEdgeGroupPanel(pos)!;
        expect(g.api.getHeaderPosition()).toBe(pos);
        d.api.pinEdgeGroup(pos);
        expect(g.api.isCollapsed()).toBe(false);
        expect(g.api.getHeaderPosition()).toBe('bottom');
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeTruthy();
        d.autoHideEdgeGroup(pos);
        expect(g.api.getHeaderPosition()).toBe(pos);
        d.dispose();
    });

    test('baseline: an edge group added expanded (not collapsed) docks on the next microtask', async () => {
        const d = make();
        addEdge(d, 'left');
        const g = d.getEdgeGroupPanel('left')!;
        // never collapsed: the group was added expanded
        await flush();
        expect(g.api.isCollapsed()).toBe(false);
        expect(g.api.getHeaderPosition()).toBe('bottom');
        d.dispose();
    });

    test('baseline: toJSON of a pinned group records headerPosition bottom in the group state (ignored on restore)', () => {
        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        d.api.pinEdgeGroup('left');
        const json = d.toJSON();
        const group = json.edgeGroups!.left!.group as {
            headerPosition?: string;
        };
        expect(group.headerPosition).toBe('bottom');
        expect(json.edgeGroups!.left!.collapsed).toBeUndefined();
        d.dispose();
    });

    test('baseline: fromJSON (auto-create path) of a pinned layout docks after a microtask', async () => {
        const d1 = make();
        addEdge(d1, 'left');
        d1.autoHideEdgeGroup('left');
        d1.api.pinEdgeGroup('left');
        const json = d1.toJSON();
        d1.dispose();
        container.remove();

        const d2 = make();
        d2.fromJSON(json);
        const g = d2.getEdgeGroupPanel('left')!;
        expect(g.api.isCollapsed()).toBe(false);
        // synchronously after fromJSON the chrome is not there yet: tabs on edge
        expect(g.api.getHeaderPosition()).toBe('left');
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeNull();
        await flush();
        expect(g.api.getHeaderPosition()).toBe('bottom');
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeTruthy();
        d2.dispose();
    });

    test('baseline: fromJSON onto a pre-added (empty, expanded => already docked) group keeps the chrome', async () => {
        const d1 = make();
        addEdge(d1, 'left');
        d1.autoHideEdgeGroup('left');
        d1.api.pinEdgeGroup('left');
        const json = d1.toJSON();
        d1.dispose();
        container.remove();

        const d2 = make();
        d2.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        await flush();
        // an empty, expanded auto-hide edge group is already docked
        const g = d2.getEdgeGroupPanel('left')!;
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeTruthy();
        d2.fromJSON(json);
        await flush();
        expect(g.api.isCollapsed()).toBe(false);
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeTruthy();
        d2.dispose();
    });

    test('FIXED: fromJSON collapsing a pre-added docked (empty) group tears the chrome down', async () => {
        const d0 = make();
        addEdge(d0, 'left');
        d0.autoHideEdgeGroup('left');
        const collapsedJson = d0.toJSON();
        d0.dispose();
        container.remove();

        const d = make();
        d.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        await flush();
        d.fromJSON(collapsedJson);
        await flush();
        const g = d.getEdgeGroupPanel('left')!;
        expect(g.api.isCollapsed()).toBe(true);
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeNull();
        expect(g.api.getHeaderPosition()).toBe('left');
        d.dispose();
    });

    test('FIXED: fromJSON on the same live dock (pinned -> pinned) keeps the docked chrome', async () => {
        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        d.api.pinEdgeGroup('left');
        await flush();
        const json = d.toJSON();
        d.fromJSON(json);
        await flush();
        const g = d.getEdgeGroupPanel('left')!;
        expect(g.api.isCollapsed()).toBe(false);
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeTruthy();
        expect(g.api.getHeaderPosition()).toBe('bottom');
        d.dispose();
    });

    test('baseline: fromJSON collapsing a live pinned group with panels is clean (clear() collapses first)', async () => {
        const d0 = make();
        addEdge(d0, 'left');
        d0.autoHideEdgeGroup('left');
        const collapsedJson = d0.toJSON();
        d0.dispose();
        container.remove();

        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        d.api.pinEdgeGroup('left');
        d.fromJSON(collapsedJson);
        await flush();
        const g = d.getEdgeGroupPanel('left')!;
        expect(g.api.isCollapsed()).toBe(true);
        // clear() emptied the group first, which collapsed it through the
        // component (firing onDidCollapsedChange), so this path is clean
        expect(g.element.querySelector('.dv-edge-peek-header')).toBeNull();
        expect(g.api.getHeaderPosition()).toBe('left');
        d.dispose();
    });

    test('FIXED: clicking the close button of a collapsed auto-hide strip tab closes the panel', () => {
        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        const g = d.getEdgeGroupPanel('left')!;
        const action = g.element.querySelector(
            '.dv-tab .dv-default-tab-action'
        ) as HTMLElement;
        expect(action).toBeTruthy();
        fireEvent.click(action);
        expect(d.panels.map((p) => p.id)).not.toContain('p-left');
        expect(container.querySelector('.dv-edge-peek')).toBeNull();
        d.dispose();
    });

    test('control: the same close button closes the panel on a collapsed static (non-auto-hide) edge group', () => {
        const d = make({ autoHideEdgeGroups: false });
        addEdge(d, 'left');
        d.getEdgeGroupPanel('left')!.api.collapse();
        const g = d.getEdgeGroupPanel('left')!;
        const action = g.element.querySelector(
            '.dv-tab .dv-default-tab-action'
        ) as HTMLElement;
        fireEvent.click(action);
        expect(d.panels.map((p) => p.id)).not.toContain('p-left');
        d.dispose();
    });

    test('pinned: the tab close button closes the panel', () => {
        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        d.api.pinEdgeGroup('left');
        const g = d.getEdgeGroupPanel('left')!;
        fireEvent.click(
            g.element.querySelector(
                '.dv-tab .dv-default-tab-action'
            ) as HTMLElement
        );
        expect(d.panels.map((p) => p.id)).not.toContain('p-left');
        d.dispose();
    });

    test('FIXED: the 28px docked title bar is subtracted from the content box', () => {
        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        d.api.pinEdgeGroup('left');
        const g = d.getEdgeGroupPanel('left')!;
        const panel = g.activePanel!;
        // jsdom: header offsetHeight is 0, so only the title bar is taken off.
        expect(panel.api.height).toBe(g.height - 28);
        d.autoHideEdgeGroup('left');
        d.api.pinEdgeGroup('left');
        expect(panel.api.height).toBe(g.height - 28);
        d.dispose();
    });

    test('onDidHeaderDirectionChange does not fire for top -> bottom (so a header direction listener cannot detect a top edge)', () => {
        const d = make();
        addEdge(d, 'top');
        d.autoHideEdgeGroup('top');
        const g = d.getEdgeGroupPanel('top')!;
        const spy = jest.fn();
        g.api.onDidHeaderDirectionChange(spy);
        d.api.pinEdgeGroup('top');
        expect(g.api.getHeaderPosition()).toBe('bottom');
        expect(spy).not.toHaveBeenCalled();
        d.dispose();
    });

    test('QUIRK: the per-group autoHide override is not restored onto a pre-added edge group', () => {
        const d1 = make({ autoHideEdgeGroups: false });
        addEdge(d1, 'left');
        d1.getEdgeGroup('left')!.setAutoHide(true);
        const json = d1.toJSON();
        expect(json.edgeGroups!.left!.autoHide).toBe(true);
        d1.dispose();
        container.remove();

        // auto-create path: restored
        const d2 = make({ autoHideEdgeGroups: false });
        d2.fromJSON(json);
        expect(d2.getEdgeGroup('left')!.isAutoHide()).toBe(true);
        d2.dispose();
        container.remove();

        // pre-added path (typical app flow): ignored
        const d3 = make({ autoHideEdgeGroups: false });
        d3.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        d3.fromJSON(json);
        expect(d3.getEdgeGroup('left')!.isAutoHide()).toBe(false);
        d3.dispose();
    });

    test('keyboard Delete on a collapsed auto-hide strip tab closes the panel', () => {
        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        const tab = d
            .getEdgeGroupPanel('left')!
            .element.querySelector('.dv-tab') as HTMLElement;
        fireEvent.keyDown(tab, { key: 'Delete' });
        expect(d.panels.map((p) => p.id)).not.toContain('p-left');
        d.dispose();
    });

    test('BUG: the built-in title bar does not follow a title change of the active panel', () => {
        const d = make();
        addEdge(d, 'left');
        d.autoHideEdgeGroup('left');
        d.api.pinEdgeGroup('left');
        const g = d.getEdgeGroupPanel('left')!;
        g.activePanel!.api.setTitle('Renamed');
        expect(
            g.element.querySelector('.dv-edge-peek-title')!.textContent
        ).toBe('Panel left');
        d.dispose();
    });
});
