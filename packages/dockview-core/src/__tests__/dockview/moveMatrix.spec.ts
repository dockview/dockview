import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewApi } from '../../api/component.api';
import { Position } from '../../dnd/droptarget';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { setupMockWindow } from '../__mocks__/mockWindow';
import { checkGridviewInvariants } from '../__test_utils__/gridviewInvariants';

/**
 * Every kind of move, from every place a group can be to every other. A move
 * lands where it was sent with nothing lost, or throws and changes nothing.
 */
describe('moving panels and groups', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const PLACES = ['grid', 'floating', 'popout', 'edge'] as const;
    type Place = (typeof PLACES)[number];
    const POSITIONS: Position[] = ['center', 'top', 'bottom', 'left', 'right'];

    /** Moves out of the group of `s1` and `s2`: which panels, and how. */
    const MOVES: Record<
        string,
        {
            alone?: boolean;
            ownGroupOnly?: boolean;
            moved: string[];
            run: (group: any, position: Position) => void;
        }
    > = {
        'one of two panels': {
            moved: ['s1'],
            run: (group, position) =>
                api.getPanel('s1')!.api.moveTo({ group, position }),
        },
        'one of two panels, no group given': {
            ownGroupOnly: true,
            moved: ['s1'],
            run: (_, position) => api.getPanel('s1')!.api.moveTo({ position }),
        },
        'a lone panel': {
            alone: true,
            moved: ['s1'],
            run: (group, position) =>
                api.getPanel('s1')!.api.moveTo({ group, position }),
        },
        'a group': {
            moved: ['s1', 's2'],
            run: (group, position) =>
                api.getPanel('s1')!.group.api.moveTo({ group, position }),
        },
        'a tab group': {
            moved: ['s1'],
            run: (group, position) => {
                const from = api.getPanel('s1')!.group;
                dockview.moveGroupOrPanel({
                    from: {
                        groupId: from.id,
                        tabGroupId: from.model.getTabGroups()[0].id,
                    },
                    to: { group, position },
                });
            },
        },
    };

    const add = (id: string, options: object = {}) =>
        api.addPanel({ id, component: 'default', ...options });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

    const place = async (id: string, where: Place, edge: 'left' | 'right') => {
        if (where === 'floating') {
            add(id, { floating: { width: 400, height: 300 } });
        } else if (where === 'edge') {
            api.addEdgeGroup(edge, { id: `edge-${edge}`, initialSize: 200 });
            add(id, { position: { referenceGroup: `edge-${edge}` } });
        } else {
            add(id, { position: { direction: 'right' } });
        }
        if (where === 'popout') {
            await api.addPopoutGroup(api.getPanel(id)!);
        }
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
        add('other');
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const allViews = () => {
        const views: string[] = [];
        JSON.stringify(api.toJSON(), (key, value) => {
            if (key === 'views' && Array.isArray(value)) {
                views.push(...value.filter((v) => typeof v === 'string'));
            }
            return value;
        });
        return views.sort();
    };

    const expectSound = (panels: string[]) => {
        expect(allViews()).toEqual(panels);
        for (const id of panels) {
            const { group } = api.getPanel(id)!;
            expect([id, group.element.isConnected]).toEqual([id, true]);
            expect(group.panels.map((panel) => panel.id)).toContain(id);
            expect(api.groups).toContain(group);
        }
        expect(checkGridviewInvariants((dockview as any).gridview)).toEqual([]);
    };

    test.each(
        PLACES.flatMap((to) =>
            // an edge group cannot be split
            (to === 'edge' ? (['center'] as const) : POSITIONS).map(
                (position) => [to, position] as const
            )
        )
    )('a group moved with skipSetActive: false is active, to %s, %s', async (to, position) => {
        add('s1', { position: { direction: 'right' } });
        await place('target', to, 'right');
        api.getPanel('other')!.api.setActive();

        api.getPanel('s1')!.group.api.moveTo({
            group: api.getPanel('target')!.group,
            position,
            skipSetActive: false,
        });

        const { group } = api.getPanel('s1')!;
        expect(api.activeGroup).toBe(group);
        expect(api.activePanel).toBe(group.activePanel);
    });

    describe.each(PLACES)('from %s', (from) => {
        describe.each([...PLACES, 'itself'] as const)('to %s', (to) => {
            test.each(
                Object.keys(MOVES)
                    .filter(
                        (move) => to === 'itself' || !MOVES[move].ownGroupOnly
                    )
                    .flatMap((move) =>
                        POSITIONS.map((position) => [move, position] as const)
                    )
            )('%s, %s', async (move, position) => {
                const { alone, moved, run } = MOVES[move];
                await place('s1', from, 'left');
                if (!alone) {
                    add('s2', { position: { referencePanel: 's1' } });
                }
                if (move === 'a tab group') {
                    const groupId = api.getPanel('s1')!.group.id;
                    const { id } = api.createTabGroup({ groupId });
                    api.addPanelToTabGroup({
                        groupId,
                        tabGroupId: id,
                        panelId: 's1',
                    });
                }
                if (to !== 'itself') {
                    await place('d', to, 'right');
                }
                await settle();
                const panels = api.panels.map((panel) => panel.id).sort();
                expectSound(panels);
                const before = JSON.stringify(api.toJSON());
                const target = api.getPanel(to === 'itself' ? 's1' : 'd')!
                    .group as any;
                const where = target.api.location.type;
                const reported: string[] = [];
                api.onDidMovePanel((event) => reported.push(event.panel.id));

                let error: Error | undefined;
                try {
                    run(target, position);
                } catch (e) {
                    error = e as Error;
                }
                await settle();

                expectSound(panels);
                if (where === 'edge' && position !== 'center') {
                    if (move === 'a group' && to === 'itself') {
                        expect(error).toBeUndefined();
                        return;
                    }
                    expect(error?.message).toMatch(
                        /^dockview: .*edge groups cannot be split$/
                    );
                    expect(JSON.stringify(api.toJSON())).toBe(before);
                    return;
                }
                expect(error).toBeUndefined();
                for (const id of moved) {
                    const { group } = api.getPanel(id)!;
                    expect(group.api.location.type).toBe(where);
                    if (to !== 'itself' || move.startsWith('one of two')) {
                        expect(group === target).toBe(position === 'center');
                    }
                }
                if (to !== 'itself') {
                    expect(reported.sort()).toEqual(moved);
                }
            });
        });
    });
});
