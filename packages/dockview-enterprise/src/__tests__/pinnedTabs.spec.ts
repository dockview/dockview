import { fireEvent } from '@testing-library/dom';
import {
    DockviewComponent,
    getPanelData,
    IContentRenderer,
    LocalSelectionTransfer,
    PanelTransfer,
} from 'dockview-core';
import {
    computePinnedFirstOrder,
    computePinnedRowDropIndex,
    PinnedTabsService,
} from '../pinnedTabsService';
import { withHostVeto } from './__test_utils__/hostVeto';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    constructor() {
        this.element.className = 'dv-test-content';
    }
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
 * Pinned tabs (Phase 1: model + ordering). Pinned tabs render before all
 * unpinned tabs in their group; pin order is stable (pin appends to the pinned
 * block, unpin returns to the start of the unpinned block). Owned by the
 * PinnedTabs module and dormant unless `pinnedTabs.enabled` is set.
 */
describe('pinned tabs: ordering math', () => {
    const isPinnedIn =
        (pinned: string[]) =>
        (id: string): boolean =>
            pinned.includes(id);

    test('pinning one tab moves it to the front', () => {
        expect(
            computePinnedFirstOrder(['a', 'b', 'c'], isPinnedIn(['c']), ['c'])
        ).toEqual(['c', 'a', 'b']);
    });

    test('pinned tabs follow pinnedOrder, not strip order', () => {
        expect(
            computePinnedFirstOrder(
                ['a', 'b', 'c', 'd'],
                isPinnedIn(['b', 'd']),
                ['d', 'b']
            )
        ).toEqual(['d', 'b', 'a', 'c']);
    });

    test('a pinned id missing from pinnedOrder sorts after known ones', () => {
        // `a` is pinned but not in pinnedOrder → ranks last among pinned.
        expect(
            computePinnedFirstOrder(['a', 'b', 'c'], isPinnedIn(['a', 'c']), [
                'c',
            ])
        ).toEqual(['c', 'a', 'b']);
    });

    test('no pinned tabs leaves order untouched', () => {
        expect(
            computePinnedFirstOrder(['a', 'b', 'c'], isPinnedIn([]), [])
        ).toEqual(['a', 'b', 'c']);
    });

    test('unpinned tabs keep their relative order behind the pinned block', () => {
        expect(
            computePinnedFirstOrder(['a', 'b', 'c', 'd'], isPinnedIn(['c']), [
                'c',
            ])
        ).toEqual(['c', 'a', 'b', 'd']);
    });
});

describe('pinned tabs: row reorder index math', () => {
    // Three tabs, 20px wide, laid out at x = [0, 20, 40] → midpoints [10, 30, 50].
    const midpoints = [10, 30, 50];

    test('dragging the first tab past the last lands it at the end', () => {
        // pointer past every midpoint → slot 3; from 0 → target 2.
        expect(computePinnedRowDropIndex(midpoints, 55, 0)).toBe(2);
    });

    test('dragging the last tab before the first lands it at the front', () => {
        // pointer before every midpoint → slot 0; from 2 → target 0.
        expect(computePinnedRowDropIndex(midpoints, 5, 2)).toBe(0);
    });

    test('dragging the first tab just past the second midpoint lands it second', () => {
        // pointer past midpoints [10, 30] → slot 2; from 0 → target 1.
        expect(computePinnedRowDropIndex(midpoints, 35, 0)).toBe(1);
    });

    test('a drop that does not cross a midpoint is a no-op (target === from)', () => {
        // Dragging the middle tab, pointer between tabs 0 and 1 → slot 1; from 1.
        expect(computePinnedRowDropIndex(midpoints, 15, 1)).toBe(1);
    });

    test('the result is clamped to the last valid index', () => {
        // A far-right pointer never exceeds count - 1.
        expect(computePinnedRowDropIndex(midpoints, 9999, 1)).toBe(2);
    });

    test('a single tab always maps to index 0', () => {
        expect(computePinnedRowDropIndex([10], 9999, 0)).toBe(0);
        expect(computePinnedRowDropIndex([10], -9999, 0)).toBe(0);
    });
});

