import { DockviewComponent } from '../../dockview/dockviewComponent';

/** Apps change the layout from inside the events that report a change. */
describe('changing the layout inside an event', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const add = (id: string, options: object = {}) =>
        dockview.api.addPanel({ id, component: 'default', ...options });

    /** The panels of each group, the one it shows marked with a star. */
    const groups = () =>
        dockview.groups.map((group) =>
            group.panels
                .map((panel) =>
                    group.activePanel === panel ? `${panel.id}*` : panel.id
                )
                .join(' ')
        );

    describe('closing a linked panel as one is removed', () => {
        const removed: string[] = [];

        beforeEach(() => {
            removed.length = 0;
            add('a');
            add('linked');
            dockview.api.onDidRemovePanel(({ id }) => {
                removed.push(id);
                if (id === 'a') {
                    dockview.api.getPanel('linked')?.api.close();
                }
            });
        });

        test.each([
            ['clear', () => dockview.api.clear()],
            ['closeAllGroups', () => dockview.api.closeAllGroups()],
            ['group.api.close', () => dockview.groups[0].api.close()],
            ['panel.api.close', () => dockview.api.getPanel('a')!.api.close()],
        ])('%s removes each panel and group once', (_, close) => {
            const removedGroups = jest.fn();
            dockview.api.onDidRemoveGroup(removedGroups);

            close();

            expect(removed).toEqual(['a', 'linked']);
            expect(removedGroups).toHaveBeenCalledTimes(1);
            expect(groups()).toEqual([]);
        });

        test('the removed group leaves no watermark behind', () => {
            const made: { dispose: jest.Mock }[] = [];
            dockview.updateOptions({
                createWatermarkComponent: () => {
                    const watermark = {
                        element: document.createElement('div'),
                        init: () => {},
                        dispose: jest.fn(),
                    };
                    made.push(watermark);
                    return watermark;
                },
            });

            dockview.api.getPanel('a')!.api.close();
            dockview.dispose();

            for (const { dispose } of made) {
                expect(dispose).toHaveBeenCalled();
            }
        });

        test('fromJSON loads the new layout', () => {
            const layout = JSON.parse(
                JSON.stringify(dockview.toJSON()).replaceAll('linked', 'new')
            );

            dockview.api.fromJSON(layout);

            expect(groups()).toEqual(['a new*']);
        });
    });

    describe('a panel being added', () => {
        const shown = () =>
            [
                ...container.querySelectorAll(
                    '.dv-content-container > .content'
                ),
            ].map(({ id }) => id);

        beforeEach(() => {
            dockview.updateOptions({
                createComponent: ({ id }) => {
                    const element = document.createElement('div');
                    element.className = 'content';
                    element.id = id;
                    return { element, init: () => {} };
                },
            });
            add('a');
            add('b');
        });

        test.each([
            ['its group', {}],
            ['a new group', { position: { direction: 'right' } }],
            ['a floating window', { floating: true }],
            ['a tab of its group', { inactive: true }],
        ])('closing it in %s shows what was there before', (_, options) => {
            dockview.api.onDidAddPanel((panel) => panel.api.close());

            add('new', options);

            expect(groups()).toEqual(['a b*']);
            expect(shown()).toEqual(['b']);
            expect(dockview.activePanel?.id).toBe('b');
        });

        test('closing it in an empty group leaves the group empty', () => {
            const group = dockview.api.addGroup();
            dockview.updateOptions({ closeEmptyGroups: false });
            dockview.api.onDidAddPanel((panel) => panel.api.close());

            add('new', { position: { referenceGroup: group } });

            expect(groups()).toEqual(['a b*', '']);
            expect(shown()).toEqual(['b']);
        });

        test('moving it shows and activates it only where it went', () => {
            add('z', { position: { direction: 'right' } });
            dockview.api.onDidAddPanel((panel) =>
                panel.api.moveTo({ group: dockview.api.getPanel('a')!.group })
            );

            add('new');

            expect(groups()).toEqual(['a b new*', 'z*']);
            expect(shown()).toEqual(['new', 'z']);
            expect(dockview.activePanel?.id).toBe('new');
        });
    });
});
