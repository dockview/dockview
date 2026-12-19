import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';
import type { SerializedGridObject } from '../../gridview/gridview';

/**
 * Changes made while the component has no size (before its first layout, or
 * laid out at 0x0 while hidden) end up as the same changes made at the real
 * size: the control.
 */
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

function create(): DockviewComponent {
    return new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
    });
}

/** Each group's id and size, in creation order. */
function sizes(dockview: DockviewComponent): string {
    return dockview.groups
        .map((g) => `${g.id}:${g.api.width}x${g.api.height}`)
        .join(' ');
}

type SizeTree =
    | number
    | undefined
    | (number | undefined | { size?: number; children: SizeTree })[];

function treeSizes(node: SerializedGridObject<unknown>): SizeTree {
    if (node.type === 'leaf') {
        return node.size;
    }
    return (node.data as SerializedGridObject<unknown>[]).map((child) =>
        child.type === 'leaf'
            ? child.size
            : { size: child.size, children: treeSizes(child) }
    );
}

/** The saved grid: its size and every node's size. */
function saved(dockview: DockviewComponent): string {
    const { grid } = dockview.toJSON();
    return JSON.stringify({
        width: grid.width,
        height: grid.height,
        root: treeSizes(grid.root),
    });
}

/** A row [A 700 | column(B 200 / C 600) 300] saved at 1000x800. */
function savedUnevenLayout() {
    const dockview = create();
    dockview.layout(1000, 800);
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
    dockview.getGroupPanel('A')?.group.api.setSize({ width: 700 });
    dockview.getGroupPanel('B')?.group.api.setSize({ height: 200 });
    const json = dockview.toJSON();
    dockview.dispose();
    return json;
}

/** Groups added with size hints next to each other. */
function addSizedPanels(dockview: DockviewComponent): void {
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
}

function addPanelBeside(
    dockview: DockviewComponent,
    id: string,
    reference: string,
    direction: 'right' | 'below' = 'right'
): void {
    dockview.addPanel({
        id,
        component: 'default',
        position: { referencePanel: reference, direction },
    });
}

