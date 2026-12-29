import { fromPartial } from '@total-typescript/shoehorn';
import {
    DockviewComponent,
    SerializedDockview,
} from '../../dockview/dockviewComponent';
import { setupMockWindow } from '../__mocks__/mockWindow';

/** The windows of a loaded layout open after the load, one by one. */
describe('closing the panels of a popout window that has yet to open', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let opened: number;

    const add = (id: string, options: object = {}) =>
        dockview.api.addPanel({ id, component: 'default', ...options });
    const ids = () => dockview.api.panels.map(({ id }) => id).sort();
    const windowsOpen = () => dockview.popoutRestorationPromise;

    beforeEach(() => {
        window.open = () => {
            opened++;
            return fromPartial<Window>({
                ...setupMockWindow(),
                focus: () => {},
                innerWidth: 800,
                innerHeight: 600,
            });
        };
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

    /** `other` in the grid, `a` in a window, with `b` beside it or not. */
    const save = async (isPair: boolean): Promise<SerializedDockview> => {
        add('other');
        const a = add('a', { position: { direction: 'right' } });
        await dockview.api.addPopoutGroup(a.group);
        if (isPair) {
            add('b', { position: { referencePanel: 'a', direction: 'right' } });
        }
        const layout = JSON.parse(JSON.stringify(dockview.toJSON()));
        dockview.api.clear();
        opened = 0;
        return layout;
    };

    const WAYS: [string, (layout: SerializedDockview) => void][] = [
        [
            'as it is added',
            (layout) => {
                dockview.api.onDidAddPanel((panel) => {
                    if (panel.id === 'a') {
                        panel.api.close();
                    }
                });
                dockview.api.fromJSON(layout);
            },
        ],
        [
            'after the load',
            (layout) => {
                dockview.api.fromJSON(layout);
                dockview.api.getPanel('a')!.api.close();
            },
        ],
    ];

    test.each(WAYS)('the only one, %s: no window opens', async (_, close) => {
        const layout = await save(false);

        close(layout);
        await windowsOpen();

        expect(opened).toBe(0);
        expect(dockview.api.getPopouts()).toEqual([]);
        expect(ids()).toEqual(['other']);
        expect(dockview.groups).toHaveLength(1);
        expect(dockview.toJSON().popoutGroups ?? []).toEqual([]);
    });

    test.each(
        WAYS
    )('one of two groups, %s: it opens with the other', async (_, close) => {
        const layout = await save(true);

        close(layout);
        await windowsOpen();

        expect(opened).toBe(1);
        expect(dockview.api.getPopouts()).toHaveLength(1);
        expect(ids()).toEqual(['b', 'other']);
        const { group } = dockview.api.getPanel('b')!;
        expect(group.api.location.type).toBe('popout');
        expect(dockview.api.getPopouts()[0].group).toBe(group);
    });
});
