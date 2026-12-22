import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        /* noop */
    }
    layout(): void {
        /* noop */
    }
    dispose(): void {
        /* noop */
    }
}

function create(laidOut = true): DockviewComponent {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
    });
    if (laidOut) {
        dockview.layout(1000, 800);
    }
    return dockview;
}

function widths(dockview: DockviewComponent): Record<string, number> {
    return Object.fromEntries(
        dockview.groups.map((g) => [g.activePanel?.id, g.api.width])
    );
}

function heights(dockview: DockviewComponent): Record<string, number> {
    return Object.fromEntries(
        dockview.groups.map((g) => [g.activePanel?.id, g.api.height])
    );
}

function group(dockview: DockviewComponent, panelId: string) {
    const panel = dockview.getGroupPanel(panelId);
    if (!panel) {
        throw new Error(`no panel ${panelId}`);
    }
    return panel.group;
}

/** A row [A | B | C] at the given widths. */
function row(dockview: DockviewComponent, a: number, c: number): void {
    dockview.addPanel({ id: 'A', component: 'default' });
    dockview.addPanel({
        id: 'B',
        component: 'default',
        position: { referencePanel: 'A', direction: 'right' },
    });
    dockview.addPanel({
        id: 'C',
        component: 'default',
        position: { referencePanel: 'B', direction: 'right' },
    });
    group(dockview, 'A').api.setSize({ width: a });
    group(dockview, 'C').api.setSize({ width: c });
}

describe('initialWidth / initialHeight take space from the reference (DV-136)', () => {
    test('the ticket scenario: B keeps 250 when D is added left of A', () => {
        const dockview = create();
        dockview.addPanel({ id: 'A', component: 'default' });
        dockview.addPanel({
            id: 'B',
            component: 'default',
            position: { referencePanel: 'A', direction: 'right' },
            initialWidth: 250,
        });
        dockview.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'B', direction: 'below' },
            initialHeight: 150,
        });
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'A', direction: 'left' },
            initialWidth: 180,
        });
        expect(widths(dockview)).toEqual({ A: 570, B: 250, C: 250, D: 180 });
        expect(heights(dockview)).toEqual({ A: 800, B: 650, C: 150, D: 800 });
    });

    test('left of a middle group takes from that group', () => {
        const dockview = create();
        row(dockview, 300, 300);
        expect(widths(dockview)).toEqual({ A: 300, B: 400, C: 300 });
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'B', direction: 'left' },
            initialWidth: 100,
        });
        expect(widths(dockview)).toEqual({ A: 300, B: 300, C: 300, D: 100 });
    });

    test('right of a middle group takes from that group', () => {
        const dockview = create();
        row(dockview, 300, 300);
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'B', direction: 'right' },
            initialWidth: 100,
        });
        expect(widths(dockview)).toEqual({ A: 300, B: 300, C: 300, D: 100 });
    });

    test('right of the first group takes from it, not from the end', () => {
        const dockview = create();
        row(dockview, 300, 300);
        dockview.addGroup({
            referencePanel: 'A',
            direction: 'right',
            initialWidth: 100,
        });
        const ws = dockview.groups.map((g) => g.api.width);
        // groups in creation order: A, B, C, new
        expect(ws).toEqual([200, 400, 300, 100]);
    });

    test('a reference at its minimum spills to the nearest groups', () => {
        const dockview = create();
        row(dockview, 450, 450);
        expect(widths(dockview)).toEqual({ A: 450, B: 100, C: 450 });
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'B', direction: 'right' },
            initialWidth: 200,
        });
        // B is at its 100px minimum; C (next to D) gives before A
        expect(widths(dockview)).toEqual({ A: 450, B: 100, C: 250, D: 200 });
    });

    test('in a column, below a middle group takes from that group', () => {
        const dockview = create();
        dockview.addPanel({ id: 'A', component: 'default' });
        dockview.addPanel({
            id: 'B',
            component: 'default',
            position: { referencePanel: 'A', direction: 'right' },
        });
        dockview.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'B', direction: 'below' },
        });
        dockview.addPanel({
            id: 'E',
            component: 'default',
            position: { referencePanel: 'C', direction: 'below' },
        });
        group(dockview, 'B').api.setSize({ height: 200 });
        group(dockview, 'E').api.setSize({ height: 200 });
        expect(heights(dockview)).toMatchObject({ B: 200, C: 400, E: 200 });

        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'B', direction: 'below' },
            initialHeight: 150,
        });
        // B gives down to its 100px minimum, then C (next to D) the rest;
        // E, at the far end, keeps its size
        expect(heights(dockview)).toMatchObject({
            B: 100,
            C: 350,
            D: 150,
            E: 200,
        });
    });

    test('adds without a size distribute', () => {
        const dockview = create();
        row(dockview, 300, 300);
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'A', direction: 'left' },
        });
        expect(widths(dockview)).toEqual({ A: 250, B: 250, C: 250, D: 250 });
    });
});

