import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewComponentOptions } from '../../dockview/options';
import { IContentRenderer } from '../../dockview/types';

/**
 * DV-114 review audit. These tests pin down how panels can be closed, moved
 * and floated TODAY (master 19a8e0d), so the capability seam has a baseline:
 * every "still works" assertion here is a route `closable: false` /
 * `movable: false` / `floatable: false` must later block.
 */

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

function create(
    options: Partial<DockviewComponentOptions> = {}
): DockviewComponent {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
        ...options,
    });
    dockview.layout(1000, 600);
    dockview.addPanel({ id: 'a', component: 'default' });
    dockview.addPanel({ id: 'b', component: 'default' });
    dockview.addPanel({
        id: 'c',
        component: 'default',
        position: { referencePanel: 'a', direction: 'right' },
    });
    return dockview;
}

function tabOf(dockview: DockviewComponent, id: string): HTMLElement {
    const panel = dockview.getGroupPanel(id)!;
    const tab = panel.view.tab.element.closest<HTMLElement>('.dv-tab');
    expect(tab).toBeTruthy();
    return tab!;
}

function openMenuAndClick(
    dockview: DockviewComponent,
    id: string,
    label: string
): void {
    fireEvent.contextMenu(tabOf(dockview, id));
    const item = Array.from(
        document.querySelectorAll<HTMLElement>('.dv-context-menu-item')
    ).find((el) => el.textContent === label);
    expect(item).toBeTruthy();
    fireEvent.click(item!);
}

/**
 * The closest thing to the ticket's "free read-only recipe" that exists today:
 * every relevant root option switched on, and no context menu items.
 */
const TODAY_READ_ONLY: Partial<DockviewComponentOptions> = {
    locked: true,
    disableDnd: true,
    disableFloatingGroups: true,
};

describe('DV-114 audit: close routes today', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    test('vanilla default tab close button closes the panel', () => {
        const dockview = create();
        const action = tabOf(dockview, 'a').querySelector<HTMLElement>(
            '.dv-default-tab-action'
        );
        expect(action).toBeTruthy();
        fireEvent.click(action!);
        expect(dockview.getGroupPanel('a')).toBeUndefined();
    });

    test.each(['Delete', 'Backspace'])(
        '%s on a focused tab closes the panel',
        (key) => {
            const dockview = create();
            fireEvent.keyDown(tabOf(dockview, 'a'), { key });
            expect(dockview.getGroupPanel('a')).toBeUndefined();
        }
    );

    test('a host preventDefault() on the tab keydown does NOT stop Delete close (DV-125)', () => {
        const dockview = create();
        const tab = tabOf(dockview, 'a');
        tab.addEventListener('keydown', (e) => e.preventDefault());
        fireEvent.keyDown(tab, { key: 'Delete' });
        expect(dockview.getGroupPanel('a')).toBeUndefined();
    });

    test('a capture-phase keydown stopPropagation on the container blocks Delete close', () => {
        const dockview = create();
        dockview.element.parentElement!.addEventListener(
            'keydown',
            (e) => {
                if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.stopPropagation();
                }
            },
            true
        );
        fireEvent.keyDown(tabOf(dockview, 'a'), { key: 'Delete' });
        expect(dockview.getGroupPanel('a')).toBeTruthy();
    });

    test('context menu is opt-in: with no getTabContextMenuItems nothing opens', () => {
        const dockview = create();
        fireEvent.contextMenu(tabOf(dockview, 'a'));
        expect(document.querySelector('.dv-context-menu')).toBeNull();
    });

    test.each([
        ['close', 'Close', ['a']],
        ['closeOthers', 'Close Others', ['b']],
        ['closeAll', 'Close All', ['a', 'b']],
    ] as const)(
        'context menu %s closes panels without any check',
        (token, label, closed) => {
            const dockview = create({
                getTabContextMenuItems: () => [token],
            });
            // a and b share the first group; a is not active, b is.
            openMenuAndClick(dockview, 'a', label);
            for (const id of closed) {
                expect(dockview.getGroupPanel(id)).toBeUndefined();
            }
            expect(dockview.getGroupPanel('c')).toBeTruthy();
        }
    );

    test('group.api.close() removes every panel in the group (no UI calls it in core)', () => {
        const dockview = create();
        dockview.getGroupPanel('a')!.group.api.close();
        expect(dockview.getGroupPanel('a')).toBeUndefined();
        expect(dockview.getGroupPanel('b')).toBeUndefined();
    });

    test('api.closeAllGroups() / api.removePanel() close without any check', () => {
        const dockview = create();
        dockview.api.removePanel(dockview.getGroupPanel('c')!);
        expect(dockview.getGroupPanel('c')).toBeUndefined();
        dockview.api.closeAllGroups();
        expect(dockview.panels).toHaveLength(0);
    });
});

