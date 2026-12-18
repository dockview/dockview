import { DockviewComponent } from '../../dockview/dockviewComponent';
import { IContentRenderer } from '../../dockview/types';

/**
 * DV-128: changes made while the component has no size (0x0, before the first
 * layout or while hidden) must end up the same as the same changes made at
 * the real size (the "control"). DV-136: an `initialWidth` / `initialHeight`
 * add takes its space from the reference group first.
 */
class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {}
    layout(): void {}
    dispose(): void {}
}

function create(): DockviewComponent {
    const container = document.createElement('div');
    return new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
    });
}

function snap(dv: DockviewComponent) {
    const groups = dv.groups
        .map((g) => `${g.id}:${g.api.width}x${g.api.height}`)
        .join(' ');
    return groups;
}

function treeSizes(node: any): any {
    if (node.type === 'leaf') return node.size;
    return node.data.map((c: any) =>
        c.type === 'leaf' ? c.size : { size: c.size, children: treeSizes(c) }
    );
}

function serial(dv: DockviewComponent) {
    const j = dv.toJSON();
    return JSON.stringify({
        w: j.grid.width,
        h: j.grid.height,
        root: treeSizes(j.grid.root),
        edge: (j as any).edgeGroups
            ? Object.fromEntries(
                  Object.entries((j as any).edgeGroups).map(([k, v]: any) => [
                      k,
                      v?.size,
                  ])
              )
            : undefined,
    });
}

const log: string[] = [];
function record(label: string, dv: DockviewComponent) {
    log.push(`${label.padEnd(40)} ${snap(dv)}  | ${serial(dv)}`);
}

/** Build a row [A 700 | column(B 200 / C 600) 300] at 1000x800, return JSON. */
function buildUnevenSaved() {
    const dv = create();
    dv.layout(1000, 800);
    dv.addPanel({ id: 'A', component: 'default' });
    dv.addPanel({
        id: 'B',
        component: 'default',
        position: { referencePanel: 'A', direction: 'right' },
    });
    dv.addPanel({
        id: 'C',
        component: 'default',
        position: { referencePanel: 'B', direction: 'below' },
    });
    dv.panels.find((p) => p.id === 'A')!.group.api.setSize({ width: 700 });
    dv.panels.find((p) => p.id === 'B')!.group.api.setSize({ height: 200 });
    record('saved source @1000x800', dv);
    const json = dv.toJSON();
    dv.dispose();
    return json;
}

