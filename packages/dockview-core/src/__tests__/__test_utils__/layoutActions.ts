import { fireEvent } from '@testing-library/dom';
import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { setupMockWindow } from '../__mocks__/mockWindow';

/** Popouts open in a mock window with a size that stays the same. */
export function mockPopoutWindows(): void {
    window.open = () =>
        fromPartial<Window>({
            ...setupMockWindow(),
            focus: () => {},
            innerWidth: 1000,
            innerHeight: 600,
        });
}

/** The places a group can be and the changes a saved layout shows, for tests
 *  that run each of the changes in each of the places. */
export function layoutActions(dockview: DockviewComponent) {
    const { api } = dockview;
    const add = (id: string, options: object = {}) =>
        api.addPanel({ id, component: 'default', ...options });
    const beside = (id: string) => ({
        position: { referencePanel: id, direction: 'right' as const },
    });
    const group = (id: string) => api.getPanel(id)!.group;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

    const tabGroup = () => group('a').model.getTabGroups()[0];

    /** Puts panels `a` and `b` side by side, with `a2` in the group of `a`. */
    const LOCATIONS: Record<string, () => Promise<void>> = {
        grid: async () => {
            add('a');
            add('b', beside('a'));
        },
        floating: async () => {
            add('a', { floating: { width: 600, height: 400 } });
            add('b', beside('a'));
            dockview.floatingGroups[0].gridview.layout(600, 400);
        },
        popout: async () => {
            add('a');
            await api.addPopoutGroup(api.getPanel('a')!);
            add('b', beside('a'));
        },
        edge: async () => {
            api.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
            add('a', { position: { referenceGroup: 'edge' } });
            add('b', { position: { direction: 'right' } });
            group('a').api.expand();
        },
    };

    const ACTIONS: Record<string, () => void> = {
        'setSize on the first group': () =>
            group('a').api.setSize({ width: 250 }),
        'setSize on the second group': () =>
            group('b').api.setSize({ width: 250 }),
        'a sash drag': () => {
            const sash = [
                ...group('a').element.ownerDocument.querySelectorAll(
                    '.dv-sash'
                ),
            ].find((element) => {
                const views = element
                    .closest('.dv-split-view-container')!
                    .querySelector('.dv-view-container')!;
                return [...views.children].some((view) =>
                    view.contains(group('a').element)
                );
            })!;
            fireEvent.pointerDown(sash, { clientX: 300, clientY: 10 });
            fireEvent.pointerMove(sash.ownerDocument, {
                clientX: 340,
                clientY: 10,
            });
            fireEvent.pointerUp(sash.ownerDocument);
        },
        'hiding a group': () => group('b').api.setVisible(false),
        'switching tabs': () => api.getPanel('a')!.api.setActive(),
        'moving a tab': () => api.getPanel('a')!.api.moveTo({ index: 1 }),
        'adding a panel': () => add('c', { position: { referencePanel: 'a' } }),
        'closing a panel': () => api.getPanel('a2')!.api.close(),
        'changing a title': () => api.getPanel('a')!.api.setTitle('new'),
        'changing parameters': () =>
            api.getPanel('a')!.api.updateParameters({ x: 1 }),
        'changing the renderer': () =>
            api.getPanel('a')!.api.setRenderer('always'),
        'making a panel lazy': () => api.getPanel('a')!.api.setRenderer('lazy'),
        'grouping tabs': () => {
            const groupId = group('a').id;
            const { id } = api.createTabGroup({ groupId, label: 'one' });
            api.addPanelToTabGroup({ groupId, tabGroupId: id, panelId: 'a' });
        },
        'renaming a tab group': () => tabGroup().setLabel('new'),
        'recolouring a tab group': () => tabGroup().setColor('red'),
        'collapsing a tab group': () => tabGroup().collapse(),
        'ungrouping tabs': () => {
            const groupId = group('a').id;
            api.dissolveTabGroup({ groupId, tabGroupId: tabGroup().id });
        },
        'moving the header': () => group('a').api.setHeaderPosition('bottom'),
        'locking a group': () => {
            group('a').locked = true;
        },
        'hiding the header': () => {
            group('a').header.hidden = true;
        },
        'changing auto-hide': () => group('a').api.setAutoHide(true),
        'pinning a tab': () => api.getPanel('a2')!.api.setPinned(true),
        'maximising a group': () => group('a').api.maximize(),
        'hiding an edge': () => api.setEdgeGroupVisible('left', false),
        'collapsing a group': () => group('a').api.collapse(),
        'splitting a group': () =>
            api.getPanel('a2')!.api.moveTo({
                group: group('a'),
                position: 'bottom',
            }),
    };

    /** The layout that `action` is run on, in `location`. */
    const setup = async (location: string, action: string) => {
        await LOCATIONS[location]();
        add('a2', { position: { referencePanel: 'a' } });
        if (TAB_GROUP_ACTIONS.includes(action)) {
            ACTIONS['grouping tabs']();
        }
        await settle();
    };

    return { LOCATIONS, ACTIONS, setup, settle };
}

const TAB_GROUP_ACTIONS = [
    'renaming a tab group',
    'recolouring a tab group',
    'collapsing a tab group',
    'ungrouping tabs',
];

/** `[location, action]` pairs that change nothing. */
const NO_OPS = [
    ['grid', 'collapsing a group'],
    ['floating', 'collapsing a group'],
    ['popout', 'collapsing a group'],
    ['floating', 'maximising a group'],
    ['popout', 'maximising a group'],
    ['edge', 'maximising a group'],
    // only the grid and windows can be split
    ['edge', 'splitting a group'],
    // sized as the rest of the grid, which has no other group
    ['edge', 'setSize on the second group'],
    // a popout group cannot be hidden
    ['popout', 'hiding a group'],
    ['grid', 'hiding an edge'],
    ['floating', 'hiding an edge'],
    ['popout', 'hiding an edge'],
    // only edge groups hide themselves
    ['grid', 'changing auto-hide'],
    ['floating', 'changing auto-hide'],
    ['popout', 'changing auto-hide'],
].map((pair) => pair.join());

/** What dockview-core does nothing for on its own. */
const ENTERPRISE_ACTIONS = ['pinning a tab'];

/** Every `[location, action]` that changes the layout. */
export function layoutCells(
    options: { isEnterprise?: boolean } = {}
): [location: string, action: string][] {
    const { LOCATIONS, ACTIONS } = layoutActions({} as DockviewComponent);
    return Object.keys(LOCATIONS).flatMap((location) =>
        Object.keys(ACTIONS)
            .filter(
                (action) =>
                    !NO_OPS.includes([location, action].join()) &&
                    (options.isEnterprise ||
                        !ENTERPRISE_ACTIONS.includes(action))
            )
            .map((action): [string, string] => [location, action])
    );
}
