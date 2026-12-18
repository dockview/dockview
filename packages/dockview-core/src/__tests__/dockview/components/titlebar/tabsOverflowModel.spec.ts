/**
 * DV-118 validation: how the default (free) overflow path behaves today.
 *
 * jsdom has no layout, so geometry is faked the same way the existing overflow
 * specs do (`tabsPinnedOverflow.spec.ts`, `dom.spec.ts`): stub
 * `getBoundingClientRect` on the strip and on each tab, and run the real
 * `isChildEntirelyVisibleWithinParent` (no `jest.mock` of `dom`).
 */
import { Tabs } from '../../../../dockview/components/titlebar/tabs';
import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewGroupPanel } from '../../../../dockview/dockviewGroupPanel';
import { DockviewComponent } from '../../../../dockview/dockviewComponent';
import { IDockviewPanel } from '../../../../dockview/dockviewPanel';
import { ITabRenderer } from '../../../../dockview/types';
import { IDockviewPanelModel } from '../../../../dockview/dockviewPanelModel';

type Rect = { left: number; top: number; width: number; height: number };

function stubRect(el: HTMLElement, r: Rect): void {
    el.getBoundingClientRect = () =>
        ({
            ...r,
            right: r.left + r.width,
            bottom: r.top + r.height,
            x: r.left,
            y: r.top,
            toJSON: () => ({}),
        }) as DOMRect;
}

function createMockPanel(id: string): IDockviewPanel {
    const tabRenderer: ITabRenderer = {
        element: document.createElement('div'),
        init: jest.fn(),
        update: jest.fn(),
        dispose: jest.fn(),
    };
    return fromPartial<IDockviewPanel>({
        id,
        view: fromPartial<IDockviewPanelModel>({ tab: tabRenderer }),
    });
}

function createTabs(
    opts: { scrollbars?: 'native' | 'custom'; overflowList?: boolean } = {}
): Tabs {
    const accessor = fromPartial<DockviewComponent>({
        id: 'test-accessor-id',
        options: { scrollbars: opts.scrollbars },
        onDidOptionsChange: jest.fn().mockReturnValue({ dispose: jest.fn() }),
        doSetGroupActive: jest.fn(),
    });
    const group = fromPartial<DockviewGroupPanel>({
        id: 'test-group-id',
        locked: false,
        model: fromPartial({
            canDisplayOverlay: jest.fn().mockReturnValue(true),
            getTabGroupForPanel: jest.fn().mockReturnValue(null),
            getTabGroups: jest.fn().mockReturnValue([]),
        }),
    });
    return new Tabs(group, accessor, {
        showTabsOverflowControl: opts.overflowList ?? true,
    });
}

/**
 * Lay out `ids` as 100px tabs along one axis in a strip `stripSize` long,
 * scrolled by `scroll` px (tab rects move by -scroll, as the browser reports).
 */
function layout(
    tabs: Tabs,
    stripSize: number,
    scroll: number,
    axis: 'x' | 'y' = 'x'
): void {
    const list = tabs.tabsListElement;
    stubRect(
        list,
        axis === 'x'
            ? { left: 0, top: 0, width: stripSize, height: 30 }
            : { left: 0, top: 0, width: 30, height: stripSize }
    );
    tabs.tabs.forEach((tab, i) => {
        const start = i * 100 - scroll;
        stubRect(
            tab.element,
            axis === 'x'
                ? { left: start, top: 0, width: 100, height: 30 }
                : { left: 0, top: start, width: 30, height: 100 }
        );
    });
}

function overflowSet(tabs: Tabs): string[] {
    let last: string[] = [];
    const sub = tabs.onOverflowTabsChange((e) => {
        last = e.tabs;
    });
    (tabs as any).toggleDropdown({ reset: false });
    sub.dispose();
    return last;
}