describe('pinned tabs: integration', () => {
    let container: HTMLElement;

    const make = (
        pinnedTabs: DockviewComponent['options']['pinnedTabs']
    ): DockviewComponent => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            pinnedTabs,
        });
        dockview.layout(1000, 1000);
        return dockview;
    };

    afterEach(() => {
        container.remove();
    });

    const threePanels = (dockview: DockviewComponent) => {
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        const order = () => a.api.group.model.panels.map((p) => p.id);
        return { a, b, c, order };
    };

    const tabEl = (panel: { api: any }): HTMLElement => {
        const id = panel.api.group.model.header.getTabId(panel.id)!;
        return document.getElementById(id)!;
    };

    test('a pinned tab is labelled by default (marker + glyph, not compact)', () => {
        const dockview = make({ enabled: true });
        const { c } = threePanels(dockview);

        expect(tabEl(c).classList.contains('dv-tab--pinned')).toBe(false);
        expect(tabEl(c).querySelector('.dv-tab-pin')).toBeNull();

        c.api.setPinned(true);

        expect(tabEl(c).classList.contains('dv-tab--pinned')).toBe(true);
        // Default is labelled, not compact.
        expect(tabEl(c).classList.contains('dv-tab--pinned-compact')).toBe(
            false
        );
        // A pin glyph is injected.
        expect(tabEl(c).querySelector('.dv-tab-pin')).not.toBeNull();

        c.api.setPinned(false);
        expect(tabEl(c).classList.contains('dv-tab--pinned')).toBe(false);
        expect(tabEl(c).querySelector('.dv-tab-pin')).toBeNull();
    });

    test('a custom tab renderer is not disrupted when pinned', () => {
        // A component with a custom tab renderer (its own markup).
        const localContainer = document.createElement('div');
        document.body.appendChild(localContainer);
        const dockview = new DockviewComponent(localContainer, {
            createComponent: () => new TestPanel(),
            createTabComponent: () => ({
                element: (() => {
                    const e = document.createElement('div');
                    e.className = 'my-custom-tab';
                    return e;
                })(),
                init: () => undefined,
                dispose: () => undefined,
            }),
            pinnedTabs: { enabled: true, compact: true },
        });
        dockview.layout(1000, 1000);

        const p = dockview.addPanel({
            id: 'p',
            component: 'default',
            tabComponent: 'custom',
        });
        p.api.setPinned(true);

        const tab = document.getElementById(
            p.api.group.model.header.getTabId('p')!
        )!;
        // The pinned marker class is applied so the custom tab can style itself.
        expect(tab.classList.contains('dv-tab--pinned')).toBe(true);
        // But no glyph is injected and the custom markup is intact.
        expect(tab.querySelector('.dv-tab-pin')).toBeNull();
        expect(tab.querySelector('.my-custom-tab')).not.toBeNull();

        localContainer.remove();
    });

    test('compact: true renders the pinned tab icon-only', () => {
        const dockview = make({ enabled: true, compact: true });
        const { c } = threePanels(dockview);

        c.api.setPinned(true);

        expect(tabEl(c).classList.contains('dv-tab--pinned')).toBe(true);
        expect(tabEl(c).classList.contains('dv-tab--pinned-compact')).toBe(
            true
        );
        expect(tabEl(c).querySelector('.dv-tab-pin')).not.toBeNull();
    });

    test('the pinned class survives a reorder', () => {
        const dockview = make({ enabled: true });
        const { a, c } = threePanels(dockview);

        c.api.setPinned(true);
        // reorder the unpinned tabs
        a.api.moveTo({ index: 2 });

        expect(tabEl(c).classList.contains('dv-tab--pinned')).toBe(true);
    });

    test('pinning reorders the tab so pinned tabs render first', () => {
        const dockview = make({ enabled: true });
        const { c, order } = threePanels(dockview);

        expect(order()).toEqual(['a', 'b', 'c']);

        c.api.setPinned(true);

        expect(c.api.isPinned).toBe(true);
        expect(order()).toEqual(['c', 'a', 'b']);
    });

    test('multiple pinned tabs keep pin order; unpin returns to the unpinned block', () => {
        const dockview = make({ enabled: true });
        const { b, c, order } = threePanels(dockview);

        c.api.setPinned(true);
        b.api.setPinned(true);
        // pinned in pin sequence [c, b], unpinned [a]
        expect(order()).toEqual(['c', 'b', 'a']);

        c.api.setPinned(false);
        // pinned [b]; c re-joins the unpinned block at its front
        expect(c.api.isPinned).toBe(false);
        expect(order()).toEqual(['b', 'c', 'a']);
    });

    test('fires onDidChangePinned (panel) and onDidPanelPinnedChange (component)', () => {
        const dockview = make({ enabled: true });
        const { c } = threePanels(dockview);

        const panelEvents: boolean[] = [];
        const componentEvents: { id: string; isPinned: boolean }[] = [];
        c.api.onDidChangePinned((e) => panelEvents.push(e.isPinned));
        dockview.api.onDidPanelPinnedChange((e) =>
            componentEvents.push({ id: e.panel.id, isPinned: e.isPinned })
        );

        c.api.setPinned(true);
        c.api.setPinned(false);

        expect(panelEvents).toEqual([true, false]);
        expect(componentEvents).toEqual([
            { id: 'c', isPinned: true },
            { id: 'c', isPinned: false },
        ]);
    });

    test('dormant unless enabled: setPinned is a no-op when pinnedTabs is unset', () => {
        const dockview = make(undefined);
        const { c, order } = threePanels(dockview);

        c.api.setPinned(true);

        expect(c.api.isPinned).toBe(false);
        expect(order()).toEqual(['a', 'b', 'c']);
    });

    test('dormant unless enabled: setPinned is a no-op when enabled is false', () => {
        const dockview = make({ enabled: false });
        const { c, order } = threePanels(dockview);

        c.api.setPinned(true);

        expect(c.api.isPinned).toBe(false);
        expect(order()).toEqual(['a', 'b', 'c']);
    });

    test('a pinned panel moved into another group lands in its pinned block', () => {
        const dockview = make({ enabled: true });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        a.api.setPinned(true);

        // A second group holding two unpinned panels.
        const z1 = dockview.addPanel({
            id: 'z1',
            component: 'default',
            position: { direction: 'right' },
        });
        dockview.addPanel({
            id: 'z2',
            component: 'default',
            position: { referenceGroup: z1.api.group },
        });
        const order = () => z1.api.group.model.panels.map((p) => p.id);
        expect(order()).toEqual(['z1', 'z2']);

        // No pin-change event fires on a cross-group move; the pinned panel
        // must still be placed ahead of the destination's unpinned tabs.
        a.api.moveTo({ group: z1.api.group });

        expect(a.api.group).toBe(z1.api.group);
        expect(a.api.isPinned).toBe(true);
        expect(order()).toEqual(['a', 'z1', 'z2']);
    });

    test('a pinned panel moved into a group with pinned tabs appends to the pinned block', () => {
        const dockview = make({ enabled: true });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        a.api.setPinned(true);

        const z1 = dockview.addPanel({
            id: 'z1',
            component: 'default',
            position: { direction: 'right' },
        });
        const z2 = dockview.addPanel({
            id: 'z2',
            component: 'default',
            position: { referenceGroup: z1.api.group },
        });
        z2.api.setPinned(true);
        const order = () => z1.api.group.model.panels.map((p) => p.id);
        expect(order()).toEqual(['z2', 'z1']);

        a.api.moveTo({ group: z1.api.group });

        // Existing pinned block first, the arrival after it, unpinned last.
        expect(order()).toEqual(['z2', 'a', 'z1']);
        // The destination's active panel is not stolen by the enforcement.
        expect(z1.api.group.model.activePanel?.id).toBe('a');
    });

    test('an unpinned panel moved into a group with pinned tabs stays behind them', () => {
        const dockview = make({ enabled: true });
        const a = dockview.addPanel({ id: 'a', component: 'default' });

        const z1 = dockview.addPanel({
            id: 'z1',
            component: 'default',
            position: { direction: 'right' },
        });
        z1.api.setPinned(true);
        const order = () => z1.api.group.model.panels.map((p) => p.id);

        // Drop at index 0, ahead of the pinned tab.
        a.api.moveTo({ group: z1.api.group, index: 0 });

        expect(order()).toEqual(['z1', 'a']);
    });

    test('an API move keeps a tab on its side of the pinned block', () => {
        const dockview = make({ enabled: true });
        const { a, b, c, order } = threePanels(dockview);
        dockview.addPanel({ id: 'd', component: 'default' });
        a.api.setPinned(true);
        b.api.setPinned(true);
        expect(order()).toEqual(['a', 'b', 'c', 'd']);

        // an unpinned tab cannot land before the pinned block
        c.api.moveTo({ index: 0 });
        expect(order()).toEqual(['a', 'b', 'c', 'd']);

        // a pinned tab cannot land after it
        a.api.moveTo({ index: 3 });
        expect(order()).toEqual(['b', 'a', 'c', 'd']);
        expect(a.api.isPinned).toBe(true);
    });

    test('a pinned tab moved by index never splits a tab group', () => {
        const dockview = make({ enabled: true });
        const { a, order } = threePanels(dockview);
        dockview.addPanel({ id: 'd', component: 'default' });
        const groupId = a.api.group.id;
        const x = dockview.api.createTabGroup({ groupId, label: 'X' });
        for (const panelId of ['b', 'c', 'd']) {
            dockview.api.addPanelToTabGroup({
                groupId,
                panelId,
                tabGroupId: x.id,
            });
        }
        a.api.setPinned(true);

        a.api.moveTo({ index: 2 });

        expect(order()).toEqual(['a', 'b', 'c', 'd']);
        expect(x.panelIds).toEqual(['b', 'c', 'd']);
    });

    test('pinning a tab takes it out of its tab group', () => {
        const dockview = make({ enabled: true });
        const { a, order } = threePanels(dockview);
        const groupId = a.api.group.id;
        const x = dockview.api.createTabGroup({ groupId, label: 'X' });
        for (const panelId of ['b', 'c']) {
            dockview.api.addPanelToTabGroup({
                groupId,
                panelId,
                tabGroupId: x.id,
            });
        }
        const removed: string[] = [];
        dockview.api.onDidRemovePanelFromTabGroup((e) =>
            removed.push(e.panelId)
        );

        dockview.getGroupPanel('c')!.api.setPinned(true);

        expect(order()).toEqual(['c', 'a', 'b']);
        expect(x.panelIds).toEqual(['b']);
        expect(removed).toEqual(['c']);
    });

    test('adding a pinned tab to a tab group unpins it', () => {
        const dockview = make({ enabled: true });
        const { a, b, order } = threePanels(dockview);
        const groupId = a.api.group.id;
        a.api.setPinned(true);
        const x = dockview.api.createTabGroup({ groupId, label: 'X' });
        dockview.api.addPanelToTabGroup({
            groupId,
            panelId: 'c',
            tabGroupId: x.id,
        });

        dockview.api.addPanelToTabGroup({
            groupId,
            panelId: 'a',
            tabGroupId: x.id,
            index: 0,
        });

        expect(a.api.isPinned).toBe(false);
        expect(x.panelIds).toEqual(['a', 'c']);
        expect(order()).toEqual(['b', 'a', 'c']);
        expect(b.api.isPinned).toBe(false);
    });

    test('with pinning turned off, a still-flagged tab can join a tab group', () => {
        const dockview = make({ enabled: true });
        const { a, order } = threePanels(dockview);
        const groupId = a.api.group.id;
        dockview.getGroupPanel('c')!.api.setPinned(true);
        dockview.updateOptions({ pinnedTabs: { enabled: false } });
        const x = dockview.api.createTabGroup({ groupId, label: 'X' });

        dockview.api.addPanelToTabGroup({
            groupId,
            panelId: 'a',
            tabGroupId: x.id,
        });
        dockview.api.addPanelToTabGroup({
            groupId,
            panelId: 'c',
            tabGroupId: x.id,
        });

        expect(x.panelIds).toEqual(['a', 'c']);
        expect(order()).toEqual(['a', 'c', 'b']);
    });

    test('resolving a drop across the boundary asks for the flip, changing nothing', () => {
        const dockview = make({
            enabled: true,
            togglePinOnCrossBoundaryDrag: true,
        });
        const { c, order } = threePanels(dockview);
        c.api.setPinned(true);
        expect(order()).toEqual(['c', 'a', 'b']);

        const svc = dockview.pinnedTabsService!;
        expect(svc.resolveDrop(c.api.group, 'c', 2)).toEqual({
            index: 2,
            pinned: false,
        });
        expect(c.api.isPinned).toBe(true);
        expect(order()).toEqual(['c', 'a', 'b']);
    });

    /** A header drop of `panelId` at `index`, dragged from `viewId`. */
    const dropOnStrip = (
        dockview: DockviewComponent,
        panel: { api: any },
        index: number,
        viewId: string = dockview.id,
        tabGroup: { id: string; index: number } | null = null
    ): void => {
        const group = panel.api.group;
        const transfer = LocalSelectionTransfer.getInstance<PanelTransfer>();
        transfer.setData(
            [new PanelTransfer(viewId, group.id, panel.api.id)],
            PanelTransfer.prototype
        );
        group.model.header.tabs.fireDrop({
            event: new Event('drop'),
            index,
            targetTabGroupId: tabGroup?.id ?? null,
            indexInTabGroup: tabGroup?.index,
        });
        transfer.clearData(PanelTransfer.prototype);
    };

    /** `c` pinned in front of tab group X = [a, b]. */
    const pinnedBeforeTabGroup = (dockview: DockviewComponent) => {
        const { a, c, order } = threePanels(dockview);
        const x = dockview.api.createTabGroup({ groupId: a.api.group.id });
        for (const panelId of ['a', 'b']) {
            dockview.api.addPanelToTabGroup({
                groupId: a.api.group.id,
                tabGroupId: x.id,
                panelId,
            });
        }
        c.api.setPinned(true);
        expect(order()).toEqual(['c', 'a', 'b']);
        return { c, x, order };
    };

    test('in clamp mode a pinned tab dropped into a tab group stays pinned, out of it', () => {
        const dockview = make({ enabled: true });
        const { c, x, order } = pinnedBeforeTabGroup(dockview);

        // between a and b
        dropOnStrip(dockview, c, 1, dockview.id, { id: x.id, index: 1 });

        expect(c.api.isPinned).toBe(true);
        expect(x.panelIds).toEqual(['a', 'b']);
        expect(order()).toEqual(['c', 'a', 'b']);
    });

    test('with togglePinOnCrossBoundaryDrag a pinned tab dropped into a tab group unpins and joins it', () => {
        const dockview = make({
            enabled: true,
            togglePinOnCrossBoundaryDrag: true,
        });
        const { c, x, order } = pinnedBeforeTabGroup(dockview);

        dropOnStrip(dockview, c, 1, dockview.id, { id: x.id, index: 1 });

        expect(c.api.isPinned).toBe(false);
        expect(x.panelIds).toEqual(['a', 'c', 'b']);
        expect(order()).toEqual(['a', 'c', 'b']);
    });

    test('a header drop across the boundary flips the pin, then lands there', () => {
        const dockview = make({
            enabled: true,
            togglePinOnCrossBoundaryDrag: true,
        });
        const { c, order } = threePanels(dockview);
        c.api.setPinned(true);

        dropOnStrip(dockview, c, 2);

        expect(c.api.isPinned).toBe(false);
        expect(order()).toEqual(['a', 'b', 'c']);
    });

    test('a clamped header drop reports where it lands', () => {
        const dockview = make({ enabled: true });
        const { a, c, order } = threePanels(dockview);
        c.api.setPinned(true);
        const at: unknown[] = [];
        dockview.onWillDrop((event) => at.push(event.at));

        // an unpinned tab dropped before the pinned one is clamped after it
        dropOnStrip(dockview, a, 0);

        expect(at).toEqual([{ index: 1 }]);
        expect(order()).toEqual(['c', 'a', 'b']);
    });

    test('a cancelled drop across the boundary keeps the pin', () => {
        const dockview = make({
            enabled: true,
            togglePinOnCrossBoundaryDrag: true,
        });
        const { c, order } = threePanels(dockview);
        c.api.setPinned(true);
        dockview.onWillDrop((event) => event.preventDefault());

        dropOnStrip(dockview, c, 2);

        expect(c.api.isPinned).toBe(true);
        expect(order()).toEqual(['c', 'a', 'b']);
    });

    test('a tab from another dockview never changes a local pin', () => {
        const dockview = make({
            enabled: true,
            togglePinOnCrossBoundaryDrag: true,
        });
        const { c, order } = threePanels(dockview);
        c.api.setPinned(true);
        const drops: (number | undefined)[] = [];
        dockview.onDidDrop((event) => drops.push(event.index));

        // the dragged tab shares local `c`'s id
        dropOnStrip(dockview, c, 2, 'another-dockview');

        expect(c.api.isPinned).toBe(true);
        expect(order()).toEqual(['c', 'a', 'b']);
        // and its drop index is not clamped to the local pin boundary
        expect(drops).toEqual([2]);
    });

    test('the active panel survives a pin reorder', () => {
        const dockview = make({ enabled: true });
        const { a, c, order } = threePanels(dockview);

        a.api.setActive();
        expect(a.api.isActive).toBe(true);

        c.api.setPinned(true);

        expect(order()).toEqual(['c', 'a', 'b']);
        expect(a.api.isActive).toBe(true);
    });

    test('pinned tabs are kept out of the overflow dropdown', () => {
        const dockview = make({ enabled: true });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        const tabs = (a.api.group.model.header as any).tabs;
        const excluded = (panelId: string): boolean =>
            tabs._isExcludedFromOverflow(
                tabs._tabs.find((t: any) => t.value.panel.id === panelId).value
            );

        c.api.setPinned(true);
        expect(excluded('c')).toBe(true);
        expect(excluded('a')).toBe(false);

        c.api.setPinned(false);
        expect(excluded('c')).toBe(false);
    });

    test('each group is wired with a clamping drop-index resolver', () => {
        const dockview = make({
            enabled: true,
            togglePinOnCrossBoundaryDrag: false,
        });
        const first = dockview.addPanel({ id: 'first', component: 'default' });
        // Spy on the header prototype before the next group is created so its
        // wiring call is captured.
        const proto = Object.getPrototypeOf(first.api.group.model.header);
        const spy = jest.spyOn(proto, 'setDropIndexResolver');

        const x = dockview.addPanel({
            id: 'x',
            component: 'default',
            position: { direction: 'right' },
        });
        dockview.addPanel({ id: 'y', component: 'default' }); // joins x's group

        expect(spy).toHaveBeenCalled();
        const resolve = spy.mock.calls[spy.mock.calls.length - 1][0] as (
            panelId: string,
            index: number
        ) => unknown;

        x.api.setPinned(true); // group [x(pinned), y]; boundary for dragging y = 1
        // An unpinned tab cannot land left of the pin boundary.
        expect(resolve('y', 0)).toEqual({ index: 1 });
        // A pinned tab cannot land in the unpinned zone.
        expect(resolve('x', 5)).toEqual({ index: 0 });

        spy.mockRestore();
    });

    // Spy on `setPinnedSticky` on the header prototype before the next group is
    // created so its group-add wiring call is captured.
    const captureStickyCalls = (
        dockview: DockviewComponent,
        anchor: { api: any }
    ): boolean[] => {
        const spy = jest.spyOn(
            Object.getPrototypeOf(anchor.api.group.model.header),
            'setPinnedSticky'
        );
        dockview.addPanel({
            id: 'fresh',
            component: 'default',
            position: { direction: 'right' },
        });
        const calls = spy.mock.calls.map((c) => c[0] as boolean);
        spy.mockRestore();
        return calls;
    };

    test('inline mode wires each group for sticky-on-scroll pinned tabs', () => {
        const dockview = make({ enabled: true });
        const anchor = dockview.addPanel({ id: 'a', component: 'default' });
        expect(captureStickyCalls(dockview, anchor)).toEqual([true]);
    });

    test('stickyScroll: false opts a group out of sticky wiring', () => {
        const dockview = make({ enabled: true, stickyScroll: false });
        const anchor = dockview.addPanel({ id: 'a', component: 'default' });
        expect(captureStickyCalls(dockview, anchor)).toEqual([]);
    });

    test('separate-row mode does not use sticky (the row is always visible)', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const anchor = dockview.addPanel({ id: 'a', component: 'default' });
        expect(captureStickyCalls(dockview, anchor)).toEqual([]);
    });
});