describe('zero-size-first layout', () => {
    test('a. fromJSON uneven splits', () => {
        const json = buildUnevenSaved();

        const control = create();
        control.layout(1000, 800);
        control.fromJSON(json);
        record('a control after fromJSON @1000x800', control);
        control.layout(1200, 900);
        record('a control @1200x900', control);

        const zero = create();
        zero.fromJSON(json);
        record('a zero: after fromJSON (no layout)', zero);
        zero.layout(1000, 800);
        record('a zero: then @1000x800', zero);
        zero.layout(1200, 900);
        record('a zero: then @1200x900', zero);

        const zero00 = create();
        zero00.layout(0, 0);
        zero00.fromJSON(json);
        record('a zero(0,0): after fromJSON', zero00);
        zero00.layout(1000, 800);
        record('a zero(0,0): then @1000x800', zero00);

        // first real size differs from saved size
        const zeroBig = create();
        zeroBig.fromJSON(json);
        zeroBig.layout(1200, 900);
        record('a zero: fromJSON then direct @1200x900', zeroBig);
        const ctlBig = create();
        ctlBig.layout(1200, 900);
        ctlBig.fromJSON(json);
        record('a control: @1200x900 then fromJSON', ctlBig);

        // a2: restore at zero, then add a panel at zero
        const a2 = create();
        a2.fromJSON(json);
        a2.addPanel({
            id: 'E',
            component: 'default',
            position: { referencePanel: 'C', direction: 'right' },
        });
        a2.layout(1000, 800);
        record('a2 zero: fromJSON + add E, then @1000x800', a2);
        const a2c = create();
        a2c.layout(1000, 800);
        a2c.fromJSON(json);
        a2c.addPanel({
            id: 'E',
            component: 'default',
            position: { referencePanel: 'C', direction: 'right' },
        });
        record('a2 control: same @1000x800', a2c);

        // restored layout alone survives the zero window
        expect(snap(zero)).toBe('1:840x900 2:360x225 3:360x675');
        expect(snap(zero00)).toBe('1:700x800 2:300x200 3:300x600');
        expect(snap(zeroBig)).toBe(snap(ctlBig));
        // a2: restore and add at zero keeps the restored splits
        expect(snap(a2c)).toBe('1:700x800 2:300x200 3:150x600 4:150x600');
        expect(snap(a2)).toBe(snap(a2c));
        expect(serial(a2)).toBe(serial(a2c));
    });

    function buildB(dv: DockviewComponent) {
        dv.addPanel({ id: 'A', component: 'default' });
        dv.addPanel({
            id: 'B',
            component: 'default',
            position: { referencePanel: 'A', direction: 'right' },
            initialWidth: 250,
        });
        dv.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'B', direction: 'below' },
            initialHeight: 150,
        });
        dv.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'A', direction: 'left' },
            initialWidth: 180,
        });
    }

    test('b. addPanel with initialWidth/initialHeight', () => {
        const control = create();
        control.layout(1000, 800);
        buildB(control);
        record('b control @1000x800', control);
        expect(snap(control)).toBe('1:570x800 2:250x650 3:250x150 4:180x800');
        control.layout(1200, 900);
        record('b control @1200x900', control);

        const zero = create();
        buildB(zero);
        record('b zero: before layout', zero);
        zero.layout(1000, 800);
        record('b zero: then @1000x800', zero);
        expect(snap(zero)).toBe('1:570x800 2:250x650 3:250x150 4:180x800');
        zero.layout(1200, 900);
        record('b zero: then @1200x900', zero);
        // DV-136: D takes its 180px from A, its neighbour; B keeps 250
        expect(snap(control)).toBe('1:684x900 2:300x731 3:300x169 4:216x900');
        // DV-128: the size hints survive the zero-size window
        expect(snap(zero)).toBe(snap(control));
    });

    function buildC(dv: DockviewComponent) {
        dv.addPanel({ id: 'A', component: 'default' });
        dv.addPanel({
            id: 'B',
            component: 'default',
            position: { referencePanel: 'A', direction: 'right' },
        });
        dv.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'B', direction: 'right' },
        });
        dv.addPanel({
            id: 'D',
            component: 'default',
            position: { referencePanel: 'C', direction: 'below' },
        });
    }

    test('c. addPanel default split', () => {
        const control = create();
        control.layout(1000, 800);
        buildC(control);
        record('c control @1000x800', control);

        const zero = create();
        buildC(zero);
        record('c zero: before layout', zero);
        zero.layout(1000, 800);
        record('c zero: then @1000x800', zero);
        expect(snap(zero)).toBe(snap(control));
    });

    test('d. sized, hidden (layout 0,0), mutate, restored', () => {
        const json = buildUnevenSaved();

        // d1: addPanel while hidden via layout(0,0)
        const d1 = create();
        d1.layout(1000, 800);
        d1.layout(0, 0);
        buildB(d1);
        record('d1 hidden(0,0) addPanel', d1);
        d1.layout(1000, 800);
        record('d1 restored @1000x800', d1);

        // d2: fromJSON while hidden via layout(0,0)
        const d2 = create();
        d2.layout(1000, 800);
        d2.layout(0, 0);
        d2.fromJSON(json);
        record('d2 hidden(0,0) fromJSON', d2);
        d2.layout(1000, 800);
        record('d2 restored @1000x800', d2);

        // d3: existing uneven layout, hidden, restored (no mutation)
        const d3 = create();
        d3.layout(1000, 800);
        d3.fromJSON(json);
        d3.layout(0, 0);
        record('d3 existing, hidden(0,0)', d3);
        d3.layout(1000, 800);
        record('d3 restored @1000x800', d3);

        // d4: browser-like - no layout(0,0) (RO skips hidden); mutate at stale size
        const d4 = create();
        d4.layout(1000, 800);
        buildB(d4);
        record('d4 no-0,0 addPanel (stale 1000x800)', d4);
        d4.layout(1000, 800);
        record('d4 "restored" @1000x800', d4);

        const d5 = create();
        d5.layout(1000, 800);
        d5.fromJSON(json);
        d5.layout(1000, 800);
        record('d5 no-0,0 fromJSON then @1000x800', d5);

        // d6: d3 + mutation while hidden: existing layout, hidden, add a panel, restore
        const d6 = create();
        d6.layout(1000, 800);
        d6.fromJSON(json);
        d6.layout(0, 0);
        d6.addPanel({
            id: 'E',
            component: 'default',
            position: { referencePanel: 'A', direction: 'below' },
        });
        d6.layout(1000, 800);
        record('d6 existing+hidden(0,0)+add E, restored', d6);
        const d6c = create();
        d6c.layout(1000, 800);
        d6c.fromJSON(json);
        d6c.addPanel({
            id: 'E',
            component: 'default',
            position: { referencePanel: 'A', direction: 'below' },
        });
        record('d6 control add E @1000x800', d6c);
        expect(snap(d3)).toBe('1:700x800 2:300x200 3:300x600'); // fine
        expect(snap(d2)).toBe('1:700x800 2:300x200 3:300x600'); // fine
        // a change while hidden at 0 keeps the existing 700/300 split
        expect(snap(d6c)).toBe('1:700x400 2:300x200 3:300x600 4:700x400');
        expect(snap(d6)).toBe(snap(d6c));
        // sizes asked for while hidden at 0 match the same adds at full size
        expect(snap(d1)).toBe(snap(d4));
        expect(serial(d1)).toBe(serial(d4));
    });

    test('e. edge groups with explicit size', () => {
        const build = (dv: DockviewComponent) => {
            dv.addPanel({ id: 'A', component: 'default' });
            dv.addEdgeGroup('left', { id: 'edge-left', initialSize: 260 });
            dv.addEdgeGroup('bottom', { id: 'edge-bottom', initialSize: 180 });
            dv.addPanel({
                id: 'L',
                component: 'default',
                position: { referenceGroup: 'edge-left' },
            });
            dv.addPanel({
                id: 'Bt',
                component: 'default',
                position: { referenceGroup: 'edge-bottom' },
            });
        };
        const control = create();
        control.layout(1000, 800);
        build(control);
        record('e control @1000x800', control);

        const zero = create();
        build(zero);
        record('e zero: before layout', zero);
        zero.layout(1000, 800);
        record('e zero: then @1000x800', zero);

        // edge group save/restore at zero
        const json = control.toJSON();
        const zj = create();
        zj.fromJSON(json);
        zj.layout(1000, 800);
        record('e zero: fromJSON(control) then @1000x800', zj);
        expect(snap(zero)).toBe(snap(control));
    });
});