describe('layout changes made before dockview has a size', () => {
    describe('before the first layout', () => {
        test('fromJSON alone keeps its splits and scales to the real size', () => {
            const json = savedUnevenLayout();

            const atSavedSize = create();
            atSavedSize.fromJSON(json);
            atSavedSize.layout(1000, 800);
            expect(sizes(atSavedSize)).toBe('1:700x800 2:300x200 3:300x600');

            const larger = create();
            larger.fromJSON(json);
            larger.layout(1200, 900);
            const control = create();
            control.layout(1200, 900);
            control.fromJSON(json);
            expect(sizes(larger)).toBe(sizes(control));

            const afterZero = create();
            afterZero.layout(0, 0);
            afterZero.fromJSON(json);
            afterZero.layout(1000, 800);
            expect(sizes(afterZero)).toBe('1:700x800 2:300x200 3:300x600');
        });

        test('fromJSON then addPanel keeps the restored splits', () => {
            const json = savedUnevenLayout();

            const control = create();
            control.layout(1000, 800);
            control.fromJSON(json);
            addPanelBeside(control, 'E', 'C');
            expect(sizes(control)).toBe(
                '1:700x800 2:300x200 3:150x600 4:150x600'
            );

            const dockview = create();
            dockview.fromJSON(json);
            addPanelBeside(dockview, 'E', 'C');
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe(sizes(control));
            expect(saved(dockview)).toBe(saved(control));
        });

        test('size hints are applied at the first layout', () => {
            const control = create();
            control.layout(1000, 800);
            addSizedPanels(control);
            expect(sizes(control)).toBe(
                '1:570x800 2:250x650 3:250x150 4:180x800'
            );

            const dockview = create();
            addSizedPanels(dockview);
            dockview.layout(1000, 800);
            expect(sizes(dockview)).toBe(sizes(control));

            // and both scale the same way
            control.layout(1200, 900);
            dockview.layout(1200, 900);
            expect(sizes(dockview)).toBe(sizes(control));
        });

        test('adds without size hints split as at full size', () => {
            const build = (dockview: DockviewComponent) => {
                dockview.addPanel({ id: 'A', component: 'default' });
                addPanelBeside(dockview, 'B', 'A');
                addPanelBeside(dockview, 'C', 'B');
                addPanelBeside(dockview, 'D', 'C', 'below');
            };
            const control = create();
            control.layout(1000, 800);
            build(control);

            const dockview = create();
            build(dockview);
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe(sizes(control));
        });

        test('group.api.setSize is applied at the first layout', () => {
            const build = (dockview: DockviewComponent) => {
                dockview.addPanel({ id: 'A', component: 'default' });
                addPanelBeside(dockview, 'B', 'A');
                addPanelBeside(dockview, 'C', 'B');
                addPanelBeside(dockview, 'D', 'C', 'below');
                dockview.getGroupPanel('B')?.group.api.setSize({ width: 450 });
                dockview.getGroupPanel('D')?.group.api.setSize({ height: 200 });
            };
            const dockview = create();
            build(dockview);
            dockview.layout(1000, 800);

            // the requested sizes hold; the other groups share the rest
            expect(sizes(dockview)).toBe(
                '1:275x800 2:450x800 3:275x600 4:275x200'
            );
        });

        test('a removal that moves a row up shares the size held for its column', () => {
            // [A | (B / (C | D))] with the column held at 300: removing B
            // moves C and D up into the root, and they share the 300
            const build = (dockview: DockviewComponent) => {
                dockview.addPanel({ id: 'A', component: 'default' });
                dockview.addPanel({
                    id: 'B',
                    component: 'default',
                    position: { referencePanel: 'A', direction: 'right' },
                    initialWidth: 300,
                });
                addPanelBeside(dockview, 'C', 'B', 'below');
                addPanelBeside(dockview, 'D', 'C');
                const b = dockview.getGroupPanel('B');
                if (b) {
                    dockview.removeGroup(b.group);
                }
            };
            const control = create();
            control.layout(1000, 800);
            build(control);
            expect(sizes(control)).toBe('1:700x800 3:150x800 4:150x800');

            const dockview = create();
            build(dockview);
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe(sizes(control));
        });

        test('edge groups keep their sizes', () => {
            const build = (dockview: DockviewComponent) => {
                dockview.addPanel({ id: 'A', component: 'default' });
                dockview.addEdgeGroup('left', {
                    id: 'edge-left',
                    initialSize: 260,
                });
                dockview.addEdgeGroup('bottom', {
                    id: 'edge-bottom',
                    initialSize: 180,
                });
                dockview.addPanel({
                    id: 'L',
                    component: 'default',
                    position: { referenceGroup: 'edge-left' },
                });
                dockview.addPanel({
                    id: 'Bt',
                    component: 'default',
                    position: { referenceGroup: 'edge-bottom' },
                });
            };
            const control = create();
            control.layout(1000, 800);
            build(control);

            const dockview = create();
            build(dockview);
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe(sizes(control));
        });
    });

    describe('laid out at 0x0 after a real size', () => {
        test('an existing layout comes back unchanged', () => {
            const json = savedUnevenLayout();
            const dockview = create();
            dockview.layout(1000, 800);
            dockview.fromJSON(json);

            dockview.layout(0, 0);
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe('1:700x800 2:300x200 3:300x600');
        });

        test('fromJSON while hidden restores the saved splits', () => {
            const dockview = create();
            dockview.layout(1000, 800);
            dockview.layout(0, 0);
            dockview.fromJSON(savedUnevenLayout());
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe('1:700x800 2:300x200 3:300x600');
        });

        test('a panel added while hidden keeps the existing splits', () => {
            const json = savedUnevenLayout();

            const control = create();
            control.layout(1000, 800);
            control.fromJSON(json);
            addPanelBeside(control, 'E', 'A', 'below');
            expect(sizes(control)).toBe(
                '1:700x400 2:300x200 3:300x600 4:700x400'
            );

            const dockview = create();
            dockview.layout(1000, 800);
            dockview.fromJSON(json);
            dockview.layout(0, 0);
            addPanelBeside(dockview, 'E', 'A', 'below');
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe(sizes(control));
        });

        test('size hints given while hidden match the same adds at full size', () => {
            const control = create();
            control.layout(1000, 800);
            addSizedPanels(control);

            const dockview = create();
            dockview.layout(1000, 800);
            dockview.layout(0, 0);
            addSizedPanels(dockview);
            dockview.layout(1000, 800);

            expect(sizes(dockview)).toBe(sizes(control));
            expect(saved(dockview)).toBe(saved(control));
        });

        test('width and height report the last real size', () => {
            const dockview = create();
            dockview.layout(1000, 800);
            dockview.layout(0, 0);
            expect(dockview.width).toBe(1000);
            expect(dockview.height).toBe(800);

            // a zero on one axis is no size either
            dockview.layout(600, 0);
            expect(dockview.width).toBe(1000);
            expect(dockview.height).toBe(800);
        });

        test('toJSON while hidden saves the real layout, not a clamped one', () => {
            const json = savedUnevenLayout();
            const dockview = create();
            dockview.layout(1000, 800);
            dockview.fromJSON(json);
            const before = saved(dockview);

            dockview.layout(0, 0);

            expect(saved(dockview)).toBe(before);
        });
    });
});