describe('pinned tabs: one owner for pin state', () => {
    let container: HTMLElement;

    const make = (
        pinnedTabs: DockviewComponent['options']['pinnedTabs'] = {
            enabled: true,
        }
    ): DockviewComponent => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            pinnedTabs,
        });
        dockview.layout(1000, 1000);
        return dockview;
    };

    afterEach(() => {
        container.remove();
    });

    const tabEl = (panel: { id: string; api: any }): HTMLElement =>
        document.getElementById(
            panel.api.group.model.header.getTabId(panel.id)!
        )!;
    // pinned tabs stay put as the strip scrolls (inline mode)
    const sticky = (panel: { id: string; api: any }): boolean =>
        tabEl(panel).classList.contains('dv-tab--pinned-sticky');
    const order = (dockview: DockviewComponent): string[] =>
        dockview.groups[0].model.panels.map((p) => p.id);

    test('a tab pinned in a group restored with addGroupFromJSON stays pinned in the strip', async () => {
        const dockview = make();
        dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({
            id: 'b',
            component: 'default',
            position: { direction: 'right' },
        });
        b.api.setPinned(true);
        const state = dockview.serializeGroup(b.api.group);
        dockview.removeGroup(b.api.group);

        dockview.addGroupFromJSON(state);
        await Promise.resolve(); // the strip refreshes after the add

        const restored = dockview.getGroupPanel('b')!;
        expect(restored.api.isPinned).toBe(true);
        expect(sticky(restored)).toBe(true);
    });

    test('a tab a reuse restore unpins is no longer held as pinned', () => {
        const dockview = make();
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        dockview.addPanel({ id: 'b', component: 'default' });
        const saved = dockview.toJSON();
        a.api.setPinned(true);

        dockview.fromJSON(saved, { reuseExistingPanels: true });

        const restored = dockview.getGroupPanel('a')!;
        expect(restored.api.isPinned).toBe(false);
        expect(sticky(restored)).toBe(false);
    });

    test('turning pinning off reports tabs unpinned until it is turned back on', () => {
        const dockview = make();
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        dockview.addPanel({ id: 'b', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        c.api.setPinned(true);
        const events: boolean[] = [];
        c.api.onDidChangePinned((e) => events.push(e.isPinned));

        dockview.updateOptions({ pinnedTabs: { enabled: false } });

        expect(c.api.isPinned).toBe(false);
        expect(tabEl(c).classList.contains('dv-tab--pinned')).toBe(false);
        expect(order(dockview)).toEqual(['c', 'a', 'b']);

        a.api.moveTo({ index: 0 });
        dockview.updateOptions({ pinnedTabs: { enabled: true } });

        expect(c.api.isPinned).toBe(true);
        expect(tabEl(c).classList.contains('dv-tab--pinned')).toBe(true);
        expect(order(dockview)).toEqual(['c', 'a', 'b']);
        expect(events).toEqual([false, true]);
    });

    test('core re-sorts the strip when pinning is turned on or off', () => {
        const dockview = make();
        dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        b.api.setPinned(true);
        dockview.updateOptions({ pinnedTabs: { enabled: false } });
        dockview.getGroupPanel('a')!.api.moveTo({ index: 0 });
        dockview.updateOptions({ pinnedTabs: { enabled: true } });

        expect(order(dockview)).toEqual(['b', 'a']);
    });

    test('a flagged tab moved into another group’s tab group while pinning is off stays in it', () => {
        const dockview = make();
        dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        const x = dockview.addPanel({
            id: 'x',
            component: 'default',
            position: { direction: 'right' },
        });
        b.api.setPinned(true);
        dockview.updateOptions({ pinnedTabs: { enabled: false } });
        const other = x.api.group;
        const tabGroup = dockview.api.createTabGroup({ groupId: other.id });
        dockview.api.addPanelToTabGroup({
            groupId: other.id,
            tabGroupId: tabGroup.id,
            panelId: 'x',
        });

        b.api.moveTo({ group: other, at: { tabGroup } });
        dockview.updateOptions({ pinnedTabs: { enabled: true } });

        expect(tabGroup.panelIds).toEqual(['x', 'b']);
        expect(b.api.isPinned).toBe(false);
    });

    test('switching pinning re-sorts each group once and tells the component', () => {
        const dockview = make();
        const panels = ['a', 'b', 'c'].map((id) =>
            dockview.addPanel({ id, component: 'default' })
        );
        panels[1].api.setPinned(true);
        panels[2].api.setPinned(true);
        const model = panels[0].api.group.model;
        const reconcile = jest.spyOn(model, 'reconcilePinnedOrder');
        const changes: string[] = [];
        dockview.onDidPanelPinnedChange((e) =>
            changes.push(`${e.panel.id}:${e.isPinned}`)
        );

        dockview.updateOptions({ pinnedTabs: { enabled: false } });

        expect(reconcile).toHaveBeenCalledTimes(1);
        expect(changes).toEqual(['b:false', 'c:false']);
    });

    test('a flagged tab that joins a tab group while pinning is off stays in it', () => {
        const dockview = make();
        dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        b.api.setPinned(true);
        dockview.updateOptions({ pinnedTabs: { enabled: false } });
        const group = b.api.group;
        const tabGroup = dockview.api.createTabGroup({ groupId: group.id });
        dockview.api.addPanelToTabGroup({
            groupId: group.id,
            tabGroupId: tabGroup.id,
            panelId: 'b',
        });

        dockview.updateOptions({ pinnedTabs: { enabled: true } });

        expect(tabGroup.panelIds).toEqual(['b']);
        expect(b.api.isPinned).toBe(false);
    });
});

