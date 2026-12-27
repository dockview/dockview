import { fireEvent } from '@testing-library/dom';
import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewComponentOptions } from '../../dockview/options';

const items = () =>
    Array.from(
        document.querySelectorAll<HTMLElement>(
            '.dv-context-menu [role="menuitem"]'
        )
    );
const labels = () => items().map((item) => item.textContent);
const item = (label: string) => {
    const found = items().find((el) => el.textContent === label);
    if (!found) {
        throw new Error(`no menu item ${label} in ${labels().join(', ')}`);
    }
    return found;
};
const isDisabled = (label: string) =>
    item(label).getAttribute('aria-disabled') === 'true';

describe('Move to and sash menus', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const setup = (options: Partial<DockviewComponentOptions> = {}) => {
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            getTabContextMenuItems: () => ['close', 'moveTo'],
            getTabGroupChipContextMenuItems: () => ['moveTo'],
            ...options,
        });
        api = dockview.api;
        dockview.layout(1000, 600);
    };
    const add = (id: string, options: object = {}) =>
        api.addPanel({
            id,
            title: `T-${id}`,
            component: 'default',
            ...options,
        });
    const openMoveMenu = (id: string) => {
        const panel = api.getPanel(id)!;
        const index = panel.group.panels.indexOf(panel);
        fireEvent.contextMenu(
            panel.group.element.querySelectorAll('.dv-tab')[index]
        );
        item('Move to…').click();
    };
    const closeMenu = () => dockview.popupService.close();
    const shape = () =>
        api.groups
            .map((g) => g.panels.map((p) => p.id).join('+'))
            .sort((a, b) => a.localeCompare(b));

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
    });
    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('the destinations replace the tab menu', () => {
        setup();
        add('a');
        add('b');
        add('c', { position: { direction: 'right' } });
        openMoveMenu('a');

        expect(document.querySelectorAll('.dv-context-menu')).toHaveLength(1);
        expect(
            document
                .querySelector('.dv-context-menu')!
                .getAttribute('aria-label')
        ).toBe('Move to…');
        expect(labels()).toEqual([
            'Split Left',
            'Split Right',
            'Split Up',
            'Split Down',
            'New Group',
            'Float',
            'T-c',
        ]);
    });

    test.each([
        ['Split Left', [0]],
        ['Split Right', [1]],
    ])('%s splits the group of the tab it was opened on', (label, [index]) => {
        setup();
        add('a');
        add('b'); // the active one
        openMoveMenu('a');
        item(label).click();

        expect(shape()).toEqual(['a', 'b']);
        const branch = api.toJSON().grid.root.data as any[];
        expect(branch[index].data.views).toEqual(['a']);
        expect(document.querySelector('.dv-context-menu')).toBeNull();
    });

    test.each(['Split Up', 'Split Down'])('%s splits', (label) => {
        setup();
        add('a');
        add('b');
        openMoveMenu('a');
        item(label).click();
        expect(shape()).toEqual(['a', 'b']);
    });

    test('another group, a new group and a floating window', () => {
        setup();
        add('a');
        add('b');
        add('c', { position: { direction: 'right' } });
        openMoveMenu('a');
        item('T-c').click();
        expect(shape()).toEqual(['b', 'c+a']);

        openMoveMenu('a');
        item('New Group').click();
        expect(shape()).toEqual(['a', 'b', 'c']);

        openMoveMenu('a');
        item('Float').click();
        expect(api.getPanel('a')!.api.location.type).toBe('floating');

        openMoveMenu('a');
        expect(isDisabled('Float')).toBe(true);
        expect(isDisabled('New Group')).toBe(false);
        item('New Group').click();
        expect(api.getPanel('a')!.api.location.type).toBe('grid');
    });

    test('places that would change nothing are disabled', () => {
        setup();
        add('a');
        openMoveMenu('a');
        for (const label of [
            'Split Left',
            'Split Right',
            'Split Up',
            'Split Down',
            'New Group',
        ]) {
            expect(isDisabled(label)).toBe(true);
        }
        expect(isDisabled('Float')).toBe(false);
    });

    test('respects locked groups, hidden groups and disableFloatingGroups', () => {
        setup({ disableFloatingGroups: true });
        add('a');
        add('b');
        const c = add('c', { position: { direction: 'right' } });
        const d = add('d', { position: { direction: 'right' } });
        c.group.locked = true;
        d.group.api.setVisible(false);
        openMoveMenu('a');
        expect(labels()).not.toContain('Float');
        expect(labels()).not.toContain('T-d');
        expect(isDisabled('T-c')).toBe(true);
        expect(isDisabled('Split Left')).toBe(false);
        closeMenu();

        api.getPanel('a')!.group.locked = 'no-drop-target';
        openMoveMenu('a');
        expect(isDisabled('Split Left')).toBe(true);
    });

    test('from an edge group', () => {
        setup();
        add('main');
        api.addEdgeGroup('left', { id: 'edge' });
        const edge = dockview.getEdgeGroupPanel('left')!;
        add('a', { position: { referenceGroup: edge.id } });
        add('b', { position: { referenceGroup: edge.id } });
        openMoveMenu('a');
        expect(isDisabled('Split Left')).toBe(true);
        item('T-main').click();
        expect(api.getPanel('a')!.group).toBe(api.getPanel('main')!.group);
    });

    test('a tab group moves with all its tabs', async () => {
        setup();
        const a = add('a');
        add('b');
        add('c');
        add('d', { position: { direction: 'right' } });
        const tabGroup = api.createTabGroup({ groupId: a.group.id })!;
        for (const panelId of ['a', 'b']) {
            api.addPanelToTabGroup({
                groupId: a.group.id,
                tabGroupId: tabGroup.id,
                panelId,
            });
        }
        const openChip = async () => {
            // chips render on a microtask
            await Promise.resolve();
            fireEvent.contextMenu(
                container.querySelector('.dv-tab-group-chip')!
            );
            item('Move to…').click();
        };
        await openChip();
        expect(labels()).not.toContain('Float');
        item('T-d').click();
        expect(shape()).toEqual(['c', 'd+a+b']);

        await openChip();
        item('Split Left').click();
        expect(shape()).toEqual(['a+b', 'c', 'd']);

        await openChip();
        expect(isDisabled('Split Left')).toBe(true);
        item('New Group').click();
        expect(shape()).toEqual(['a+b', 'c', 'd']);
        expect(api.getPanel('a')!.group.model.getTabGroups()).toHaveLength(1);
    });

    test('the layout before a move has no empty group', () => {
        setup();
        add('a');
        add('b');
        const kinds: string[] = [];
        let groupsBefore = 0;
        api.onWillMutateLayout((e) => {
            kinds.push(e.kind);
            groupsBefore = api.groups.length;
        });
        openMoveMenu('a');
        item('New Group').click();
        expect(kinds).toEqual(['move']);
        expect(groupsBefore).toBe(1);
    });

    describe('the layout changes while the menu is open', () => {
        const split = () => {
            setup();
            add('a');
            add('b');
            add('c', { position: { direction: 'right' } });
        };

        test('a group that closed or was locked is not moved to', () => {
            split();
            openMoveMenu('a');
            const toC = item('T-c');
            api.getPanel('c')!.api.close();
            toC.click();
            expect(shape()).toEqual(['a+b']);

            const d = add('d', { position: { direction: 'right' } });
            openMoveMenu('a');
            const toD = item('T-d');
            d.group.locked = true;
            toD.click();
            expect(shape()).toEqual(['a+b', 'd']);
        });

        test.each([
            'Split Left',
            'New Group',
            'Float',
            'T-c',
        ])('%s does nothing for a tab that closed', (label) => {
            split();
            openMoveMenu('a');
            const entry = item(label);
            api.removePanel(api.getPanel('a')!);
            entry.click();
            expect(shape()).toEqual(['b', 'c']);
        });

        test('a dissolved tab group is not moved', async () => {
            split();
            const groupId = api.getPanel('a')!.group.id;
            const { id } = api.createTabGroup({ groupId })!;
            api.addPanelToTabGroup({ groupId, tabGroupId: id, panelId: 'a' });
            await Promise.resolve();
            fireEvent.contextMenu(
                container.querySelector('.dv-tab-group-chip')!
            );
            item('Move to…').click();
            const entry = item('New Group');
            api.removePanelFromTabGroup({ groupId, panelId: 'a' });
            entry.click();
            expect(shape()).toEqual(['a+b', 'c']);
        });
    });

    test('a collapsed edge group is offered, a hidden one is not', () => {
        setup();
        add('a');
        add('b');
        api.addEdgeGroup('left', { id: 'edge' });
        add('e', { position: { referenceGroup: 'edge' } });
        const edge = dockview.getEdgeGroupPanel('left')!;
        edge.api.collapse();
        openMoveMenu('a');
        item('T-e').click();
        expect(api.getPanel('a')!.group).toBe(edge);

        api.setEdgeGroupVisible('left', false);
        openMoveMenu('b');
        expect(labels()).not.toContain('T-e');
    });

    test('a lone tab can split off a group that stays when empty', () => {
        setup({ closeEmptyGroups: false });
        add('a');
        openMoveMenu('a');
        item('Split Right').click();
        expect(shape()).toEqual(['', 'a']);
    });

    test('Float is a user action, from both menus', () => {
        setup({ getTabContextMenuItems: () => ['float', 'moveTo'] });
        add('a');
        add('b');
        add('c');
        const origins: string[] = [];
        api.onDidMutateLayout((e) => origins.push(`${e.kind} ${e.origin}`));
        openMoveMenu('a');
        item('Float').click();
        fireEvent.contextMenu(
            api.getPanel('b')!.group.element.querySelector('.dv-tab')!
        );
        item('Float').click();
        expect(origins).toEqual(['float user', 'float user']);
    });

    describe('sash menu', () => {
        const sash = (index = 0) =>
            container.querySelectorAll<HTMLElement>('.dv-sash')[index];
        const twoGroups = (options?: Partial<DockviewComponentOptions>) => {
            setup({ sashContextMenu: true, ...options });
            add('a');
            add('b', { position: { direction: 'right' } });
        };
        const width = (id: string) => api.getPanel(id)!.group.api.width;

        test('off by default, and follows updateOptions', () => {
            twoGroups({ sashContextMenu: undefined });
            expect(fireEvent.contextMenu(sash())).toBe(true);
            expect(items()).toHaveLength(0);

            api.updateOptions({ sashContextMenu: true });
            expect(fireEvent.contextMenu(sash())).toBe(false);
            expect(labels()).toEqual([
                'Move Left',
                'Move Right',
                'Equal Sizes',
            ]);
            closeMenu();

            api.updateOptions({ sashContextMenu: false });
            expect(fireEvent.contextMenu(sash())).toBe(true);
        });

        test.each([
            [true, 1],
            [undefined, 0],
        ])('a touch long-press with sashContextMenu %s', (option, count) => {
            jest.useFakeTimers();
            try {
                twoGroups({ sashContextMenu: option });
                const menu = jest.fn();
                sash().addEventListener('contextmenu', menu);
                fireEvent.pointerDown(sash(), {
                    pointerType: 'touch',
                    pointerId: 1,
                });
                jest.advanceTimersByTime(1000);
                expect(menu).toHaveBeenCalledTimes(count);
            } finally {
                jest.useRealTimers();
            }
        });

        test('moves the sash a step at a time and stays open', () => {
            twoGroups();
            const change = jest.fn();
            const start = width('a');
            fireEvent.contextMenu(sash());
            api.onDidLayoutChange(change);
            item('Move Right').click();
            item('Move Right').click();
            expect(width('a')).toBe(start + 40);
            item('Move Left').click();
            expect(width('a')).toBe(start + 20);
            expect(width('b')).toBe(1000 - start - 20);
            expect(items()).not.toHaveLength(0);

            item('Equal Sizes').click();
            expect(width('a')).toBe(500);
            expect(items()).toHaveLength(0);
        });

        test('Equal Sizes works with sash double-click off', () => {
            twoGroups({ disableSashDoubleClick: true });
            api.getPanel('a')!.group.api.setSize({ width: 300 });
            fireEvent.dblClick(sash());
            expect(width('a')).toBe(300);
            fireEvent.contextMenu(sash());
            item('Equal Sizes').click();
            expect(width('a')).toBe(500);
        });

        test('stops at a minimum size', () => {
            twoGroups();
            api.getPanel('a')!.group.api.setConstraints({ minimumWidth: 490 });
            fireEvent.contextMenu(sash());
            item('Move Left').click();
            item('Move Left').click();
            expect(width('a')).toBe(490);
        });

        test('up and down in a column', () => {
            setup({ sashContextMenu: true });
            add('a');
            add('b', { position: { direction: 'below' } });
            fireEvent.contextMenu(sash());
            expect(labels()).toEqual(['Move Up', 'Move Down', 'Equal Sizes']);
        });

        test('inside a floating window', () => {
            setup({ sashContextMenu: true });
            add('main');
            const a = add('a', { floating: { width: 400, height: 300 } });
            add('b', {
                position: { referencePanel: a, direction: 'right' },
            });
            fireEvent.contextMenu(
                container.querySelector('.dv-resize-container .dv-sash')!
            );
            expect(labels()).toContain('Equal Sizes');
        });

        test('an edge group collapses and expands', () => {
            setup({ sashContextMenu: true });
            add('main');
            // nested in the middle column: not the group the sash belongs to
            api.addEdgeGroup('bottom', { id: 'bottom' });
            api.addEdgeGroup('right', { id: 'right' });
            for (const id of ['bottom', 'right']) {
                add(id, { position: { referenceGroup: id } });
            }
            dockview.layout(1000, 600, true);
            const right = dockview.getEdgeGroupPanel('right')!;
            const outer = container.querySelector(
                '.dv-shell > .dv-split-view-container > .dv-sash-container > .dv-sash'
            )!;
            fireEvent.contextMenu(outer);
            expect(labels()).toEqual(['Move Left', 'Move Right', 'Collapse']);
            item('Collapse').click();
            expect(right.api.isCollapsed()).toBe(true);
            expect(
                dockview.getEdgeGroupPanel('bottom')!.api.isCollapsed()
            ).toBe(false);

            fireEvent.contextMenu(outer);
            expect(isDisabled('Move Left')).toBe(true);
            item('Expand').click();
            expect(right.api.isCollapsed()).toBe(false);
        });
    });
});
