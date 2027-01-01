import { fireEvent } from '@testing-library/dom';
import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewPanel } from '../../dockview/dockviewPanel';
import { IContentRenderer } from '../../dockview/types';
import { LayoutChangeEvent, LayoutChangeReason } from '../../types';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

/**
 * `onDidLayoutChange` says why the layout changed. The event is coalesced per
 * microtask, so one ping carries the union of the reasons for everything that
 * happened in the task. Only `'geometry'` is a resize; the active panel, a
 * title and params are serialized too, so they ping, but with their own reason.
 */
describe('onDidLayoutChange reasons', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let pings: LayoutChangeReason[][];

    const sorted = (e: LayoutChangeEvent): LayoutChangeReason[] =>
        [...e.reasons].sort();

    /** Flush the microtask queue so the coalesced ping dispatches. */
    const flush = (): Promise<void> => Promise.resolve();

    beforeEach(() => {
        container = document.createElement('div');
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        dockview.layout(1000, 1000);
        pings = [];
        dockview.onDidLayoutChange((e) => pings.push(sorted(e)));
    });

    afterEach(() => dockview.dispose());

    test('addPanel pings with structure (and the activation it causes)', async () => {
        dockview.addPanel({ id: 'p1', component: 'default' });
        await flush();

        expect(pings).toHaveLength(1);
        expect(pings[0]).toContain('structure');
        expect(pings[0]).toContain('activePanel');
        expect(pings[0]).not.toContain('geometry');
    });

    test.each<[LayoutChangeReason, (p1: DockviewPanel) => void]>([
        ['panelRenderer', (p1) => p1.api.setRenderer('always')],
        ['groupSettings', (p1) => (p1.group.locked = true)],
        ['groupSettings', (p1) => (p1.group.header.hidden = true)],
        ['groupSettings', (p1) => p1.group.api.setHeaderPosition('left')],
    ])('pings with exactly %s, once', async (reason, change) => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        await flush();
        pings.length = 0;

        change(p1 as DockviewPanel);
        await flush();
        change(p1 as DockviewPanel);
        await flush();
        expect(pings).toEqual([[reason]]);
    });

    test('hiding the only panel pings with panelHidden and the active panel it clears, once', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        await flush();
        pings.length = 0;

        p1.api.setHidden(true);
        await flush();
        p1.api.setHidden(true);
        await flush();
        expect(pings).toEqual([['activePanel', 'panelHidden']]);
    });

    test('hiding an inactive panel pings with exactly panelHidden, once', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({ id: 'p2', component: 'default' });
        await flush();
        pings.length = 0;

        p1.api.setHidden(true);
        await flush();
        p1.api.setHidden(true);
        await flush();
        expect(pings).toEqual([['panelHidden']]);
    });

    test.each([
        'left',
        'right',
        'top',
        'bottom',
    ] as const)('dragging the sash of a %s edge group pings with geometry', async (position) => {
        document.body.append(container);
        const group = dockview.api.addEdgeGroup(position, { id: 'edge' });
        dockview.addPanel({
            id: 'p1',
            component: 'default',
            position: { referenceGroup: 'edge' },
        });
        group.expand();
        await flush();
        pings.length = 0;

        for (const sash of document.querySelectorAll('.dv-sash')) {
            fireEvent.pointerDown(sash, { clientX: 300, clientY: 300 });
            fireEvent.pointerMove(document, { clientX: 330, clientY: 330 });
            fireEvent.pointerUp(document);
        }
        await flush();
        container.remove();
        expect(pings).toEqual([['geometry']]);
    });

    test('an edge group set to the size or visibility it has does not ping', async () => {
        const group = dockview.api.addEdgeGroup('left', { id: 'edge' });
        group.setSize({ width: 250 });
        await flush();
        pings.length = 0;

        group.setSize({ width: 250 });
        dockview.api.setEdgeGroupVisible('left', true);
        dockview.api.setEdgeGroupVisible('top', true);
        await flush();
        expect(pings).toEqual([]);
    });

    test('activating another panel pings with exactly activePanel', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({ id: 'p2', component: 'default' });
        await flush();
        pings.length = 0;

        p1.api.setActive();
        await flush();

        expect(pings).toEqual([['activePanel']]);
    });

    test('a tab switch pings with geometry only when the constraints differ', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        const p2 = dockview.addPanel({ id: 'p2', component: 'default' });
        const p3 = dockview.addPanel({
            id: 'p3',
            component: 'default',
            minimumHeight: 300,
        });
        await flush();
        pings.length = 0;

        // p3 (min 300) -> p1 (min 100): the group's constraints change, so
        // the switch relayouts the group as well
        p1.api.setActive();
        await flush();
        expect(pings).toEqual([['activePanel', 'geometry']]);
        pings.length = 0;

        // p1 -> p2: equal constraints, nothing to relayout
        p2.api.setActive();
        await flush();
        expect(pings).toEqual([['activePanel']]);
        pings.length = 0;

        // p2 (min 100) -> p3 (min 300): constraints change again
        p3.api.setActive();
        await flush();
        expect(pings).toEqual([['activePanel', 'geometry']]);
    });

    test('setTitle pings with exactly panelTitle', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        await flush();
        pings.length = 0;

        p1.api.setTitle('renamed');
        await flush();

        expect(pings).toEqual([['panelTitle']]);
    });

    test('updateParameters pings with exactly panelParameters', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        await flush();
        pings.length = 0;

        p1.api.updateParameters({ a: 1 });
        await flush();

        expect(pings).toEqual([['panelParameters']]);
    });

    test('resizing a group pings with geometry', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            position: { direction: 'right' },
        });
        await flush();
        pings.length = 0;

        p1.group.api.setSize({ width: 300 });
        await flush();

        expect(pings).toHaveLength(1);
        expect(pings[0]).toContain('geometry');
        expect(pings[0]).not.toContain('structure');
        expect(pings[0]).not.toContain('activePanel');
    });

    test('toggling a group visibility pings with geometry', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            position: { direction: 'right' },
        });
        await flush();
        pings.length = 0;

        dockview.setVisible(p1.group, false);
        await flush();

        expect(pings).toHaveLength(1);
        expect(pings[0]).toContain('geometry');
    });

    test('maximizing a group pings with geometry', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            position: { direction: 'right' },
        });
        await flush();
        pings.length = 0;

        dockview.maximizeGroup(p1.group);
        await flush();

        expect(pings).toHaveLength(1);
        expect(pings[0]).toContain('geometry');
    });

    test('collapsing and expanding an edge group each ping with edgeGroupSettings', async () => {
        const left = dockview.addEdgeGroup('left', { id: 'left' });
        dockview.addPanel({
            id: 'p1',
            component: 'default',
            position: { referenceGroup: 'left' },
        });
        await flush();
        pings.length = 0;

        left.collapse();
        await flush();
        expect(pings).toEqual([['edgeGroupSettings']]);
        expect(dockview.toJSON().edgeGroups?.left?.collapsed).toBe(true);
        pings.length = 0;

        left.expand();
        await flush();
        expect(pings).toEqual([['edgeGroupSettings']]);
        expect(dockview.toJSON().edgeGroups?.left?.collapsed).toBeFalsy();
    });

    test('collapsing an edge group that is already collapsed does not ping', async () => {
        const left = dockview.addEdgeGroup('left', { id: 'left' });
        left.collapse();
        await flush();
        pings.length = 0;

        left.collapse();
        await flush();

        expect(pings).toEqual([]);
    });

    test('several changes in one task coalesce into one ping with the union', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({ id: 'p2', component: 'default' });
        await flush();
        pings.length = 0;

        p1.api.setTitle('renamed');
        p1.api.updateParameters({ a: 1 });
        p1.api.setActive();
        await flush();

        expect(pings).toEqual([
            ['activePanel', 'panelParameters', 'panelTitle'],
        ]);
    });

    test('the accumulated reasons reset between pings', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        await flush();
        pings.length = 0;

        p1.api.setTitle('renamed');
        await flush();
        p1.api.updateParameters({ a: 1 });
        await flush();

        expect(pings).toEqual([['panelTitle'], ['panelParameters']]);
    });

    test('the public api delivers the same reasoned event', async () => {
        const api = new DockviewApi(dockview);
        const apiPings: LayoutChangeReason[][] = [];
        api.onDidLayoutChange((e) => apiPings.push(sorted(e)));

        const p1 = api.addPanel({ id: 'p1', component: 'default' });
        await flush();
        p1.api.setTitle('renamed');
        await flush();

        expect(apiPings).toHaveLength(2);
        expect(apiPings[0]).toContain('structure');
        expect(apiPings[1]).toEqual(['panelTitle']);
        expect(apiPings).toEqual(pings);
    });

    test('a listener subscribed after a fire in the same task is not pinged for it', async () => {
        const late: LayoutChangeReason[][] = [];

        dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.onDidLayoutChange((e) => late.push(sorted(e)));
        await flush();

        expect(pings).toHaveLength(1);
        expect(late).toHaveLength(0);

        // but it is pinged for what happens afterwards
        dockview.addPanel({ id: 'p2', component: 'default' });
        await flush();

        expect(late).toHaveLength(1);
        expect(late[0]).toContain('structure');
    });
});