describe('DV-114 audit: the best read-only config available today', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    test('locked disables the sashes', () => {
        const dockview = create(TODAY_READ_ONLY);
        expect(
            dockview.element
                .querySelector('.dv-branch-node > .dv-split-view-container')!
                .classList.contains('dv-splitview-disabled')
        ).toBe(true);
    });

    test('disableDnd removes the HTML5 drag source from tabs', () => {
        const dockview = create(TODAY_READ_ONLY);
        expect(dockview.api.dndCapabilities).toEqual({
            html5: false,
            pointer: false,
            pointerHandlesMouse: false,
        });
        expect(tabOf(dockview, 'a').getAttribute('draggable')).not.toBe(
            'true'
        );
    });

    test('GAP: the close button is still rendered and still closes', () => {
        const dockview = create(TODAY_READ_ONLY);
        const action = tabOf(dockview, 'a').querySelector<HTMLElement>(
            '.dv-default-tab-action'
        )!;
        expect(action).toBeTruthy();
        fireEvent.click(action);
        expect(dockview.getGroupPanel('a')).toBeUndefined();
    });

    test.each(['Delete', 'Backspace'])(
        'GAP: %s still closes a tab under locked + disableDnd',
        (key) => {
            const dockview = create(TODAY_READ_ONLY);
            fireEvent.keyDown(tabOf(dockview, 'a'), { key });
            expect(dockview.getGroupPanel('a')).toBeUndefined();
        }
    );

    test('GAP: a group locked: true still allows Delete close', () => {
        const dockview = create();
        dockview.getGroupPanel('a')!.group.locked = true;
        fireEvent.keyDown(tabOf(dockview, 'a'), { key: 'Delete' });
        expect(dockview.getGroupPanel('a')).toBeUndefined();
    });

    test('GAP: context menu "Float" ignores disableFloatingGroups', () => {
        const dockview = create({
            ...TODAY_READ_ONLY,
            getTabContextMenuItems: () => ['float'],
        });
        openMenuAndClick(dockview, 'a', 'Float');
        expect(dockview.getGroupPanel('a')!.api.location.type).toBe(
            'floating'
        );
    });

    test('GAP: api.addFloatingGroup ignores disableFloatingGroups', () => {
        const dockview = create(TODAY_READ_ONLY);
        dockview.api.addFloatingGroup(dockview.getGroupPanel('c')!);
        expect(dockview.getGroupPanel('c')!.api.location.type).toBe(
            'floating'
        );
    });

    test('GAP: context menu "Maximize" works under locked', () => {
        const dockview = create({
            ...TODAY_READ_ONLY,
            getTabContextMenuItems: () => ['maximize'],
        });
        openMenuAndClick(dockview, 'a', 'Maximize');
        expect(dockview.getGroupPanel('a')!.api.isMaximized()).toBe(true);
    });

    test('Enter on a focused tab still activates it (selection is not a mutation the recipe should block)', () => {
        const dockview = create(TODAY_READ_ONLY);
        fireEvent.keyDown(tabOf(dockview, 'a'), { key: 'Enter' });
        expect(dockview.getGroupPanel('a')!.api.isActive).toBe(true);
    });
});