describe('pinned tabs: reorder guard', () => {
    const makeService = (pinnedTabs: unknown): PinnedTabsService => {
        const stub: any = () => ({ dispose() {} });
        return new PinnedTabsService({
            options: { pinnedTabs },
            onDidPanelPinnedChange: stub,
            onDidAddGroup: stub,
            onDidRemoveGroup: stub,
            onDidOptionsChange: stub,
            onDidLayoutFromJSON: stub,
            onDidRemovePanel: stub,
            onDidMovePanel: stub,
        } as any);
    };

    const grp = (
        panels: { id: string; pinned: boolean; setPinned?: jest.Mock }[]
    ): any => ({
        model: {
            panels: panels.map((p) => ({
                id: p.id,
                api: {
                    isPinned: p.pinned,
                    setPinned: p.setPinned ?? jest.fn(),
                },
            })),
        },
    });

    describe('clamp (togglePinOnCrossBoundaryDrag: false)', () => {
        const svc = makeService({
            enabled: true,
            togglePinOnCrossBoundaryDrag: false,
        });
        const g = grp([
            { id: 'p', pinned: true },
            { id: 'a', pinned: false },
            { id: 'b', pinned: false },
        ]);

        test('an unpinned tab is clamped to the pin boundary', () => {
            expect(svc.resolveDrop(g, 'a', 0)).toEqual({ index: 1 });
        });

        test('an unpinned tab inside the unpinned zone is left alone', () => {
            expect(svc.resolveDrop(g, 'a', 2)).toEqual({ index: 2 });
        });

        test('a pinned tab is clamped back into the pinned block', () => {
            expect(svc.resolveDrop(g, 'p', 2)).toEqual({ index: 0 });
        });

        test('a pinned tab inside the pinned block is left alone', () => {
            expect(svc.resolveDrop(g, 'p', 0)).toEqual({ index: 0 });
        });

        test('the boundary excludes the dragged panel (two pinned)', () => {
            const g2 = grp([
                { id: 'p1', pinned: true },
                { id: 'p2', pinned: true },
                { id: 'a', pinned: false },
            ]);
            expect(svc.resolveDrop(g2, 'a', 1)).toEqual({ index: 2 });
            expect(svc.resolveDrop(g2, 'p1', 2)).toEqual({ index: 1 });
        });

        test('a panel not in the group passes through', () => {
            expect(svc.resolveDrop(g, 'missing', 0)).toEqual({ index: 0 });
        });
    });

    test('disabled feature passes the index through unchanged', () => {
        const svc = makeService({ enabled: false });
        const g = grp([
            { id: 'p', pinned: true },
            { id: 'a', pinned: false },
        ]);
        expect(svc.resolveDrop(g, 'a', 0)).toEqual({ index: 0 });
    });

    test('the default (no togglePinOnCrossBoundaryDrag) clamps, not flips', async () => {
        const svc = makeService({ enabled: true });
        const setPinned = jest.fn();
        const g = grp([
            { id: 'p', pinned: true },
            { id: 'a', pinned: false, setPinned },
        ]);

        // Cross-boundary drop is clamped to the boundary, and nothing flips.
        expect(svc.resolveDrop(g, 'a', 0)).toEqual({ index: 1 });
        await Promise.resolve();
        expect(setPinned).not.toHaveBeenCalled();
    });

    describe('flip (togglePinOnCrossBoundaryDrag: true)', () => {
        test('dragging an unpinned tab into the pinned zone pins it', () => {
            const svc = makeService({
                enabled: true,
                togglePinOnCrossBoundaryDrag: true,
            });
            const setPinned = jest.fn();
            const g = grp([
                { id: 'p', pinned: true },
                { id: 'a', pinned: false, setPinned },
            ]);

            // the drop pins it before the move, so the strip places it in
            // the block; resolving changes nothing
            expect(svc.resolveDrop(g, 'a', 0)).toEqual({
                index: 0,
                pinned: true,
            });
            expect(setPinned).not.toHaveBeenCalled();
        });

        test('dragging a pinned tab into the unpinned zone unpins it', () => {
            const svc = makeService({
                enabled: true,
                togglePinOnCrossBoundaryDrag: true,
            });
            const setPinned = jest.fn();
            const g = grp([
                { id: 'p', pinned: true, setPinned },
                { id: 'a', pinned: false },
            ]);

            // boundary excluding p = 0; index 1 crosses into the unpinned zone
            expect(svc.resolveDrop(g, 'p', 1)).toEqual({
                index: 1,
                pinned: false,
            });
            expect(setPinned).not.toHaveBeenCalled();
        });
    });

    // A drag that originated in the pinned second row always flips (unpins) a
    // drop past the boundary: the row is the only handle on the tab, so a
    // drag-out is a deliberate unpin regardless of the clamp/flip option.
    describe('row-originated drag (unpin-by-drag-out)', () => {
        test('a drag out of the row unpins even in clamp mode', async () => {
            const svc = makeService({
                enabled: true,
                togglePinOnCrossBoundaryDrag: false,
            });
            const setPinned = jest.fn();
            const g = grp([
                { id: 'p', pinned: true, setPinned },
                { id: 'a', pinned: false },
            ]);

            svc.beginRowDrag('p');
            // Not clamped back to the boundary: the drop index is honoured,
            // and the drop unpins the panel.
            expect(svc.resolveDrop(g, 'p', 1)).toEqual({
                index: 1,
                pinned: false,
            });
            await Promise.resolve();
            expect(setPinned).not.toHaveBeenCalled();
        });

        test('the forced flip ends with the drag (clamp restored)', () => {
            const svc = makeService({
                enabled: true,
                togglePinOnCrossBoundaryDrag: false,
            });
            const setPinned = jest.fn();
            const g = grp([
                { id: 'p', pinned: true, setPinned },
                { id: 'a', pinned: false },
            ]);

            svc.beginRowDrag('p');
            svc.endRowDrag();
            // Back to clamp: a pinned tab is pinned-clamped to the boundary.
            expect(svc.resolveDrop(g, 'p', 1)).toEqual({ index: 0 });
            expect(setPinned).not.toHaveBeenCalled();
        });

        test('the forced flip is scoped to the row-dragged panel only', () => {
            const svc = makeService({
                enabled: true,
                togglePinOnCrossBoundaryDrag: false,
            });
            const g = grp([
                { id: 'p1', pinned: true },
                { id: 'p2', pinned: true },
                { id: 'a', pinned: false },
            ]);

            svc.beginRowDrag('p1');
            // p2 is not the row-dragged panel → still clamped to its boundary.
            expect(svc.resolveDrop(g, 'p2', 2)).toEqual({ index: 1 });
        });
    });
});

