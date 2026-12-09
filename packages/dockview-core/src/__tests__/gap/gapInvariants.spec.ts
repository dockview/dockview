import { fireEvent } from '@testing-library/dom';
import { Emitter } from '../../events';
import { Gridview, type IGridView } from '../../gridview/gridview';
import {
    type IView,
    type LayoutPriority,
    Orientation,
    Sizing,
    Splitview,
} from '../../splitview/splitview';
import type { DockviewComponent } from '../../dockview/dockviewComponent';
import {
    createDockview,
    filled,
    round2,
    clone,
} from '../__test_utils__/gapFixtures';

/**
 * Behaviour under a theme gap, stated in the unit the user sees: rendered
 * sizes. These hold today and must keep holding across the layout-model
 * change that stops carving the gap out of each view's stored size.
 */

const GAP = 10;

class GridViewMock implements IGridView {
    readonly element = document.createElement('div');
    minimumWidth = 0;
    maximumWidth = Number.POSITIVE_INFINITY;
    minimumHeight = 0;
    maximumHeight = Number.POSITIVE_INFINITY;
    width = 0;
    height = 0;

    private readonly _onDidChange = new Emitter<{
        width?: number;
        height?: number;
    }>();
    readonly onDidChange = this._onDidChange.event;

    constructor(readonly id: string) {}

    layout(width: number, height: number): void {
        this.width = width;
        this.height = height;
    }

    fire(size: { width?: number; height?: number }): void {
        this._onDidChange.fire(size);
    }

    toJSON(): object {
        return { id: this.id };
    }
}

class SplitViewMock implements IView {
    readonly element = document.createElement('div');
    size = 0;
    orthogonalSize = 0;
    visible = true;
    priority: LayoutPriority | undefined;

    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();
    readonly onDidChange = this._onDidChange.event;

    constructor(
        public minimumSize = 0,
        public maximumSize = Number.POSITIVE_INFINITY,
        public snap = false
    ) {}

    layout(size: number, orthogonalSize: number): void {
        this.size = size;
        this.orthogonalSize = orthogonalSize;
    }

    setVisible(visible: boolean): void {
        this.visible = visible;
    }

    fire(size: number): void {
        this._onDidChange.fire({ size });
    }

    dispose(): void {}
}

function gridWithRow(count: number): {
    grid: Gridview;
    views: GridViewMock[];
} {
    const grid = new Gridview(
        false,
        { separatorBorder: '' },
        Orientation.HORIZONTAL
    );
    grid.margin = GAP;
    grid.layout(1000, 1000);
    const views: GridViewMock[] = [];
    for (let i = 0; i < count; i++) {
        const view = new GridViewMock(`v${i}`);
        grid.addView(view, Sizing.Distribute, [i]);
        views.push(view);
    }
    return { grid, views };
}

const widths = (views: GridViewMock[]) => views.map((v) => round2(v.width));
const shown = (views: GridViewMock[]) => views.filter((v) => v.width > 0);

/** The visible views and the gaps between them fill `extent` exactly. */
function expectFilled(sizes: number[], extent: number): void {
    expect(filled(sizes, GAP)).toBeCloseTo(extent, 1);
}

