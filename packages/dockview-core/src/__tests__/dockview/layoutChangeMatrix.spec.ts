import { fireEvent } from '@testing-library/dom';
import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * An app saves its layout on `onDidLayoutChange`, so whatever changes what
 * `toJSON` returns has to fire it, wherever the group is.
 */
describe('onDidLayoutChange fires for every change toJSON sees', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const add = (id: string, options: object = {}) =>
        api.addPanel({ id, component: 'default', ...options });
    const beside = (id: string) => ({
        position: { referencePanel: id, direction: 'right' as const },
    });
    const group = (id: string) => api.getPanel(id)!.group;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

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
            api.createTabGroup({ groupId: group('a').id });
        },
        'moving the header': () => group('a').api.setHeaderPosition('bottom'),
        'locking a group': () => {
            group('a').locked = true;
        },
        'hiding the header': () => {
            group('a').header.hidden = true;
        },
        'maximising a group': () => group('a').api.maximize(),
        'collapsing a group': () => group('a').api.collapse(),
        'splitting a group': () =>
            api.getPanel('a2')!.api.moveTo({
                group: group('a'),
                position: 'bottom',
            }),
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

    /** Changes that are saved but do not fire the event yet. */
    const KNOWN_GAPS = [
        'moving the header',
        'locking a group',
        'hiding the header',
        'changing the renderer',
        'making a panel lazy',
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
    ].map((pair) => pair.join());

    describe.each(Object.keys(LOCATIONS))('%s', (location) => {
        const actions = Object.keys(ACTIONS).filter(
            (action) => !NO_OPS.includes([location, action].join())
        );
        const check = async (action: string) => {
            await LOCATIONS[location]();
            add('a2', { position: { referencePanel: 'a' } });
            await settle();
            const read = () => JSON.stringify(api.toJSON());
            const before = read();
            let saved = before;
            api.onDidLayoutChange(() => {
                saved = read();
            });

            ACTIONS[action]();
            await settle();

            expect(read()).not.toBe(before);
            expect(saved).toBe(read());
        };

        test.each(actions.filter((a) => !KNOWN_GAPS.includes(a)))('%s', check);
        // fails once the gap is closed: take it off the list then
        test.failing.each(actions.filter((a) => KNOWN_GAPS.includes(a)))(
            '%s (known gap)',
            check
        );
    });
});
