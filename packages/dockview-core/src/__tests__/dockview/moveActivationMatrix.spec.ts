import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewApi } from '../../api/component.api';
import { Position } from '../../dnd/droptarget';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * What is active after every kind of move made with `skipSetActive`: whatever
 * was active before, or, if the move took that away, what the last events say.
 */
describe('moving with skipSetActive', () => {
    const PLACES = ['grid', 'floating', 'popout', 'edge'] as const;
    const POSITIONS: Position[] = ['center', 'top', 'bottom', 'left', 'right'];
    const SIZES = ['alone', 'with another panel'] as const;

    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;

    /** Moves `moved`, beside or into the group of `target`. */
    const MOVES: Record<string, (position: Position) => void> = {
        'a panel': (position) =>
            api.getPanel('moved')!.api.moveTo({
                group: api.getPanel('target')!.group,
                position,
                skipSetActive: true,
            }),
        'a group': (position) =>
            api.getPanel('moved')!.group.api.moveTo({
                group: api.getPanel('target')!.group,
                position,
                skipSetActive: true,
            }),
        'a tab group': (position) => {
            const { group } = api.getPanel('moved')!;
            dockview.moveGroupOrPanel({
                from: {
                    groupId: group.id,
                    tabGroupId: group.model.getTabGroups()[0].id,
                },
                to: { group: api.getPanel('target')!.group as any, position },
                skipSetActive: true,
            });
        },
    };

    const add = (id: string, options: object = {}) =>
        api.addPanel({ id, component: 'default', ...options });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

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

    const arrange = async (
        from: (typeof PLACES)[number],
        size: (typeof SIZES)[number],
        move: string
    ) => {
        add('target');
        add('other', { position: { direction: 'right' } });
        if (from === 'floating') {
            add('moved', { floating: { width: 400, height: 300 } });
        } else if (from === 'edge') {
            api.addEdgeGroup('left', { id: 'edge' });
            add('moved', { position: { referenceGroup: 'edge' } });
        } else {
            add('moved', { position: { direction: 'below' } });
        }
        if (size !== 'alone') {
            add('sibling', { position: { referencePanel: 'moved' } });
        }
        if (from === 'popout') {
            await api.addPopoutGroup(api.getPanel('moved')!.group);
        }
        if (move === 'a tab group') {
            const groupId = api.getPanel('moved')!.group.id;
            const { id } = api.createTabGroup({ groupId });
            api.addPanelToTabGroup({
                groupId,
                tabGroupId: id,
                panelId: 'moved',
            });
        }
        api.getPanel('moved')!.api.setActive();
    };

    const CASES = Object.keys(MOVES).flatMap((move) =>
        SIZES.flatMap((size) =>
            POSITIONS.map((position) => [move, size, position] as const)
        )
    );

    describe.each(PLACES)('from %s', (from) => {
        test.each(
            CASES
        )('%s %s, %s: another panel stays active', async (move, size, position) => {
            await arrange(from, size, move);
            const other = api.getPanel('other')!;
            other.api.setActive();
            await settle();
            const reported: unknown[] = [];
            api.onDidActivePanelChange((event) => reported.push(event));
            api.onDidActiveGroupChange((group) => reported.push(group));

            MOVES[move](position);
            await settle();

            expect(api.activePanel).toBe(other);
            expect(api.activeGroup).toBe(other.group);
            expect(other.api.isActive).toBe(true);
            expect(api.getPanel('moved')!.group.api.isActive).toBe(false);
            expect(reported.filter((item) => item === undefined)).toEqual([]);
            expect(
                reported.filter(
                    (item: any) => item !== other.group && !item.panel
                )
            ).toEqual([]);
        });

        test.each(
            CASES
        )('%s %s, %s: something is active when it was the active one', async (move, size, position) => {
            await arrange(from, size, move);
            await settle();
            let reported: string | undefined = 'moved';
            api.onDidActivePanelChange((event) => {
                reported = event?.panel?.id;
            });

            MOVES[move](position);
            await settle();

            const { activePanel, activeGroup } = api;
            expect(activePanel).toBeDefined();
            expect(reported).toBe(activePanel!.id);
            expect(activeGroup).toBe(activePanel!.group);
            expect(api.groups.filter((g) => g.api.isActive)).toEqual([
                activeGroup,
            ]);
            for (const group of api.groups) {
                if (group.activePanel) {
                    expect(group.panels).toContain(group.activePanel);
                }
            }
        });
    });
});