describe('gap invariants: a gridview row', () => {
    test('fills its width through add, split, hide, show and remove', () => {
        const { grid, views } = gridWithRow(3);
        expectFilled(widths(views), 1000);

        const below = new GridViewMock('below');
        grid.addView(below, Sizing.Distribute, [1, 1]);
        expectFilled(widths(views), 1000);
        // the nested column fills the height with its own gap
        expectFilled([views[1].height, below.height], 1000);

        grid.setViewVisible([0], false);
        expectFilled(widths(shown(views)), 1000);

        grid.setViewVisible([0], true);
        expectFilled(widths(views), 1000);

        grid.removeView([1, 1]);
        expectFilled(widths(views), 1000);
        expect(views[1].height).toBe(1000);

        grid.removeView([2]);
        expectFilled(widths(views.slice(0, 2)), 1000);
        grid.dispose();
    });

    test('splitting a view orthogonally keeps its siblings, and removing the split restores it', () => {
        const { grid, views } = gridWithRow(3);
        const before = widths(views);

        const below = new GridViewMock('below');
        grid.addView(below, Sizing.Distribute, [1, 1]);
        expect(widths(views)).toEqual(before);
        expect(round2(below.width)).toBe(before[1]);

        grid.removeView([1, 1]);
        expect(widths(views)).toEqual(before);
        grid.dispose();
    });

    test('a view asking for a size gets that size, and asking again changes nothing', () => {
        const { grid, views } = gridWithRow(3);
        views[1].fire({ width: 300 });
        expect(round2(views[1].width)).toBe(300);
        expectFilled(widths(views), 1000);

        const before = widths(views);
        for (let i = 0; i < 5; i++) {
            views[1].fire({ width: views[1].width });
        }
        expect(widths(views)).toEqual(before);
        grid.dispose();
    });

    test('a nested view asking for a size on either axis gets it', () => {
        const { grid, views } = gridWithRow(3);
        const below = new GridViewMock('below');
        grid.addView(below, Sizing.Distribute, [1, 1]);

        below.fire({ height: 300 });
        expect(round2(below.height)).toBe(300);
        expectFilled([views[1].height, below.height], 1000);

        below.fire({ width: 250 });
        expect(round2(below.width)).toBe(250);
        expect(round2(views[1].width)).toBe(250);
        expectFilled(widths(views), 1000);
        grid.dispose();
    });
});

describe('gap invariants: a splitview', () => {
    let container: HTMLElement;

    beforeEach(() => {
        container = document.createElement('div');
    });

    function dragSash(sash: HTMLElement, from: number, to: number): void {
        fireEvent(
            sash,
            new MouseEvent('pointerdown', { clientX: from, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: to, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: to, clientY: 0 })
        );
    }

    const sashCenter = (sash: HTMLElement) =>
        Number.parseFloat(sash.style.left) + 2; // the sash is 4px wide (css)

    test('a sash drag keeps the views filling the width, with the sash centred in the gap', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            margin: GAP,
        });
        splitview.layout(400, 300);
        const a = new SplitViewMock();
        const b = new SplitViewMock();
        splitview.addView(a);
        splitview.addView(b);
        expect([a.size, b.size]).toEqual([195, 195]);

        const sash = container
            .getElementsByClassName('dv-sash')
            .item(0) as HTMLElement;
        expect(sashCenter(sash)).toBe(a.size + GAP / 2);

        dragSash(sash, 200, 220);
        expect([a.size, b.size]).toEqual([215, 175]);
        expectFilled([a.size, b.size], 400);
        expect(sashCenter(sash)).toBe(a.size + GAP / 2);
        splitview.dispose();
    });

    test('a snap hides the view and the rest fills the width; snapping back restores it', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            margin: GAP,
        });
        splitview.layout(400, 300);
        const a = new SplitViewMock(100, Number.POSITIVE_INFINITY, true);
        const b = new SplitViewMock();
        splitview.addView(a);
        splitview.addView(b);
        expectFilled([a.size, b.size], 400);

        const sash = container
            .getElementsByClassName('dv-sash')
            .item(0) as HTMLElement;
        dragSash(sash, 200, 0);
        expect(splitview.isViewVisible(0)).toBe(false);
        expect(b.size).toBe(400);

        dragSash(sash, 0, 200);
        expect(splitview.isViewVisible(0)).toBe(true);
        expectFilled([a.size, b.size], 400);
        expect(a.size).toBeGreaterThanOrEqual(100);
        splitview.dispose();
    });

    test('a view asking for a size gets that size', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            margin: GAP,
        });
        splitview.layout(1000, 300);
        const views = [
            new SplitViewMock(),
            new SplitViewMock(),
            new SplitViewMock(),
        ];
        for (const view of views) {
            splitview.addView(view);
        }
        views[0].fire(300);
        expect(views[0].size).toBe(300);
        views[0].fire(300);
        expect(views[0].size).toBe(300);
        expectFilled(
            views.map((v) => v.size),
            1000
        );
        splitview.dispose();
    });
});