describe('pinned tabs: serialization', () => {
    const containers: HTMLElement[] = [];

    const make = (
        pinnedTabs: DockviewComponent['options']['pinnedTabs']
    ): DockviewComponent => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        containers.push(container);
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            pinnedTabs,
        });
        dockview.layout(1000, 1000);
        return dockview;
    };

    afterEach(() => {
        while (containers.length) {
            containers.pop()!.remove();
        }
    });

    const buildPinned = (dockview: DockviewComponent): void => {
        dockview.addPanel({ id: 'a', component: 'default' });
        dockview.addPanel({ id: 'b', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        c.api.setPinned(true); // order becomes [c, a, b]
    };

    test('toJSON emits pinned only for pinned panels', () => {
        const dockview = make({ enabled: true });
        buildPinned(dockview);

        const json = dockview.api.toJSON();

        expect(json.panels['c'].pinned).toBe(true);
        expect(json.panels['a'].pinned).toBeUndefined();
        expect(json.panels['b'].pinned).toBeUndefined();
    });

    test('a round-trip preserves pinned state and pinned-first order', () => {
        const source = make({ enabled: true });
        buildPinned(source);
        const json = source.api.toJSON();

        const target = make({ enabled: true });
        target.api.fromJSON(json);

        const c = target.api.getPanel('c')!;
        expect(c.api.isPinned).toBe(true);
        expect(target.api.getPanel('a')!.api.isPinned).toBe(false);
        expect(c.api.group.model.panels.map((p) => p.id)).toEqual([
            'c',
            'a',
            'b',
        ]);
    });

    test('a pinned layout loads unpinned when pinning is disabled', () => {
        const source = make({ enabled: true });
        buildPinned(source);
        const json = source.api.toJSON();
        expect(json.panels['c'].pinned).toBe(true);

        // Restore into a component with pinning disabled → the `pinned` key is
        // ignored, so the tab is not left pinned-but-unmanageable.
        const target = make({ enabled: false });
        target.api.fromJSON(json);

        expect(target.api.getPanel('c')!.api.isPinned).toBe(false);
    });

    test('a layout without a pinned key loads unpinned (back-compat)', () => {
        const source = make({ enabled: true });
        source.addPanel({ id: 'a', component: 'default' });
        source.addPanel({ id: 'b', component: 'default' });
        const json = source.api.toJSON();
        expect(json.panels['a'].pinned).toBeUndefined();

        const target = make({ enabled: true });
        target.api.fromJSON(json);

        expect(target.api.getPanel('a')!.api.isPinned).toBe(false);
        expect(target.api.getPanel('b')!.api.isPinned).toBe(false);
    });
});

