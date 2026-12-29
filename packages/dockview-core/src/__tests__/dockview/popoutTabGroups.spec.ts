import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { setupMockWindow } from '../__mocks__/mockWindow';

/** A popped-out group is rebuilt as a new group, tab groups included. */
describe('tab groups of a group popped out', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const add = (id: string, options: object = {}) =>
        dockview.api.addPanel({ id, component: 'default', ...options });
    const groupOf = (id: string) => dockview.getGroupPanel(id)!.group;
    const tabGroups = () =>
        groupOf('a')
            .model.getTabGroups()
            .map(({ label, color, collapsed, panelIds }) => ({
                label,
                color,
                collapsed,
                panelIds: [...panelIds],
            }));

    beforeEach(() => {
        window.open = () =>
            fromPartial<Window>({
                ...setupMockWindow(),
                focus: () => {},
                innerWidth: 800,
                innerHeight: 600,
            });
        container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
        add('other');
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const arrange = (place: string, ids: string[], collapsed: boolean) => {
        add(
            'a',
            place === 'floating'
                ? { floating: { width: 300, height: 200 } }
                : { position: { direction: 'right' } }
        );
        for (const id of ids.slice(1)) {
            add(id, { position: { referencePanel: 'a' } });
        }
        const { model } = groupOf('a');
        const { id } = model.createTabGroup({ label: 'one', color: 'blue' });
        for (const panelId of ids.slice(0, 2)) {
            model.addPanelToTabGroup(id, panelId);
        }
        if (collapsed) {
            model.getTabGroups()[0].collapse();
        }
    };

    test('a blocked popout leaves a collapsed one collapsed', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        window.open = () => null;
        arrange('grid', ['a'], true);
        const before = tabGroups();

        await dockview.api.addPopoutGroup(dockview.getGroupPanel('a')!);

        expect(groupOf('a').api.location.type).toBe('grid');
        expect(tabGroups()).toEqual(before);
    });

    describe.each(['grid', 'floating'])('from %s', (place) => {
        test.each([
            [['a'], false],
            [['a', 'b', 'c'], false],
            [['a', 'b', 'c'], true],
        ])('%j, collapsed: %s, keeps them', async (ids, collapsed) => {
            arrange(place, ids, collapsed);
            const before = tabGroups();
            const shown = groupOf('a').activePanel?.id;

            await dockview.api.addPopoutGroup(groupOf('a'));

            expect(groupOf('a').api.location.type).toBe('popout');
            expect(tabGroups()).toEqual(before);
            expect(groupOf('a').activePanel?.id).toBe(shown);
        });

        test('and brings them back when it returns to the grid', async () => {
            arrange(place, ['a', 'b', 'c'], false);
            const before = tabGroups();
            await dockview.api.addPopoutGroup(groupOf('a'));

            groupOf('a').api.moveTo({ position: 'right' });

            expect(groupOf('a').api.location.type).toBe('grid');
            expect(tabGroups()).toEqual(before);
        });

        test('a lone panel popped out of a collapsed one is shown', async () => {
            arrange(place, ['a'], true);

            await dockview.api.addPopoutGroup(dockview.getGroupPanel('a')!);

            expect(groupOf('a').api.location.type).toBe('popout');
            expect(groupOf('a').activePanel?.id).toBe('a');
        });
    });
});