describe('gap invariants: a dockview', () => {
    function row(ids: string[]): DockviewComponent {
        const dv = createDockview(GAP);
        dv.layout(1000, 800);
        let previous: string | undefined;
        for (const id of ids) {
            dv.addPanel({
                id,
                component: 'x',
                position: previous
                    ? { referencePanel: previous, direction: 'right' }
                    : undefined,
            });
            previous = id;
        }
        return dv;
    }

    const w = (dv: DockviewComponent, id: string) =>
        round2(dv.getGroupPanel(id)!.group.api.width);
    const h = (dv: DockviewComponent, id: string) =>
        round2(dv.getGroupPanel(id)!.group.api.height);

    test('setSize is exact and idempotent on both axes, including in a nested group', () => {
        const dv = row(['a', 'b', 'c']);
        dv.getGroupPanel('b')!.api.setSize({ width: 300 });
        expect(w(dv, 'b')).toBe(300);
        expectFilled(
            ['a', 'b', 'c'].map((id) => w(dv, id)),
            1000
        );

        const before = ['a', 'b', 'c'].map((id) => w(dv, id));
        for (let i = 0; i < 5; i++) {
            dv.getGroupPanel('b')!.api.setSize({ width: w(dv, 'b') });
        }
        expect(['a', 'b', 'c'].map((id) => w(dv, id))).toEqual(before);

        dv.addPanel({
            id: 'd',
            component: 'x',
            position: { referencePanel: 'b', direction: 'below' },
        });
        expect(['a', 'b', 'c'].map((id) => w(dv, id))).toEqual(before);
        dv.getGroupPanel('d')!.api.setSize({ height: 300 });
        expect(h(dv, 'd')).toBe(300);
        expectFilled([h(dv, 'b'), h(dv, 'd')], 800);
        dv.getGroupPanel('d')!.api.setSize({ width: 250 });
        expect(w(dv, 'd')).toBe(250);
        expect(w(dv, 'b')).toBe(250);
        expectFilled(
            ['a', 'b', 'c'].map((id) => w(dv, id)),
            1000
        );
        dv.dispose();
    });

    test('an edge group comes back to the same width after collapsing and expanding', () => {
        const dv = row(['a']);
        dv.addEdgeGroup('left', { id: 'edge', initialSize: 220 });
        dv.addPanel({
            id: 'e',
            component: 'x',
            position: { referenceGroup: 'edge' },
        });
        const edge = dv.getEdgeGroup('left')!;
        const before = round2(edge.width);
        for (let i = 0; i < 3; i++) {
            edge.collapse();
            edge.expand();
        }
        expect(round2(edge.width)).toBe(before);
        dv.dispose();
    });
});