describe('group.api.setSize and absolute adds take space from the neighbours (DV-152)', () => {
    /** A row [A | B | C | D], 250 wide each. */
    function row4(dockview: DockviewComponent): void {
        dockview.addPanel({ id: 'A', component: 'default' });
        for (const [id, reference] of [
            ['B', 'A'],
            ['C', 'B'],
            ['D', 'C'],
        ]) {
            dockview.addPanel({
                id,
                component: 'default',
                position: { referencePanel: reference, direction: 'right' },
            });
        }
        expect(widths(dockview)).toEqual({ A: 250, B: 250, C: 250, D: 250 });
    }

    test('setSize on a middle group changes the group after it, not the end of the row', () => {
        const dockview = create();
        row4(dockview);
        dockview.getGroupPanel('B')?.group.api.setSize({ width: 350 });
        expect(widths(dockview)).toEqual({ A: 250, B: 350, C: 150, D: 250 });
    });

    test('an add to the left edge with initialWidth takes from the first group', () => {
        const dockview = create();
        row(dockview, 300, 300);
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { direction: 'left' },
            initialWidth: 100,
        });
        // the same as adding left of A
        expect(widths(dockview)).toEqual({ D: 100, A: 200, B: 400, C: 300 });
    });

    test('an add to the right edge with initialWidth takes from the last group', () => {
        const dockview = create();
        row(dockview, 300, 300);
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { direction: 'right' },
            initialWidth: 100,
        });
        expect(widths(dockview)).toEqual({ A: 300, B: 400, C: 200, D: 100 });
    });

    test('an add to the bottom edge of a row with initialHeight keeps the row', () => {
        const dockview = create();
        row(dockview, 300, 300);
        dockview.addPanel({
            id: 'D',
            component: 'default',
            position: { direction: 'below' },
            initialHeight: 200,
        });
        expect(heights(dockview)).toEqual({ A: 600, B: 600, C: 600, D: 200 });
        expect(widths(dockview)).toEqual({ A: 300, B: 400, C: 300, D: 1000 });
    });

    test('an add to an edge of an empty dock with initialWidth', () => {
        const dockview = create();
        dockview.addPanel({
            id: 'A',
            component: 'default',
            position: { direction: 'left' },
            initialWidth: 100,
        });
        expect(widths(dockview)).toEqual({ A: 1000 });
    });

    test('addGroup to the left edge with initialWidth takes from the first group', () => {
        const dockview = create();
        row(dockview, 300, 300);
        const added = dockview.addGroup({
            direction: 'left',
            initialWidth: 100,
        });
        expect(added.api.width).toBe(100);
        // the same as addPanel to the left edge
        expect(
            ['A', 'B', 'C'].map((id) => group(dockview, id).api.width)
        ).toEqual([200, 400, 300]);
    });

    test('addGroup to the bottom edge with initialHeight keeps the row', () => {
        const dockview = create();
        row(dockview, 300, 300);
        const added = dockview.addGroup({
            direction: 'below',
            initialHeight: 200,
        });
        expect(added.api.height).toBe(200);
        expect(
            ['A', 'B', 'C'].map((id) => group(dockview, id).api.width)
        ).toEqual([300, 400, 300]);
    });

    test('an add within a middle group with initialWidth changes the group after it', () => {
        const dockview = create();
        row4(dockview);
        dockview.addPanel({
            id: 'E',
            component: 'default',
            position: { referencePanel: 'B', direction: 'within' },
            initialWidth: 350,
        });
        expect(widths(dockview)).toEqual({ A: 250, E: 350, C: 150, D: 250 });
    });
});

describe('sizes held while the dock is too small (DV-128)', () => {
    test('a size applied once the row fits replaces the held one', () => {
        const dockview = create();
        dockview.layout(1000, 500);
        row(dockview, 333, 333);
        dockview.layout(250, 500);
        group(dockview, 'A').api.setSize({ width: 400 });
        group(dockview, 'C').api.setVisible(false);
        group(dockview, 'A').api.setSize({ width: 150 });
        expect(widths(dockview)).toEqual({ A: 150, B: 100, C: 0 });

        dockview.layout(1000, 500);
        expect(widths(dockview)).toEqual({ A: 600, B: 400, C: 0 });
    });

    test('a held size survives the root being rebuilt', () => {
        const dockview = create(false);
        dockview.addPanel({ id: 'a', component: 'default' });
        dockview.addPanel({
            id: 'b',
            component: 'default',
            position: { referencePanel: 'a', direction: 'below' },
            initialHeight: 300,
        });
        dockview.addPanel({
            id: 'c',
            component: 'default',
            position: { direction: 'right' },
        });
        dockview.layout(1000, 1000);
        expect(heights(dockview)).toEqual({ a: 700, b: 300, c: 1000 });
    });
});
