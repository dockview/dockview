import { fireEvent } from '@testing-library/dom';
import { Paneview } from '../../paneview/paneview';
import { PaneviewComponent } from '../../paneview/paneviewComponent';
import { Orientation, type SashSettings } from '../../splitview/splitview';
import type { IPanePart } from '../../paneview/paneviewPanel';

class Body implements IPanePart {
    readonly element = document.createElement('div');
    init(): void {
        // noop
    }
    update(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

/** Panes a (expanded), b (collapsed) and c (expanded) in a 300x600 paneview. */
function createPaneview(options: { disableSashDoubleClick?: boolean } = {}) {
    const container = document.createElement('div');
    const paneview = new PaneviewComponent(container, {
        createComponent: () => new Body(),
        ...options,
    });
    paneview.layout(300, 600);
    for (const [id, isExpanded] of [
        ['a', true],
        ['b', false],
        ['c', true],
    ] as const) {
        paneview.addPanel({ id, component: 'default', title: id, isExpanded });
    }

    const heights = () => paneview.panels.map((panel) => panel.height);
    const sashes = () =>
        Array.from(container.querySelectorAll('.dv-sash')) as HTMLElement[];
    let changes = 0;
    paneview.onDidLayoutChange(() => changes++);

    return { paneview, heights, sashes, changes: () => changes };
}

describe('paneview sash double-click', () => {
    test('looks past a collapsed pane to even the expanded panes beside it', () => {
        const { paneview, heights, sashes, changes } = createPaneview();
        paneview.getPanel('a')?.api.setSize({ size: 100 });
        expect(heights()).toEqual([100, 22, 478]);
        const before = changes();

        // the sash between a and the collapsed b
        fireEvent.dblClick(sashes()[0]);

        expect(heights()).toEqual([289, 22, 289]);
        expect(changes()).toBe(before + 1);
    });

    test('the sash on the other side of the collapsed pane does the same', () => {
        const { paneview, heights, sashes } = createPaneview();
        paneview.getPanel('a')?.api.setSize({ size: 100 });

        fireEvent.dblClick(sashes()[1]);

        expect(heights()).toEqual([289, 22, 289]);
    });

    test('shift evens the expanded panes and keeps collapsed ones at their header', () => {
        const { paneview, heights, sashes } = createPaneview();
        paneview.addPanel({
            id: 'd',
            component: 'default',
            title: 'd',
            isExpanded: true,
        });
        paneview.getPanel('a')?.api.setSize({ size: 100 });
        const total = heights().reduce((a, b) => a + b, 0);

        fireEvent.dblClick(sashes()[0], { shiftKey: true });

        // 578 shared by three: a whole-pixel share each, as
        // distributeViewSizes gives it, and the last takes the remainder
        expect(heights()).toEqual([192, 22, 192, 194]);
        expect(total).toBe(600);
    });

    test('nothing to even when only one pane is expanded', () => {
        const { paneview, heights, sashes } = createPaneview();
        paneview.getPanel('c')?.api.setExpanded(false);
        const before = heights();

        fireEvent.dblClick(sashes()[0]);
        fireEvent.dblClick(sashes()[1]);

        expect(heights()).toEqual(before);
    });

    test('the option, updateOptions, and both kept across fromJSON', () => {
        const { paneview, heights, sashes } = createPaneview({
            disableSashDoubleClick: true,
        });
        paneview.getPanel('a')?.api.setSize({ size: 100 });

        fireEvent.dblClick(sashes()[0]);
        expect(heights()).toEqual([100, 22, 478]);

        // the paneview fromJSON makes keeps the setting
        paneview.fromJSON(paneview.toJSON());
        paneview.layout(300, 600);
        fireEvent.dblClick(sashes()[0]);
        expect(heights()).toEqual([100, 22, 478]);

        paneview.updateOptions({ disableSashDoubleClick: false });
        fireEvent.dblClick(sashes()[0]);
        expect(heights()).toEqual([289, 22, 289]);
    });

    test('the shared sash settings are read, not written', () => {
        const settings: SashSettings = { disableSashDoubleClick: false };
        const paneview = new Paneview(
            document.createElement('div'),
            { orientation: Orientation.VERTICAL },
            settings
        );

        expect(settings).toEqual({ disableSashDoubleClick: false });
        paneview.dispose();
    });
});
