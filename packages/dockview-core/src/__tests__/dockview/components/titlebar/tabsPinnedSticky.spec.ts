import { fireEvent } from '@testing-library/dom';
import { Tabs } from '../../../../dockview/components/titlebar/tabs';
import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewGroupPanel } from '../../../../dockview/dockviewGroupPanel';
import { DockviewComponent } from '../../../../dockview/dockviewComponent';
import { IDockviewPanel } from '../../../../dockview/dockviewPanel';
import { ITabRenderer } from '../../../../dockview/types';
import { IDockviewPanelModel } from '../../../../dockview/dockviewPanelModel';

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

function createTabs(): Tabs {
    const accessor = fromPartial<DockviewComponent>({
        id: 'test-accessor-id',
        options: {},
        onDidOptionsChange: jest.fn().mockReturnValue({ dispose: jest.fn() }),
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
    return new Tabs(group, accessor, { showTabsOverflowControl: true });
}

/** jsdom has no layout, so stub a tab's `offsetLeft` (its natural in-flow x, the
 *  value the sticky offset is derived from). */
function giveOffset(tabs: Tabs, id: string, offsetLeft: number): void {
    const el = tabs.tabs.find((t) => t.panel.id === id)!.element;
    Object.defineProperty(el, 'offsetLeft', {
        configurable: true,
        get: () => offsetLeft,
    });
}

function stickyOffset(tabs: Tabs, id: string): string | undefined {
    const el = tabs.tabs.find((t) => t.panel.id === id)!.element;
    if (!el.classList.contains('dv-tab--pinned-sticky')) {
        return undefined;
    }
    return el.style.getPropertyValue('--dv-pinned-sticky-left');
}

/** Pin the tabs `pinned` picks, as `panel.api.isPinned` reports them. */
function pinTabs(tabs: Tabs, pinned: (id: string) => boolean): void {
    for (const tab of tabs.tabs) {
        (tab.panel as any).api = {
            ...tab.panel.api,
            isPinned: pinned(tab.panel.id),
        };
    }
    tabs.refreshOverflow();
}

describe('tabs: sticky pinned tabs', () => {
    test('setPinnedSticky freezes pinned tabs at their natural offsets', () => {
        const tabs = createTabs();
        tabs.openPanel(createMockPanel('a'));
        tabs.openPanel(createMockPanel('b'));
        tabs.openPanel(createMockPanel('c'));

        // a + b are pinned; give them natural positions (b sits after a, so its
        // offset carries a's width + any theme margins for free).
        pinTabs(tabs, (id) => id === 'a' || id === 'b');
        giveOffset(tabs, 'a', 0);
        giveOffset(tabs, 'b', 108);

        tabs.setPinnedSticky(true);

        expect(stickyOffset(tabs, 'a')).toBe('0px');
        expect(stickyOffset(tabs, 'b')).toBe('108px');
        // The unpinned tab is never sticky.
        expect(stickyOffset(tabs, 'c')).toBeUndefined();
        tabs.element.remove();
    });

    test('disabling clears the sticky styling', () => {
        const tabs = createTabs();
        tabs.openPanel(createMockPanel('a'));
        pinTabs(tabs, (id) => id === 'a');
        giveOffset(tabs, 'a', 0);
        tabs.setPinnedSticky(true);
        expect(stickyOffset(tabs, 'a')).toBe('0px');

        tabs.setPinnedSticky(false);
        expect(stickyOffset(tabs, 'a')).toBeUndefined();
        const el = tabs.tabs.find((t) => t.panel.id === 'a')!.element;
        expect(el.style.getPropertyValue('--dv-pinned-sticky-left')).toBe('');
        tabs.element.remove();
    });

    test('unpinning a tab clears its sticky styling and re-packs the rest', () => {
        const tabs = createTabs();
        tabs.openPanel(createMockPanel('a'));
        tabs.openPanel(createMockPanel('b'));
        pinTabs(tabs, (id) => id === 'a' || id === 'b');
        giveOffset(tabs, 'a', 0);
        giveOffset(tabs, 'b', 108);
        tabs.setPinnedSticky(true);
        expect(stickyOffset(tabs, 'b')).toBe('108px');

        // 'a' is unpinned and (in the real strip) 'b' shifts left to the front;
        // the predicate change fires a recompute that reads b's new offset.
        giveOffset(tabs, 'b', 0);
        pinTabs(tabs, (id) => id === 'b');
        expect(stickyOffset(tabs, 'a')).toBeUndefined();
        expect(stickyOffset(tabs, 'b')).toBe('0px');
        tabs.element.remove();
    });

    test('re-applying reads the natural offset, not the stuck one (no right-edge drift)', () => {
        const tabs = createTabs();
        tabs.openPanel(createMockPanel('a'));
        tabs.openPanel(createMockPanel('b'));
        pinTabs(tabs, (id) => id === 'a');

        // Model the browser: while the tab carries `position: sticky` with a
        // non-zero left it is frozen away from the edge, so `offsetLeft` reports
        // that stuck x (here 324, the right edge); with the sticky class removed
        // it reports the natural in-flow x (0, since 'a' is the first tab).
        const el = tabs.tabs.find((t) => t.panel.id === 'a')!.element;
        Object.defineProperty(el, 'offsetLeft', {
            configurable: true,
            get: () =>
                el.classList.contains('dv-tab--pinned-sticky') ? 324 : 0,
        });

        tabs.setPinnedSticky(true);
        expect(stickyOffset(tabs, 'a')).toBe('0px');

        // A second recompute (resize / scroll self-heal / pinned-set refresh)
        // must still resolve to the natural 0; reading the stuck 324 would
        // compound the offset and push the pinned tab off to the right edge.
        pinTabs(tabs, (id) => id === 'a');
        expect(stickyOffset(tabs, 'a')).toBe('0px');

        tabs.element.remove();
    });

    test('a tab added without the overflow list is laid out too', async () => {
        const tabs = createTabs();
        tabs.showTabsOverflowControl = false;
        tabs.openPanel(createMockPanel('a'));
        pinTabs(tabs, (id) => id === 'a');
        giveOffset(tabs, 'a', 0);
        tabs.setPinnedSticky(true);
        jest.spyOn(tabs.tabs[0].element, 'offsetWidth', 'get').mockReturnValue(
            100
        );
        const strip = tabs.tabs[0].element.parentElement!;
        strip.scrollLeft = 50;

        tabs.openPanel(createMockPanel('b'));
        giveOffset(tabs, 'b', 100);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(
            tabs.tabs[1].element.style.getPropertyValue(
                '--dv-pinned-sticky-clip'
            )
        ).toBe('51px');
        tabs.element.remove();
    });

    test('the offset leaves out the padding of the strip', () => {
        const tabs = createTabs();
        tabs.openPanel(createMockPanel('a'));
        tabs.openPanel(createMockPanel('b'));
        pinTabs(tabs, () => true);
        giveOffset(tabs, 'a', 16);
        giveOffset(tabs, 'b', 116);
        tabs.tabs[0].element.parentElement!.style.paddingLeft = '16px';

        tabs.setPinnedSticky(true);
        expect(stickyOffset(tabs, 'a')).toBe('0px');
        expect(stickyOffset(tabs, 'b')).toBe('100px');
        tabs.element.remove();
    });

    test('what is scrolled under the pinned block is cut off at its edge', () => {
        const tabs = createTabs();
        for (const id of ['a', 'b', 'c', 'd']) {
            tabs.openPanel(createMockPanel(id));
        }
        pinTabs(tabs, (id) => id === 'a');
        giveOffset(tabs, 'a', 6);
        giveOffset(tabs, 'b', 108);
        giveOffset(tabs, 'c', 200);
        giveOffset(tabs, 'd', 300);
        const [a, b, c, d] = tabs.tabs.map((tab) => tab.element);
        jest.spyOn(a, 'offsetWidth', 'get').mockReturnValue(94);
        tabs.setPinnedSticky(true);
        const clips = () =>
            [a, b, c, d].map((element) =>
                element.classList.contains('dv-pinned-sticky-clipped')
                    ? element.style.getPropertyValue('--dv-pinned-sticky-clip')
                    : ''
            );
        expect(clips()).toEqual(['', '', '', '']);

        // the block reaches 100px in, so to 250 with the strip scrolled by 150
        const strip = a.parentElement!;
        strip.scrollLeft = 150;
        fireEvent.scroll(strip);
        expect(clips()).toEqual(['', '143px', '51px', '']);

        tabs.setPinnedSticky(false);
        expect(clips()).toEqual(['', '', '', '']);

        // it follows the scrolling again once turned back on
        tabs.setPinnedSticky(true);
        strip.scrollLeft = 0;
        fireEvent.scroll(strip);
        expect(clips()).toEqual(['', '', '', '']);
        strip.scrollLeft = 150;
        fireEvent.scroll(strip);
        expect(clips()).toEqual(['', '143px', '51px', '']);
        tabs.element.remove();
    });

    test('a tab that changes size has the strip measured again', async () => {
        const resized = new Map<Element, () => void>();
        jest.spyOn(window, 'ResizeObserver').mockImplementation((callback) =>
            fromPartial<ResizeObserver>({
                observe: (element) =>
                    resized.set(element, () =>
                        callback([], fromPartial<ResizeObserver>({}))
                    ),
                disconnect: () => {},
            })
        );
        jest.spyOn(window, 'requestAnimationFrame').mockImplementation(
            (callback) => {
                callback(0);
                return 0;
            }
        );
        const tabs = createTabs();
        for (const id of ['a', 'b', 'c']) {
            tabs.openPanel(createMockPanel(id));
        }
        // the sizes are watched once the tabs are all added
        await Promise.resolve();
        pinTabs(tabs, (id) => id !== 'c');
        giveOffset(tabs, 'a', 0);
        giveOffset(tabs, 'b', 108);
        tabs.setPinnedSticky(true);
        expect(stickyOffset(tabs, 'b')).toBe('108px');

        // shortening the title of a moves b
        giveOffset(tabs, 'b', 40);
        resized.get(tabs.tabs[0].element)!();
        expect(stickyOffset(tabs, 'b')).toBe('40px');
        jest.restoreAllMocks();
        tabs.element.remove();
    });

    test('stays inert while disabled even with excluded tabs', () => {
        const tabs = createTabs();
        tabs.openPanel(createMockPanel('a'));
        pinTabs(tabs, (id) => id === 'a');
        giveOffset(tabs, 'a', 0);

        // Never enabled, so no sticky styling appears.
        expect(stickyOffset(tabs, 'a')).toBeUndefined();
        tabs.element.remove();
    });
});
