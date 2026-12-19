import { fireEvent } from '@testing-library/dom';
import { GridviewComponent } from '../../gridview/gridviewComponent';
import { GridviewPanel } from '../../gridview/gridviewPanel';
import { Orientation } from '../../splitview/splitview';

class Panel extends GridviewPanel {
    constructor(id: string) {
        super(id, 'default');
    }
    getComponent() {
        return {
            update: () => {
                // noop
            },
            dispose: () => {
                // noop
            },
        };
    }
}

/** `a | (b over c)` in a 900x600 grid. */
function grid(options: { disableSashDoubleClick?: boolean } = {}) {
    const container = document.createElement('div');
    const gridview = new GridviewComponent(container, {
        proportionalLayout: true,
        orientation: Orientation.HORIZONTAL,
        createComponent: (o) => new Panel(o.id),
        ...options,
    });
    gridview.layout(900, 600);
    gridview.addPanel({ id: 'a', component: 'default' });
    gridview.addPanel({
        id: 'b',
        component: 'default',
        position: { referencePanel: 'a', direction: 'right' },
    });
    gridview.addPanel({
        id: 'c',
        component: 'default',
        position: { referencePanel: 'b', direction: 'below' },
    });

    const panel = (id: string) => {
        const p = gridview.getPanel(id);
        if (!p) {
            throw new Error(`no panel ${id}`);
        }
        return p;
    };
    // the root splitview's sash comes first in document order, then the
    // column's
    const sashes = () =>
        Array.from(container.querySelectorAll('.dv-sash')) as HTMLElement[];

    return { gridview, panel, sashes };
}

describe('gridview sash double-click', () => {
    test('a root sash evens its neighbours and fires one layout change', async () => {
        const { gridview, panel, sashes } = grid();
        panel('a').api.setSize({ width: 200 });
        expect([panel('a').width, panel('b').width]).toEqual([200, 700]);
        let changes = 0;
        gridview.onDidLayoutChange(() => changes++);

        fireEvent.dblClick(sashes()[0]);

        expect([panel('a').width, panel('b').width]).toEqual([450, 450]);
        // the column keeps its own split
        expect([panel('b').height, panel('c').height]).toEqual([300, 300]);
        // onDidLayoutChange is buffered to a microtask
        await Promise.resolve();
        expect(changes).toBe(1);
    });

    test('a nested sash evens its column', () => {
        const { panel, sashes } = grid();
        panel('b').api.setSize({ height: 100 });
        expect([panel('b').height, panel('c').height]).toEqual([100, 500]);

        fireEvent.dblClick(sashes()[1]);

        expect([panel('b').height, panel('c').height]).toEqual([300, 300]);
    });

    test('shift evens the row, and the nested column keeps its split', () => {
        const { panel, sashes } = grid();
        panel('a').api.setSize({ width: 200 });
        panel('b').api.setSize({ height: 100 });

        fireEvent.dblClick(sashes()[0], { shiftKey: true });

        expect([panel('a').width, panel('b').width]).toEqual([450, 450]);
        expect([panel('b').height, panel('c').height]).toEqual([100, 500]);
    });

    test('a locked grid ignores it', () => {
        const { gridview, panel, sashes } = grid();
        gridview.locked = true;
        panel('a').api.setSize({ width: 200 });

        fireEvent.dblClick(sashes()[0]);
        fireEvent.dblClick(sashes()[1], { shiftKey: true });

        expect(panel('a').width).toBe(200);
        expect([panel('b').height, panel('c').height]).toEqual([300, 300]);
    });

    test('the option turns it off for every row and column', () => {
        const { panel, sashes } = grid({ disableSashDoubleClick: true });
        panel('a').api.setSize({ width: 200 });
        panel('b').api.setSize({ height: 100 });

        fireEvent.dblClick(sashes()[0]);
        fireEvent.dblClick(sashes()[1]);

        expect(panel('a').width).toBe(200);
        expect(panel('b').height).toBe(100);
    });

    test('updateOptions reaches branches made before and after the change', () => {
        const { gridview, panel, sashes } = grid();
        gridview.updateOptions({ disableSashDoubleClick: true });

        // a new column made after the change
        gridview.addPanel({
            id: 'd',
            component: 'default',
            position: { referencePanel: 'a', direction: 'below' },
        });
        panel('a').api.setSize({ height: 100 });
        panel('b').api.setSize({ height: 100 });
        for (const sash of sashes()) {
            fireEvent.dblClick(sash);
        }
        expect(panel('a').height).toBe(100);
        expect(panel('b').height).toBe(100);

        gridview.updateOptions({ disableSashDoubleClick: false });
        for (const sash of sashes()) {
            fireEvent.dblClick(sash);
        }
        expect(panel('a').height).toBe(300);
        expect(panel('b').height).toBe(300);
    });

    test('the setting survives an orientation flip and fromJSON', () => {
        const { gridview, panel, sashes } = grid({
            disableSashDoubleClick: true,
        });

        gridview.updateOptions({ orientation: Orientation.VERTICAL });
        panel('a').api.setSize({ height: 200 });
        fireEvent.dblClick(sashes()[0]);
        expect(panel('a').height).toBe(200);

        gridview.fromJSON(gridview.toJSON());
        gridview.layout(900, 600);
        panel('a').api.setSize({ height: 200 });
        fireEvent.dblClick(sashes()[0]);
        expect(panel('a').height).toBe(200);
    });
});