describe('gap invariants: sizes are what is rendered', () => {
    // A view's minimum applies to the size it renders at, not to an extent
    // that still holds the view's gap share.
    test('a group constrained to a minimum width renders at that minimum', () => {
        const dv = createDockview(GAP);
        dv.layout(1000, 800);
        dv.addPanel({ id: 'a', component: 'x' });
        dv.addPanel({
            id: 'b',
            component: 'x',
            position: { referencePanel: 'a', direction: 'right' },
        });
        dv.addPanel({
            id: 'c',
            component: 'x',
            position: { referencePanel: 'b', direction: 'right' },
        });
        dv.getGroupPanel('b')!.group.api.setConstraints({ minimumWidth: 300 });
        dv.getGroupPanel('b')!.api.setSize({ width: 100 });
        const width = round2(dv.getGroupPanel('b')!.group.api.width);
        dv.dispose();
        expect(width).toBe(300);
    });

    function roundTripRow(): {
        before: number[];
        once: number[];
        twice: number[];
    } {
        const dv = createDockview(GAP);
        dv.layout(1000, 800);
        dv.addPanel({ id: 'a', component: 'x' });
        dv.addPanel({
            id: 'b',
            component: 'x',
            position: { referencePanel: 'a', direction: 'right' },
        });
        dv.addPanel({
            id: 'c',
            component: 'x',
            position: { referencePanel: 'b', direction: 'right' },
        });
        dv.getGroupPanel('b')!.api.setSize({ width: 300 });
        const sizes = () =>
            ['a', 'b', 'c'].map((id) =>
                round2(dv.getGroupPanel(id)!.group.api.width)
            );
        const before = sizes();
        dv.fromJSON(clone(dv.toJSON()));
        const once = sizes();
        dv.fromJSON(clone(dv.toJSON()));
        const twice = sizes();
        dv.dispose();
        return { before, once, twice };
    }

    test('a dockview round trip after setSize under a gap is within a pixel and then stable', () => {
        const { before, once, twice } = roundTripRow();
        for (let i = 0; i < before.length; i++) {
            expect(Math.abs(once[i] - before[i])).toBeLessThanOrEqual(1);
        }
        expect(twice).toEqual(once);
    });

    // The gap share is added on save and taken off on load, and a layout
    // that changes no room leaves the sizes alone, so a round trip is exact
    // even where the persisted extents are fractional (300px holds 306.67).
    test('a dockview round trip after setSize under a gap is exact', () => {
        const { before, once } = roundTripRow();
        expect(once).toEqual(before);
    });

    // A nested row's extents sum to the rendered size of the column that
    // holds it, which is what the column is laid out at on load, so nothing
    // has to be reconciled and the JSON comes back as it went in.
    test('a nested layout under a gap loads and saves again to the same JSON', () => {
        const dv = createDockview(GAP);
        dv.layout(1000, 800);
        dv.addPanel({ id: 'a', component: 'x' });
        dv.addPanel({
            id: 'b',
            component: 'x',
            position: { referencePanel: 'a', direction: 'right' },
        });
        dv.addPanel({
            id: 'c',
            component: 'x',
            position: { referencePanel: 'b', direction: 'below' },
        });
        dv.addPanel({
            id: 'd',
            component: 'x',
            position: { referencePanel: 'c', direction: 'right' },
        });
        dv.getGroupPanel('c')!.api.setSize({ width: 300, height: 250 });
        const saved = clone(dv.toJSON());
        const sizes = () =>
            ['a', 'b', 'c', 'd'].map((id) => {
                const api = dv.getGroupPanel(id)!.group.api;
                return [round2(api.width), round2(api.height)];
            });
        const before = sizes();

        dv.fromJSON(clone(saved));
        expect(sizes()).toEqual(before);
        expect(clone(dv.toJSON())).toEqual(saved);
        dv.dispose();
    });

    // Collapsing a branch back into its parent re-adds the children at their
    // rendered sizes, which is what the parent stores too.
    test('flattening a same-axis branch under a gap keeps the widths', () => {
        const { grid, views } = gridWithRow(2);
        const c = new GridViewMock('c');
        const d = new GridViewMock('d');
        grid.addView(c, Sizing.Distribute, [1, 1]); // column under views[1]
        grid.addView(d, Sizing.Distribute, [1, 1, 1]); // row inside that column
        const before = {
            a: round2(views[0].width),
            c: round2(c.width),
            d: round2(d.width),
        };
        expectFilled([c.width, d.width], views[1].width);

        grid.removeView([1, 0]); // the column has one child left, a row: it flattens into the root
        expect({
            a: round2(views[0].width),
            c: round2(c.width),
            d: round2(d.width),
        }).toEqual(before);
        grid.dispose();
    });
});
