import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewApi } from '../../api/component.api';
import { Position } from '../../dnd/droptarget';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * Popping out a grid group leaves it behind, empty and hidden, to mark where
 * its panels return to. It can still be named as the target of a move.
 */
describe('the grid group a popout leaves behind', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;
    let left: DockviewGroupPanel;

    const EDGES: Position[] = ['top', 'bottom', 'left', 'right'];
    const POSITIONS: Position[] = ['center', ...EDGES];

    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
    const ids = () => api.panels.map((panel) => panel.id).sort();
    const shown = (id: string) => {
        const group = api.getPanel(id)!.group;
        return (
            group.api.isVisible &&
            group.api.location.type === 'grid' &&
            dockview.element.contains(group.element)
        );
    };

    /** Pops out a group of `panels`, leaving `left` beside the group of `c`. */
    const popOut = async (...panels: string[]) => {
        for (const id of panels) {
            api.addPanel({ id, component: 'default' });
        }
        api.addPanel({
            id: 'c',
            component: 'default',
            position: { direction: 'right' },
        });
        left = api.getPanel(panels[0])!.group as DockviewGroupPanel;
        await api.addPopoutGroup(left);
        expect(left.api.isVisible).toBe(false);
    };

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        window.open = () =>
            fromPartial<Window>({
                ...setupMockWindow(),
                focus: () => {},
                innerWidth: 1000,
                innerHeight: 600,
            });
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
        api = dockview.api;
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    describe.each(POSITIONS)('moving to its %s', (position) => {
        test('the only panel', async () => {
            await popOut('a');
            const removed: string[] = [];
            api.onDidRemovePanel((panel) => removed.push(panel.id));

            api.getPanel('a')!.api.moveTo({ group: left, position });
            await settle();

            expect(ids()).toEqual(['a', 'c']);
            expect(removed).toEqual([]);
            expect(shown('a')).toBe(true);
            expect(api.groups).toHaveLength(2);
            expect(dockview.getPopouts()).toHaveLength(0);
        });

        test('a whole group', async () => {
            await popOut('a', 'b');

            api.getPanel('a')!.group.api.moveTo({ group: left, position });
            await settle();

            expect(ids()).toEqual(['a', 'b', 'c']);
            expect(shown('a')).toBe(true);
            expect(api.getPanel('b')!.group).toBe(api.getPanel('a')!.group);
            expect(api.groups).toHaveLength(2);
            expect(dockview.getPopouts()).toHaveLength(0);
        });

        test('a tab group of every panel', async () => {
            await popOut('a', 'b');
            const groupId = api.getPanel('a')!.group.id;
            const tabGroup = api.createTabGroup({ groupId });
            for (const panelId of ['a', 'b']) {
                api.addPanelToTabGroup({
                    groupId,
                    tabGroupId: tabGroup.id,
                    panelId,
                });
            }

            dockview.moveGroupOrPanel({
                from: { groupId, tabGroupId: tabGroup.id },
                to: { group: left, position },
            });
            await settle();

            expect(ids()).toEqual(['a', 'b', 'c']);
            expect(shown('a')).toBe(true);
            expect(api.groups).toHaveLength(2);
        });

        test('one panel after another', async () => {
            await popOut('a', 'b');

            for (const id of ['b', 'a']) {
                api.getPanel(id)!.api.moveTo({ group: left, position });
                await settle();
                expect(ids()).toEqual(['a', 'b', 'c']);
                expect(shown(id)).toBe(true);
            }

            expect(dockview.getPopouts()).toHaveLength(0);
            expect(api.groups.every((group) => group.size > 0)).toBe(true);
        });

        test('a panel that was never popped out', async () => {
            await popOut('a');
            api.addPanel({
                id: 'd',
                component: 'default',
                position: { referencePanel: 'c' },
            });

            api.getPanel('d')!.api.moveTo({ group: left, position });

            expect(shown('d')).toBe(true);
            expect(api.getPanel('a')!.api.location.type).toBe('popout');
        });
    });

    test.each([
        'left',
        'right',
    ] as const)('a panel moved to its %s takes its place in the row', async (position) => {
        await popOut('a');

        api.getPanel('a')!.api.moveTo({ group: left, position });

        const a = api.getPanel('a')!.group;
        const c = api.getPanel('c')!.group;
        expect(a.element.compareDocumentPosition(c.element)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING
        );
        expect([a.api.width, c.api.width]).toEqual([500, 500]);
    });

    test.each(
        POSITIONS
    )('the only panel moves to its %s when the app has shown it', async (position) => {
        await popOut('a');
        left.api.setVisible(true);

        api.getPanel('a')!.api.moveTo({ group: left, position });
        await settle();

        expect(ids()).toEqual(['a', 'c']);
        expect(shown('a')).toBe(true);
        expect(api.groups).toHaveLength(2);
    });

    test('a panel added to it is shown', async () => {
        await popOut('a');

        api.addPanel({
            id: 'n',
            component: 'default',
            position: { referenceGroup: left },
        });

        expect(api.getPanel('n')!.group).toBe(left);
        expect(shown('n')).toBe(true);
    });

    test('once shown, panels still return to it when the popout closes', async () => {
        await popOut('a', 'b');
        api.getPanel('b')!.api.moveTo({ group: left });

        dockview.getPopouts()[0].window.close();
        await settle();

        expect(api.getPanel('a')!.group).toBe(left);
        expect(left.panels.map((panel) => panel.id).sort()).toEqual(['a', 'b']);
        expect(shown('a')).toBe(true);
    });

    test('its panels are kept if it is hidden again and the popout group moves away', async () => {
        await popOut('a', 'b');
        api.getPanel('b')!.api.moveTo({ group: left });
        left.api.setVisible(false);

        api.getPanel('a')!.group.api.moveTo({
            group: api.getPanel('c')!.group,
            position: 'right',
        });

        expect(ids()).toEqual(['a', 'b', 'c']);
    });

    test('a group the app hid stays hidden when a panel moves into it', async () => {
        await popOut('a');
        api.addPanel({
            id: 'd',
            component: 'default',
            position: { referencePanel: 'c', direction: 'right' },
        });
        const hidden = api.getPanel('d')!.group;
        hidden.api.setVisible(false);

        api.getPanel('c')!.api.moveTo({ group: hidden });

        expect(hidden.api.isVisible).toBe(false);
    });

    test('a maximized group stays maximized when a panel is added to it', async () => {
        await popOut('a');
        api.addPanel({
            id: 'd',
            component: 'default',
            position: { referencePanel: 'c', direction: 'right' },
        });
        api.getPanel('d')!.api.maximize();

        api.addPanel({
            id: 'n',
            component: 'default',
            inactive: true,
            position: { referenceGroup: left },
        });
        expect(api.hasMaximizedGroup()).toBe(true);

        api.exitMaximizedGroup();
        expect(shown('n')).toBe(true);
    });
});
