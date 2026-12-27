import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { IContentRenderer } from '../../dockview/types';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
}

/**
 * With the tab bar as the move handle: G1 in the grid, and a floating window
 * holding G2 (its first anchor) and G3, after G2 moves into the grid and G3
 * takes over as the anchor.
 */
const cleanups: (() => void)[] = [];

afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup());
});

function setup() {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
        floatingGroupDragHandle: 'tabbar',
    });
    dockview.layout(1000, 600);
    const g1 = dockview.addPanel({ id: 'p1', component: 'x' }).group;
    const g2 = dockview.addPanel({
        id: 'p2',
        component: 'x',
        floating: true,
    }).group;
    const g3 = dockview.addPanel({
        id: 'p3',
        component: 'x',
        position: { referenceGroup: g2, direction: 'right' },
    }).group;
    dockview.moveGroup({
        from: { group: g2 },
        to: { group: g1, position: 'right' },
    });
    const float = dockview.getFloatingWindowForGroup(g3)!;
    cleanups.push(() => {
        dockview.dispose();
        container.remove();
    });
    return { dockview, g2, g3, float };
}

const tabBar = (group: DockviewGroupPanel) =>
    group.element.querySelector<HTMLElement>('.dv-void-container')!;

describe('a tab-bar floating window whose anchor is reassigned', () => {
    test('the old anchor, now in the grid, does not move the window', () => {
        const { g2, float } = setup();
        expect(float.group).not.toBe(g2);
        expect(g2.api.location.type).toBe('grid');

        fireEvent.pointerDown(tabBar(g2), { pointerId: 1 });
        fireEvent.pointerMove(window, {
            pointerId: 1,
            clientX: 60,
            clientY: 60,
        });

        expect(
            float.overlay.element.classList.contains(
                'dv-resize-container-dragging'
            )
        ).toBe(false);
        fireEvent.pointerUp(window, { pointerId: 1 });
    });

    test('the old anchor, now in the grid, redocks with a plain drag', () => {
        const { dockview, g2 } = setup();
        let dragged: DockviewGroupPanel | undefined;
        dockview.onWillDragGroup((e) => {
            dragged = e.group;
        });

        fireEvent.dragStart(tabBar(g2));

        expect(dragged).toBe(g2);
        fireEvent.dragEnd(tabBar(g2));
    });
});