function open(tabs: Tabs, ids: string[]): IDockviewPanel[] {
    return ids.map((id) => {
        const p = createMockPanel(id);
        tabs.openPanel(p);
        return p;
    });
}

describe('DV-118: default overflow model (current behaviour)', () => {
    test('default options wrap the strip in the custom Scrollbar (scrollbars: custom)', () => {
        const tabs = createTabs();
        expect(tabs.element.classList.contains('dv-scrollable')).toBe(true);
        expect(tabs.element.contains(tabs.tabsListElement)).toBe(true);
        expect(tabs.element).not.toBe(tabs.tabsListElement);
    });

    test('scrollbars: native uses the tab list itself as the element', () => {
        const tabs = createTabs({ scrollbars: 'native' });
        expect(tabs.element).toBe(tabs.tabsListElement);
    });

    test('a tab cut off at the trailing edge is listed in the dropdown', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c']);
        // strip 250px: a [0,100] b [100,200] c [200,300] -> c is half drawn
        layout(tabs, 250, 0);
        expect(overflowSet(tabs)).toEqual(['c']);
    });

    test('once scrolled, a tab cut off at the leading edge is listed too', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c', 'd']);
        // scrolled 30px: a [-30,70] partial (leading), b whole,
        // c [170,270] partial (trailing), d [270,370] hidden
        layout(tabs, 250, 30);
        expect(overflowSet(tabs)).toEqual(['a', 'c', 'd']);
    });

    test('tabs fully scrolled out at both ends are listed alongside partial ones', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c', 'd', 'e']);
        // scrolled 150: a [-150,-50] hidden, b [-50,50] partial, c, d whole,
        // e [250,350] hidden
        layout(tabs, 250, 150);
        expect(overflowSet(tabs)).toEqual(['a', 'b', 'e']);
    });

    test('the membership (and so the badge count) changes as the strip scrolls', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c', 'd']);
        layout(tabs, 250, 0);
        const atStart = overflowSet(tabs);
        layout(tabs, 250, 50);
        const midway = overflowSet(tabs);
        layout(tabs, 250, 150);
        const atEnd = overflowSet(tabs);
        expect(atStart).toEqual(['c', 'd']);
        expect(midway).toEqual(['a', 'd']);
        expect(atEnd).toEqual(['a', 'b']);
    });

    test('a scroll event on the strip re-evaluates the dropdown', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c']);
        layout(tabs, 250, 0);
        const events: string[][] = [];
        tabs.onOverflowTabsChange((e) => events.push(e.tabs));
        tabs.tabsListElement.dispatchEvent(new Event('scroll'));
        expect(events).toEqual([['c']]);
    });

    test('with disableTabsOverflowList the scroll listener is not installed', () => {
        const tabs = createTabs({ overflowList: false });
        open(tabs, ['a', 'b', 'c']);
        layout(tabs, 250, 0);
        const events: string[][] = [];
        tabs.onOverflowTabsChange((e) => events.push(e.tabs));
        tabs.tabsListElement.dispatchEvent(new Event('scroll'));
        expect(events).toEqual([]);
    });

    test('the mouse wheel scrolls an overflowing strip even with the dropdown on', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c']);
        const list = tabs.tabsListElement;
        jest.spyOn(list, 'scrollWidth', 'get').mockReturnValue(300);
        jest.spyOn(list, 'clientWidth', 'get').mockReturnValue(250);
        list.scrollLeft = 0;
        const wheel = new WheelEvent('wheel', {
            deltaY: 40,
            bubbles: true,
            cancelable: true,
        });
        list.dispatchEvent(wheel);
        expect(list.scrollLeft).toBe(40);
        expect(wheel.defaultPrevented).toBe(true);
    });

    test('the active tab is listed in the dropdown while it is cut off', () => {
        const tabs = createTabs();
        const [, , c] = open(tabs, ['a', 'b', 'c']);
        tabs.setActivePanel(c);
        layout(tabs, 250, 0);
        // nothing excludes the active tab from the filter
        expect(overflowSet(tabs)).toEqual(['c']);
    });

    test('activating an off-screen tab scrolls it to the leading edge (not minimally)', () => {
        const tabs = createTabs();
        const panels = open(tabs, ['a', 'b', 'c', 'd']);
        tabs.tabs.forEach((tab, i) => {
            jest.spyOn(tab.element, 'offsetLeft', 'get').mockReturnValue(
                i * 100
            );
            jest.spyOn(tab.element, 'offsetWidth', 'get').mockReturnValue(100);
        });
        const list = tabs.tabsListElement;
        jest.spyOn(list, 'clientWidth', 'get').mockReturnValue(250);
        list.scrollLeft = 0;
        tabs.setActivePanel(panels[2]); // c [200,300], partly visible
        // minimal reveal would be 50; the code aligns c's start to the edge
        expect(list.scrollLeft).toBe(200);
    });

    test('vertical strip: a tab cut off at the bottom is listed', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c']);
        tabs.direction = 'vertical';
        layout(tabs, 250, 0, 'y');
        expect(overflowSet(tabs)).toEqual(['c']);
    });

    test('a sub-pixel overhang is enough to list a tab (no tolerance)', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b']);
        stubRect(tabs.tabsListElement, {
            left: 0,
            top: 0,
            width: 200,
            height: 30,
        });
        stubRect(tabs.tabs[0].element, {
            left: 0,
            top: 0,
            width: 100,
            height: 30,
        });
        stubRect(tabs.tabs[1].element, {
            left: 100,
            top: 0,
            width: 100.4,
            height: 30,
        });
        expect(overflowSet(tabs)).toEqual(['b']);
    });
});

