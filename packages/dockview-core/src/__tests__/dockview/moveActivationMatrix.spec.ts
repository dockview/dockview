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

    const expectEveryGroupShowsAPanel = () => {
        for (const { panels, activePanel } of api.groups) {
            if (panels.length === 0) {
                expect(activePanel).toBeUndefined();
            } else {
                expect(panels).toContain(activePanel);
                expect(
                    activePanel!.view.content.element.parentElement
                ).not.toBeNull();
            }
        }
    };

    const CASES = Object.keys(MOVES).flatMap((move) =>
        SIZES.flatMap((size) =>
            POSITIONS.map((position) => [move, size, position] as const)
        )
    );

    describe.each(PLACES)('from %s', (from) => {
        test.each(
            CASES.flatMap((row) => [
                [...row, 'other'] as const,
                [...row, 'target'] as const,
            ])
        )('%s %s, %s: %s stays active', async (move, size, position, active) => {
            await arrange(from, size, move);
            const kept = api.getPanel(active)!;
            kept.api.setActive();
            await settle();
            const reported: unknown[] = [];
            api.onDidActivePanelChange((event) => reported.push(event));
            api.onDidActiveGroupChange((group) => reported.push(group));

            MOVES[move](position);
            await settle();

            expect(api.activePanel).toBe(kept);
            expect(api.activeGroup).toBe(kept.group);
            expect(kept.api.isActive).toBe(true);
            expect(api.getPanel('moved')!.api.isActive).toBe(false);
            expectEveryGroupShowsAPanel();
            expect(reported.filter((item) => item === undefined)).toEqual([]);
            expect(
                reported.filter(
                    (item: any) => item !== kept.group && !item.panel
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
            expectEveryGroupShowsAPanel();
        });
    });

    describe('from a group whose tabs are all in a collapsed tab group', () => {
        const collapse = (...ids: string[]) => {
            const { group } = api.getPanel(ids[0])!;
            const tabGroup = group.model.createTabGroup();
            for (const id of ids) {
                group.model.addPanelToTabGroup(tabGroup.id, id);
            }
            tabGroup.collapse();
            group.api.setActive();
            expect(api.activePanel).toBeUndefined();
            return group;
        };

        test.each(
            PLACES
        )('%s: the last panel makes where it lands active', async (from) => {
            await arrange(from, 'alone', 'a panel');
            collapse('moved');
            await settle();

            MOVES['a panel']('center');
            await settle();

            expect(api.activePanel?.id).toBe('target');
            expect(api.activeGroup).toBe(api.getPanel('moved')!.group);
        });

        test.each(
            PLACES
        )('%s: one of two leaves the group active', async (from) => {
            await arrange(from, 'with another panel', 'a panel');
            const group = collapse('moved', 'sibling');
            await settle();

            MOVES['a panel']('center');
            await settle();

            expect(api.activeGroup).toBe(group);
        });

        test.each(
            Object.keys(MOVES).flatMap((move) =>
                POSITIONS.map((position) => [move, position] as const)
            )
        )('%s, %s: a group it has no part in stays active', async (move, position) => {
            await arrange('grid', 'alone', move);
            const group = collapse('other');
            await settle();

            MOVES[move](position);
            await settle();

            expect(api.activeGroup).toBe(group);
        });
    });

    test.each(
        Object.keys(MOVES)
    )('%s into the active group, which is empty, is reported', async (move) => {
        await arrange('grid', 'alone', move);
        const target = api.getPanel('target')!.group;
        dockview.updateOptions({ closeEmptyGroups: false });
        api.getPanel('target')!.api.close();
        target.api.setActive();
        await settle();
        expect(api.activePanel).toBeUndefined();
        let reported: string | undefined;
        api.onDidActivePanelChange((event) => {
            reported = event?.panel?.id;
        });

        const { group } = api.getPanel('moved')!;
        dockview.moveGroupOrPanel({
            from: {
                groupId: group.id,
                panelId: move === 'a panel' ? 'moved' : undefined,
                tabGroupId: group.model.getTabGroups()[0]?.id,
            },
            to: { group: target as any, position: 'center' },
            skipSetActive: true,
        });
        await settle();

        expect(api.activePanel?.id).toBe('moved');
        expect(reported).toBe('moved');
    });

    test.each(
        POSITIONS
    )('a panel moved out of a popout to %s reports its group active', async (position) => {
        await arrange('popout', 'alone', 'a panel');
        api.getPanel('target')!.api.setActive();
        await settle();
        const reported: unknown[] = [];
        api.onDidActiveGroupChange((group) => reported.push(group));

        api.getPanel('moved')!.api.moveTo({
            group: api.getPanel('other')!.group,
            position,
        });

        expect(reported.at(-1)).toBe(api.getPanel('moved')!.group);
    });
});