describe('pinned tabs: separate-row mode', () => {
    let container: HTMLElement;

    const make = (
        pinnedTabs: DockviewComponent['options']['pinnedTabs'],
        options: Partial<DockviewComponent['options']> = {}
    ): DockviewComponent => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            pinnedTabs,
            ...options,
        });
        dockview.layout(1000, 1000);
        return dockview;
    };

    afterEach(() => {
        container.remove();
    });

    const row = () => container.querySelector('.dv-pinned-row');
    const rowTabs = () =>
        Array.from(container.querySelectorAll('.dv-pinned-tab'));
    const headerHasRowClass = () =>
        !!container.querySelector('.dv-tabs-and-actions-container--pinned-row');

    const seed = (dockview: DockviewComponent) => {
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        return { a, b };
    };

    test('pinning mounts a second row containing the pinned tab', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a } = seed(dockview);

        expect(row()).toBeNull();

        a.api.setPinned(true);

        expect(row()).not.toBeNull();
        expect(headerHasRowClass()).toBe(true);
        expect(rowTabs().map((el) => el.textContent)).toEqual(['a']);
    });

    test('unpinning the last pinned tab removes (collapses) the row', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a } = seed(dockview);

        a.api.setPinned(true);
        expect(row()).not.toBeNull();

        a.api.setPinned(false);
        expect(row()).toBeNull();
        expect(headerHasRowClass()).toBe(false);
    });

    test('clicking a row tab activates its panel', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a, b } = seed(dockview);

        a.api.setPinned(true);
        b.api.setActive();
        expect(a.api.isActive).toBe(false);

        fireEvent.click(rowTabs()[0]);
        expect(a.api.isActive).toBe(true);
    });

    test('a vetoed row tab click does nothing', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a, b } = seed(dockview);

        a.api.setPinned(true);
        b.api.setActive();

        withHostVeto('click', () => {
            fireEvent.click(rowTabs()[0]);
        });
        expect(a.api.isActive).toBe(false);
    });

    describe('middle-click (tabCloseGestures.middleClick)', () => {
        const middleClick = (el: Element): boolean => {
            fireEvent.mouseDown(el, { button: 1 });
            return fireEvent(
                el,
                new MouseEvent('auxclick', {
                    button: 1,
                    bubbles: true,
                    cancelable: true,
                })
            );
        };
        const ids = (dockview: DockviewComponent) =>
            dockview.panels.map((p) => p.id);

        test('closes the row tab by default', () => {
            const dockview = make({ enabled: true, mode: 'separate-row' });
            const { a } = seed(dockview);
            a.api.setPinned(true);

            middleClick(rowTabs()[0]);
            expect(ids(dockview)).toEqual(['b']);
        });

        test('prevents the middle-button mousedown (no autoscroll) only when it closes', () => {
            const dockview = make({ enabled: true, mode: 'separate-row' });
            const { a } = seed(dockview);
            a.api.setPinned(true);
            expect(fireEvent.mouseDown(rowTabs()[0], { button: 1 })).toBe(
                false
            );
            expect(fireEvent.mouseDown(rowTabs()[0], { button: 0 })).toBe(true);

            dockview.updateOptions({
                tabCloseGestures: { middleClick: false },
            });
            expect(fireEvent.mouseDown(rowTabs()[0], { button: 1 })).toBe(true);
        });

        test('middleClick: false leaves it open', () => {
            const dockview = make(
                { enabled: true, mode: 'separate-row' },
                { tabCloseGestures: { middleClick: false } }
            );
            const { a } = seed(dockview);
            a.api.setPinned(true);

            middleClick(rowTabs()[0]);
            expect(ids(dockview)).toEqual(['a', 'b']);
        });

        test('a locked layout leaves it open', () => {
            const dockview = make(
                { enabled: true, mode: 'separate-row' },
                { locked: true }
            );
            const { a } = seed(dockview);
            a.api.setPinned(true);

            middleClick(rowTabs()[0]);
            expect(ids(dockview)).toEqual(['a', 'b']);
        });

        test('a vetoed auxclick leaves it open', () => {
            const dockview = make({ enabled: true, mode: 'separate-row' });
            const { a } = seed(dockview);
            a.api.setPinned(true);

            withHostVeto('auxclick', () => {
                middleClick(rowTabs()[0]);
            });
            expect(ids(dockview)).toEqual(['a', 'b']);
        });
    });

    test('clicking the unpin glyph unpins the panel and clears the row', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a } = seed(dockview);

        a.api.setPinned(true);
        const unpin = container.querySelector('.dv-pinned-tab-unpin')!;

        fireEvent.click(unpin);

        expect(a.api.isPinned).toBe(false);
        expect(row()).toBeNull();
    });

    test('the row tab label tracks the panel title', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a } = seed(dockview);

        a.api.setPinned(true);
        a.api.setTitle('Renamed');

        expect(rowTabs()[0].textContent).toBe('Renamed');
    });

    test('inline mode never mounts a second row', () => {
        const dockview = make({ enabled: true, mode: 'inline' });
        const { a } = seed(dockview);

        a.api.setPinned(true);

        expect(row()).toBeNull();
    });

    // Give each row tab a fixed geometry (jsdom has no layout): 20px-wide tabs
    // laid out left-to-right, so midpoints are [10, 30, 50, ...].
    const mockRowGeometry = () => {
        rowTabs().forEach((el, i) => {
            (el as HTMLElement).getBoundingClientRect = () =>
                ({
                    left: i * 20,
                    right: i * 20 + 20,
                    width: 20,
                    top: 0,
                    bottom: 16,
                    height: 16,
                    x: i * 20,
                    y: 0,
                    toJSON: () => ({}),
                }) as DOMRect;
        });
    };

    const drag = (fromId: string, clientX: number) => {
        const from = rowTabs().find(
            (el) => (el as HTMLElement).dataset.panelId === fromId
        )!;
        mockRowGeometry();
        from.dispatchEvent(new MouseEvent('dragstart', { bubbles: true }));
        from.dispatchEvent(
            new MouseEvent('dragover', { bubbles: true, clientX })
        );
        from.dispatchEvent(new MouseEvent('drop', { bubbles: true, clientX }));
    };

    const setupThreePinned = (dockview: DockviewComponent) => {
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        a.api.setPinned(true);
        b.api.setPinned(true);
        c.api.setPinned(true);
        const order = () => a.api.group.model.panels.map((p) => p.id);
        return { a, b, c, order };
    };

    test('dragging a row tab to the right reorders the pinned block', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a, order } = setupThreePinned(dockview);
        expect(order()).toEqual(['a', 'b', 'c']);
        expect(rowTabs().map((el) => el.textContent)).toEqual(['a', 'b', 'c']);

        const moveTo = jest.spyOn(a.api, 'moveTo');
        // Drop 'a' past every midpoint → it should land at index 2.
        drag('a', 55);

        expect(moveTo).toHaveBeenCalledWith({ index: 2, skipSetActive: true });
        expect(order()).toEqual(['b', 'c', 'a']);
        // The row DOM reconciles to the new order after the drop.
        expect(rowTabs().map((el) => el.textContent)).toEqual(['b', 'c', 'a']);
    });

    test('the row follows a reorder made through the API', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a } = setupThreePinned(dockview);

        a.api.moveTo({ index: 2 });

        expect(rowTabs().map((el) => el.textContent)).toEqual(['b', 'c', 'a']);
    });

    test('dragging a row tab to the front reorders the pinned block', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { c, order } = setupThreePinned(dockview);

        const moveTo = jest.spyOn(c.api, 'moveTo');
        // Drop 'c' before every midpoint → index 0.
        drag('c', 5);

        expect(moveTo).toHaveBeenCalledWith({ index: 0, skipSetActive: true });
        expect(order()).toEqual(['c', 'a', 'b']);
    });

    test('a no-op drop (same slot) issues no move', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { b } = setupThreePinned(dockview);

        const moveTo = jest.spyOn(b.api, 'moveTo');
        // Drop 'b' between tabs 0 and 1 → target index 1 === its current index.
        drag('b', 15);

        expect(moveTo).not.toHaveBeenCalled();
    });

    test('a reorder keeps the active panel active (skipSetActive)', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a, b } = setupThreePinned(dockview);
        b.api.setActive();
        expect(b.api.isActive).toBe(true);

        drag('a', 55); // reorder unrelated tab

        expect(b.api.isActive).toBe(true);
    });

    // The hidden main-strip tab element for a panel (still present under the
    // row in separate-row mode).
    const mainTabEl = (panel: { api: any }): HTMLElement => {
        const id = panel.api.group.model.header.getTabId(panel.id)!;
        return document.getElementById(id)!;
    };

    // Drive the main strip's HTML5 drag source: a native dragstart on a tab
    // populates the shared PanelTransfer that `getPanelData()` reads.
    const dragMainTabIntoRow = (panel: { api: any }, clientX: number) => {
        mockRowGeometry();
        mainTabEl(panel).dispatchEvent(
            new MouseEvent('dragstart', { bubbles: true })
        );
        const row = container.querySelector('.dv-pinned-row')!;
        row.dispatchEvent(
            new MouseEvent('dragover', { bubbles: true, clientX })
        );
        row.dispatchEvent(new MouseEvent('drop', { bubbles: true, clientX }));
        // Release the transfer (mirrors dragend) so it can't leak across tests.
        mainTabEl(panel).dispatchEvent(
            new MouseEvent('dragend', { bubbles: true })
        );
    };

    test('dragging an unpinned main-strip tab into the row pins it', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        dockview.addPanel({ id: 'b', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        a.api.setPinned(true); // row [a]; b, c unpinned
        const order = () => a.api.group.model.panels.map((p) => p.id);

        // Drop 'c' at the far right of the row → after the pinned block.
        dragMainTabIntoRow(c, 999);

        expect(c.api.isPinned).toBe(true);
        // Pinned block is now [a, c]; the unpinned 'b' stays behind it.
        expect(order()).toEqual(['a', 'c', 'b']);
        expect(rowTabs().map((el) => el.textContent)).toEqual(['a', 'c']);
    });

    test('a tab from another dockview dropped into the row pins nothing here', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        a.api.setPinned(true);
        mockRowGeometry();

        // another dockview's tab whose group and panel ids match local `c`
        const transfer = LocalSelectionTransfer.getInstance<PanelTransfer>();
        transfer.setData(
            [new PanelTransfer('another-dockview', c.api.group.id, 'c')],
            PanelTransfer.prototype
        );
        const row = container.querySelector('.dv-pinned-row')!;
        row.dispatchEvent(
            new MouseEvent('dragover', { bubbles: true, clientX: 999 })
        );
        row.dispatchEvent(
            new MouseEvent('drop', { bubbles: true, clientX: 999 })
        );
        transfer.clearData(PanelTransfer.prototype);

        expect(c.api.isPinned).toBe(false);
    });

    test('pin-by-drag-in honours the drop slot within the pinned block', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        const c = dockview.addPanel({ id: 'c', component: 'default' });
        a.api.setPinned(true);
        b.api.setPinned(true); // row [a, b]; c unpinned
        const order = () => a.api.group.model.panels.map((p) => p.id);

        // Drop 'c' at the far left → slot 0, ahead of the pinned block.
        dragMainTabIntoRow(c, -5);

        expect(c.api.isPinned).toBe(true);
        expect(order()).toEqual(['c', 'a', 'b']);
    });

    test('a pinned main-strip tab dragged into the row is not re-pinned/moved', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        const b = dockview.addPanel({ id: 'b', component: 'default' });
        a.api.setPinned(true);
        b.api.setPinned(true); // both pinned
        const order = () => a.api.group.model.panels.map((p) => p.id);

        // 'b' is already pinned, so dropping its (hidden) main tab is a no-op.
        const moveTo = jest.spyOn(b.api, 'moveTo');
        dragMainTabIntoRow(b, 999);

        expect(moveTo).not.toHaveBeenCalled();
        expect(order()).toEqual(['a', 'b']);
    });

    test('a row tab drag exposes the panel payload for the main strip, then clears it', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const { a } = setupThreePinned(dockview);
        mockRowGeometry();
        const rowTab = rowTabs().find(
            (el) => (el as HTMLElement).dataset.panelId === 'a'
        )!;

        // dragstart mirrors the main tab's payload so the main strip's drop
        // targets accept the drag (viewId/groupId/panelId all match).
        rowTab.dispatchEvent(new MouseEvent('dragstart', { bubbles: true }));
        const data = getPanelData();
        expect(data?.panelId).toBe('a');
        expect(data?.groupId).toBe(a.api.group.id);
        expect(data?.viewId).toBe(dockview.id);

        // dragend releases the shared payload so it can't leak past the drag.
        rowTab.dispatchEvent(new MouseEvent('dragend', { bubbles: true }));
        expect(getPanelData()).toBeUndefined();
    });

    test('a pinned panel moved into a group renders in that group row', () => {
        const dockview = make({ enabled: true, mode: 'separate-row' });
        const a = dockview.addPanel({ id: 'a', component: 'default' });
        a.api.setPinned(true);
        expect(rowTabs().map((el) => el.textContent)).toEqual(['a']);

        // A second group, then move the pinned panel into it. No pin-change
        // event fires, only onDidAddPanel on the destination group.
        const z = dockview.addPanel({
            id: 'z',
            component: 'default',
            position: { direction: 'right' },
        });
        a.api.moveTo({ group: z.api.group });

        // Exactly one pinned row tab ('a'), now living in the destination group.
        expect(rowTabs().map((el) => el.textContent)).toEqual(['a']);
        expect(a.api.group).toBe(z.api.group);
        // The arrival is placed ahead of the destination's unpinned tab.
        expect(z.api.group.model.panels.map((p) => p.id)).toEqual(['a', 'z']);
    });
});