describe('DV-118: option interplay', () => {
    test('disableTabsOverflowList + forced overflow (wrap maxRows) never reaches the dropdown', () => {
        const tabs = createTabs({ overflowList: false });
        open(tabs, ['a', 'b', 'c']);
        const events: string[][] = [];
        tabs.onOverflowTabsChange((e) => events.push(e.tabs));
        // what MultiRowTabsModule does for rows beyond maxRows
        tabs.setForcedOverflow((id) => id === 'c');
        tabs.refreshOverflow();
        expect(events).toEqual([]);
    });

    test('with the dropdown on, the same forced tab is listed', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c']);
        const events: string[][] = [];
        tabs.onOverflowTabsChange((e) => events.push(e.tabs));
        tabs.setForcedOverflow((id) => id === 'c');
        expect(events[events.length - 1]).toContain('c');
    });
});

describe('DV-118: drag-to-reorder in a scrolled strip', () => {
    test('the insertion slot ignores scrollLeft (slot computed in unscrolled space)', () => {
        const tabs = createTabs();
        open(tabs, ['a', 'b', 'c', 'd', 'e']);
        const list = tabs.tabsListElement;
        // Strip scrolled by 200: what the user sees at x=0..100 is tab 'c'.
        layout(tabs, 250, 200);
        list.scrollLeft = 200;
        const reorder = (tabs as any)._reorder;
        reorder._animState = {
            sourceTabId: 'external',
            sourceIndex: -1,
            tabPositions: new Map(),
            chipSizes: new Map(),
            currentInsertionIndex: null,
            targetTabGroupId: null,
            sourceTabGroupId: null,
            sourceGroupPanelIds: null,
            sourceChipSize: 0,
            cursorOffsetFromDragStart: 0,
            sourceGapSize: 100,
            containerStart: 0,
        };
        const stripLayout = reorder._walkStrip();
        // Drag image leading edge at x=60: past the middle of visible 'c'
        // (screen 0..100), so the user expects slot 3 (after 'c').
        const slot = reorder._insertionIndex(60, stripLayout);
        // Actual: slot 1 (after 'a'), i.e. off by the two scrolled-out tabs.
        expect(slot).toBe(1);
        reorder._animState = null;
    });
});
