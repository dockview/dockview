import { DockviewComponent, DockviewGroupPanel } from 'dockview-core';
import {
    layoutActions,
    mockPopoutWindows,
} from '../../../dockview-core/src/__tests__/__test_utils__/layoutActions';

/** A change made by a listener of another change belongs to that change. */
describe('changes made by the listeners of a change', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let announced: number;
    let log: string[];

    const panel = (id: string) => dockview.api.getPanel(id)!;
    const float = (id: string) =>
        dockview.addFloatingGroup(panel(id).group as DockviewGroupPanel);
    const places = () =>
        dockview.api.panels.map((p) => `${p.id} ${p.api.location.type}`).sort();
    const IN_GRID = ['a grid', 'b grid', 'c grid'];

    beforeEach(() => {
        mockPopoutWindows();
        container = document.createElement('div');
        document.body.append(container);
        announced = 0;
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            layoutHistory: { enabled: true },
            announcer: () => announced++,
        });
        dockview.layout(1000, 600);
        dockview.api.addPanel({ id: 'a', component: 'x' });
        for (const [id, direction] of [
            ['b', 'right'],
            ['c', 'below'],
        ] as const) {
            dockview.api.addPanel({
                id,
                component: 'x',
                position: { direction },
            });
        }
        dockview.api.clearHistory();
        log = [];
        dockview.api.onWillMutateLayout(({ kind }) => log.push(`will ${kind}`));
        dockview.api.onDidMutateLayout(({ kind }) => log.push(`did ${kind}`));
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test.each([
        'onDidLocationChange',
        'onWillMutateLayout',
    ] as const)('one made from %s is undone with it', (event) => {
        let changed = false;
        const change = () => {
            if (!changed) {
                changed = true;
                panel('b').api.close();
            }
        };
        if (event === 'onDidLocationChange') {
            panel('a').api.onDidLocationChange(change);
        } else {
            dockview.api.onWillMutateLayout(change);
        }

        float('a');
        expect(places()).toEqual(['a floating', 'c grid']);
        expect(log).toEqual(['will float', 'did float']);

        dockview.api.undo();
        expect(places()).toEqual(IN_GRID);
        expect(dockview.api.canUndo).toBe(false);
    });

    test('a popout opened during a load leaves it reported as a load', async () => {
        const saved = dockview.toJSON();
        float('a');
        log.length = 0;
        let popout: Promise<boolean> | undefined;
        dockview.api.onDidAddPanel((added) => {
            if (added.id === 'b') {
                popout ??= dockview.api.addPopoutGroup(added);
            }
        });

        dockview.fromJSON(saved);
        await popout;

        expect(log).toEqual(['will load', 'did load']);
        expect(dockview.api.canUndo).toBe(false);
        announced = 0;
        dockview.api.addPanel({ id: 'd', component: 'x' });
        expect(announced).toBeGreaterThan(0);
    });

    test('a listener that throws does not stop the next undo', () => {
        const subscription = panel('a').api.onDidLocationChange(() => {
            subscription.dispose();
            throw new Error('from the app');
        });

        expect(() => float('a')).toThrow('from the app');
        expect(log).toEqual(['will float', 'did float']);

        dockview.api.undo();
        expect(places()).toEqual(IN_GRID);
    });

    test('undos asked for during a change wait for popouts to reopen', async () => {
        const { settle } = layoutActions(dockview);
        await dockview.addPopoutGroup(panel('a').group as DockviewGroupPanel);
        await settle();
        float('a');
        await settle();
        const reopening: boolean[] = [];
        dockview.api.onWillMutateLayout(({ kind }) => {
            if (kind === 'load') {
                reopening.push(dockview.isRestoringPopouts);
            }
        });
        const seen: string[][] = [];
        dockview.api.onDidMutateLayout(() => seen.push(places()));
        const subscription = panel('b').api.onDidLocationChange(() => {
            subscription.dispose();
            // the float of b, the float of a, then the popout of a
            dockview.api.undo();
            dockview.api.undo();
            dockview.api.undo();
        });

        float('b');
        for (let i = 0; i < 4; i++) {
            await settle();
        }

        // the popout the second undo reopens is open before the third begins
        expect(seen).toContainEqual(['a popout', 'b grid', 'c grid']);
        expect(reopening).toEqual([false, false, false]);
        expect(places()).toEqual(IN_GRID);
        expect(dockview.api.canUndo).toBe(false);
    });
});