describe('pinned tabs: the separate row is part of the tab strip', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
    });
    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    /** `a` and `b` pinned, then `c` and `d`. */
    const make = (
        active: string,
        options: Partial<DockviewComponent['options']> = {}
    ) => {
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            pinnedTabs: { enabled: true, mode: 'separate-row' },
            ...options,
        });
        dockview.layout(1000, 1000);
        const ids = ['a', 'b', 'c', 'd'];
        ids.forEach((id) =>
            dockview.addPanel({ id, title: `T-${id}`, component: 'default' })
        );
        ['a', 'b'].forEach((id) => panel(id).api.setPinned(true));
        panel(active).api.setActive();
    };
    const panel = (id: string) => dockview.getGroupPanel(id)!;
    const rowTab = (id: string) =>
        container.querySelector<HTMLElement>(
            `.dv-pinned-tab[data-panel-id="${id}"]`
        );
    const stripTab = (id: string) =>
        container.querySelector<HTMLElement>(
            `.dv-tab[data-tab-panel-id="${id}"]`
        );
    const shown = (id: string) => (rowTab(id) ?? stripTab(id))!;
    const order = () => dockview.panels.map(({ id }) => id);
    /** The panel whose tab, as shown on screen, has focus. */
    const focused = () =>
        order().find((id) => shown(id) === document.activeElement);
    const press = (key: string, init: object = {}) =>
        fireEvent.keyDown(document.activeElement!, { key, ...init });

    test('one tablist holds both rows', () => {
        make('a');
        const lists = container.querySelectorAll('[role="tablist"]');
        expect(lists).toHaveLength(1);
        expect(lists[0].getAttribute('aria-owns')).toBe(
            ['a', 'b', 'c', 'd'].map((id) => shown(id).id).join(' ')
        );

        ['a', 'b'].forEach((id) => panel(id).api.setPinned(false));
        const list = container.querySelector('[role="tablist"]')!;
        expect(list.contains(shown('a'))).toBe(true);
        expect(list.hasAttribute('aria-owns')).toBe(false);
    });

    test('a row tab has the semantics of the tab it stands in for', () => {
        make('b');
        const read = (id: string) =>
            [
                'role',
                'aria-label',
                'aria-selected',
                'aria-description',
                'aria-controls',
                'tabindex',
            ].map((name) => rowTab(id)!.getAttribute(name));
        const content = container.querySelector('.dv-content-container')!.id;
        expect(read('a')).toEqual([
            'tab',
            'T-a',
            'false',
            'Pinned',
            content,
            '-1',
        ]);
        expect(read('b')).toEqual([
            'tab',
            'T-b',
            'true',
            'Pinned',
            content,
            '0',
        ]);
        panel('a').api.setActive();
        panel('a').api.setTitle('new');
        expect(read('a').slice(1, 3)).toEqual(['new', 'true']);
    });

    test('arrow keys go through both rows, with one tab stop', () => {
        make('a');
        panel('a').group.model.focusActiveTab();
        const visited = ['ArrowRight', 'ArrowRight', 'End', 'Home'].map(
            (key) => {
                press(key);
                expect(
                    order().filter((id) => shown(id).tabIndex === 0)
                ).toEqual([focused()]);
                return focused();
            }
        );
        expect(visited).toEqual(['b', 'c', 'd', 'a']);

        press('ArrowRight');
        press('Enter');
        expect(panel('b').api.isActive).toBe(true);
    });

    test('Delete closes, and focus goes to the next tab', () => {
        make('b');
        rowTab('b')!.focus();
        press('Delete');
        expect(order()).toEqual(['a', 'c', 'd']);
        expect(focused()).toBe('c');
    });

    test('Alt+Shift and an arrow reorder within the row', () => {
        make('c');
        rowTab('a')!.focus();
        press('ArrowRight', { altKey: true, shiftKey: true });
        expect(order()).toEqual(['b', 'a', 'c', 'd']);
        expect(focused()).toBe('a');
        press('ArrowRight', { altKey: true, shiftKey: true });
        expect(order()).toEqual(['b', 'a', 'c', 'd']);
    });

    test.each([
        ['inline', { enabled: true, mode: 'inline' }],
        ['off', { enabled: false }],
    ] as const)('focus stays on the tab when the mode becomes %s', (_, to) => {
        make('a');
        rowTab('a')!.focus();
        dockview.updateOptions({ pinnedTabs: to });
        expect(rowTab('a')).toBeNull();
        expect(document.activeElement).toBe(stripTab('a'));
    });

    test('focus stays on a row tab that is dragged', () => {
        make('a');
        rowTab('a')!.focus();
        fireEvent.dragStart(rowTab('a')!);
        dockview.moveGroupOrPanel({
            from: { groupId: panel('a').group.id, panelId: 'a' },
            to: { group: panel('a').group, position: 'center', index: 1 },
        });
        fireEvent.dragEnd(rowTab('a')!);
        expect(focused()).toBe('a');
    });

    test('pinning leaves focus elsewhere alone', () => {
        make('a');
        panel('d').group.model.focusContent();
        const before = document.activeElement;
        panel('d').api.setPinned(true);
        expect(document.activeElement).toBe(before);
    });

    test('Shift+F10 opens the menu of the tab, and can unpin it', async () => {
        make('c', { getTabContextMenuItems: () => ['pin'] });
        rowTab('a')!.focus();
        press('F10', { shiftKey: true });
        const items = () =>
            Array.from(
                container.querySelectorAll('[role="menuitem"]'),
                (item) => item.textContent
            );
        // once, though the app lists it as well
        expect(items()).toEqual(['Unpin tab']);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        expect(document.activeElement!.textContent).toBe('Unpin tab');
        press('Enter');
        expect(panel('a').api.isPinned).toBe(false);
        expect(focused()).toBe('a');
    });

    test('what the user does in the row is done as the user', () => {
        make('c');
        const origins: string[] = [];
        dockview.onDidActivePanelChange((e) => origins.push(e.origin));
        fireEvent.click(rowTab('a')!);
        expect(origins.slice(-1)).toEqual(['user']);
    });
});
