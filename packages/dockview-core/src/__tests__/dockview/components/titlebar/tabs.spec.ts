import { Tabs } from '../../../../dockview/components/titlebar/tabs';
import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewGroupPanel } from '../../../../dockview/dockviewGroupPanel';
import { DockviewComponent } from '../../../../dockview/dockviewComponent';
import {
    LocalSelectionTransfer,
    PanelTransfer,
} from '../../../../dnd/dataTransfer';
import { IDockviewPanel } from '../../../../dockview/dockviewPanel';
import { ITabRenderer } from '../../../../dockview/types';
import { IDockviewPanelModel } from '../../../../dockview/dockviewPanelModel';
import { fireEvent } from '@testing-library/dom';
import { Tab } from '../../../../dockview/components/tab/tab';
import { PointerDragController } from '../../../../dnd/pointer/pointerDragController';
import { Droptarget } from '../../../../dnd/droptarget';
import { createOffsetDragOverEvent } from '../../../__test_utils__/utils';
import { TabDropIndexEvent } from '../../../../dockview/components/titlebar/tabsContainer';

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

function createTabsForDropTest() {
    const accessor = fromPartial<DockviewComponent>({
        id: 'test-accessor-id',
        options: {}, // theme?.tabAnimation: undefined = default (no smooth animation)
        onDidOptionsChange: jest.fn().mockReturnValue({ dispose: jest.fn() }),
    });
    const group = fromPartial<DockviewGroupPanel>({
        id: 'test-group-id',
        locked: false,
        model: fromPartial({
            canDisplayOverlay: jest.fn().mockReturnValue(true),
            confirmTabGroupDrop: jest.fn().mockReturnValue(true),
            dropTargetContainer: undefined,
            getTabGroupForPanel: jest.fn().mockReturnValue(null),
        }),
    });
    const tabs = new Tabs(group, accessor, { showTabsOverflowControl: false });
    return { tabs, accessor, group };
}

function getTabElements(tabs: Tabs): HTMLElement[] {
    return (tabs as any)._tabs.map((t: any) => t.value.element);
}

/**
 * Simulates dragging over one half of a tab, then dropping.
 * Returns the index fired on tabs.onDrop, or undefined if no overlay was shown.
 *
 * The tab elements are mocked to 80×30px. With activationSize=50%, the
 * midpoint is at x=40, so clientX=20 → 'left', clientX=60 → 'right'.
 */
function simulateDropOnTab(
    tabs: Tabs,
    targetTabIndex: number,
    side: 'left' | 'right'
): number | undefined {
    const elements = getTabElements(tabs);
    const targetEl = elements[targetTabIndex];

    jest.spyOn(targetEl, 'offsetWidth', 'get').mockReturnValue(80);
    jest.spyOn(targetEl, 'offsetHeight', 'get').mockReturnValue(30);

    const drops: TabDropIndexEvent[] = [];
    tabs.onDrop((e) => drops.push(e));

    fireEvent.dragEnter(targetEl);
    fireEvent(
        targetEl,
        createOffsetDragOverEvent({
            clientX: side === 'left' ? 20 : 60,
            clientY: 0,
        })
    );

    const dropzone = targetEl.querySelector('.dv-drop-target-dropzone');
    if (!dropzone) {
        return undefined;
    }

    fireEvent.drop(dropzone);
    return drops.length > 0 ? drops[0].index : undefined;
}

describe('tabs', () => {
    describe('disableCustomScrollbars', () => {
        test('enabled by default', () => {
            const cut = new Tabs(
                fromPartial<DockviewGroupPanel>({}),
                fromPartial<DockviewComponent>({
                    options: {},
                }),
                {
                    showTabsOverflowControl: true,
                }
            );

            expect(
                cut.element.querySelectorAll(
                    '.dv-scrollable > .dv-tabs-container'
                )
            ).toHaveLength(1);
        });

        test('enabled when disabled flag is false', () => {
            const cut = new Tabs(
                fromPartial<DockviewGroupPanel>({}),
                fromPartial<DockviewComponent>({
                    options: {
                        scrollbars: 'custom',
                    },
                }),
                {
                    showTabsOverflowControl: true,
                }
            );

            expect(
                cut.element.querySelectorAll(
                    '.dv-scrollable > .dv-tabs-container'
                )
            ).toHaveLength(1);
        });

        test('disabled when disabled flag is true', () => {
            const cut = new Tabs(
                fromPartial<DockviewGroupPanel>({}),
                fromPartial<DockviewComponent>({
                    options: {
                        scrollbars: 'native',
                    },
                }),
                {
                    showTabsOverflowControl: true,
                }
            );

            expect(
                cut.element.querySelectorAll(
                    '.dv-scrollable > .dv-tabs-container'
                )
            ).toHaveLength(0);
        });
    });

    describe('updateDragAndDropState', () => {
        test('that updateDragAndDropState calls updateDragAndDropState on all tabs', () => {
            const cut = new Tabs(
                fromPartial<DockviewGroupPanel>({}),
                fromPartial<DockviewComponent>({
                    options: {},
                }),
                {
                    showTabsOverflowControl: true,
                }
            );

            // Mock tab to verify the method is called
            const mockTab1 = { updateDragAndDropState: jest.fn() };
            const mockTab2 = { updateDragAndDropState: jest.fn() };

            // Add mock tabs to the internal tabs array
            (cut as any)._tabs = [{ value: mockTab1 }, { value: mockTab2 }];

            cut.updateDragAndDropState();

            expect(mockTab1.updateDragAndDropState).toHaveBeenCalledTimes(1);
            expect(mockTab2.updateDragAndDropState).toHaveBeenCalledTimes(1);

            (cut as any)._tabs = [];
            cut.dispose();
        });
    });

    describe('edge panel tab click behaviour', () => {
        function makePanel(id: string): IDockviewPanel {
            return fromPartial<IDockviewPanel>({
                id,
                view: {
                    tab: { element: document.createElement('div') },
                },
            });
        }

        function makeGroup(
            activePanel: IDockviewPanel,
            isCollapsedFn: () => boolean,
            expandMock: jest.Mock,
            collapseMock: jest.Mock,
            openPanelMock: jest.Mock
        ): DockviewGroupPanel {
            return fromPartial<DockviewGroupPanel>({
                activePanel,
                api: {
                    location: { type: 'edge' },
                    isCollapsed: isCollapsedFn,
                    expand: expandMock,
                    collapse: collapseMock,
                },
                model: {
                    openPanel: openPanelMock,
                    canDisplayOverlay: jest.fn(),
                    dropTargetContainer: undefined,
                },
                locked: false,
            });
        }

        function makeAccessor(): DockviewComponent {
            return fromPartial<DockviewComponent>({
                options: {},
                doSetGroupActive: jest.fn(),
                onDidOptionsChange: jest
                    .fn()
                    .mockReturnValue({ dispose: jest.fn() }),
            });
        }

        test('clicking active tab in collapsed fixed group expands it', () => {
            const panel1 = makePanel('panel1');
            const panel2 = makePanel('panel2');
            const expandMock = jest.fn();
            const collapseMock = jest.fn();
            const openPanelMock = jest.fn();

            const group = makeGroup(
                panel1,
                () => true,
                expandMock,
                collapseMock,
                openPanelMock
            );
            const cut = new Tabs(group, makeAccessor(), {
                showTabsOverflowControl: false,
            });
            cut.openPanel(panel1);
            cut.openPanel(panel2);

            fireEvent.click(cut.tabs[0].element);

            expect(expandMock).toHaveBeenCalledTimes(1);
            expect(collapseMock).not.toHaveBeenCalled();
            expect(openPanelMock).not.toHaveBeenCalled();
        });

        test('a click on a control inside a tab leaves the group as it is', () => {
            const panel1 = makePanel('panel1');
            const expandMock = jest.fn();
            const openPanelMock = jest.fn();
            const group = makeGroup(
                panel1,
                () => true,
                expandMock,
                jest.fn(),
                openPanelMock
            );
            const cut = new Tabs(group, makeAccessor(), {
                showTabsOverflowControl: false,
            });
            cut.openPanel(panel1);
            const content = document.createElement('div');
            content.append(document.createElement('span'));
            const button = document.createElement('button');
            content.append(button);
            cut.tabs[0].element.append(content);

            fireEvent.click(button);

            expect(expandMock).not.toHaveBeenCalled();
            expect(openPanelMock).not.toHaveBeenCalled();
        });

        test('clicking active tab in expanded fixed group collapses it', () => {
            const panel1 = makePanel('panel1');
            const panel2 = makePanel('panel2');
            const expandMock = jest.fn();
            const collapseMock = jest.fn();
            const openPanelMock = jest.fn();

            const group = makeGroup(
                panel1,
                () => false,
                expandMock,
                collapseMock,
                openPanelMock
            );
            const cut = new Tabs(group, makeAccessor(), {
                showTabsOverflowControl: false,
            });
            cut.openPanel(panel1);
            cut.openPanel(panel2);

            fireEvent.click(cut.tabs[0].element);

            expect(collapseMock).toHaveBeenCalledTimes(1);
            expect(expandMock).not.toHaveBeenCalled();
            expect(openPanelMock).not.toHaveBeenCalled();
        });

        test('clicking non-active tab in collapsed fixed group activates panel and expands group', () => {
            const panel1 = makePanel('panel1');
            const panel2 = makePanel('panel2');
            const expandMock = jest.fn();
            const collapseMock = jest.fn();
            const openPanelMock = jest.fn();

            const group = makeGroup(
                panel1,
                () => true,
                expandMock,
                collapseMock,
                openPanelMock
            );
            const cut = new Tabs(group, makeAccessor(), {
                showTabsOverflowControl: false,
            });
            cut.openPanel(panel1);
            cut.openPanel(panel2);

            fireEvent.click(cut.tabs[1].element);

            expect(openPanelMock).toHaveBeenCalledWith(panel2);
            expect(expandMock).toHaveBeenCalledTimes(1);
            expect(collapseMock).not.toHaveBeenCalled();
        });

        test('clicking non-active tab in expanded fixed group only activates panel', () => {
            const panel1 = makePanel('panel1');
            const panel2 = makePanel('panel2');
            const expandMock = jest.fn();
            const collapseMock = jest.fn();
            const openPanelMock = jest.fn();

            const group = makeGroup(
                panel1,
                () => false,
                expandMock,
                collapseMock,
                openPanelMock
            );
            const cut = new Tabs(group, makeAccessor(), {
                showTabsOverflowControl: false,
            });
            cut.openPanel(panel1);
            cut.openPanel(panel2);

            fireEvent.click(cut.tabs[1].element);

            expect(openPanelMock).toHaveBeenCalledWith(panel2);
            expect(expandMock).not.toHaveBeenCalled();
            expect(collapseMock).not.toHaveBeenCalled();
        });
    });

    describe('vertical smooth animation drop', () => {
        afterEach(() => {
            LocalSelectionTransfer.getInstance<PanelTransfer>().clearData(
                PanelTransfer.prototype
            );
            jest.restoreAllMocks();
        });

        /**
         * Regression: after the source tab collapses to height:0 in vertical
         * smooth mode, the cursor may be over the empty space in _tabsList rather
         * than over a child tab element. The _tabsList dragover listener must call
         * event.preventDefault() so the browser treats _tabsList as a valid drop
         * target; without it the drop event never fires.
         */
        test('dragover on tab strip calls preventDefault, enabling drop on empty space', () => {
            const accessor = fromPartial<DockviewComponent>({
                id: 'test-accessor-id',
                options: {
                    theme: {
                        name: 'test',
                        className: 'test',
                        tabAnimation: 'smooth',
                    },
                },
                onDidOptionsChange: jest
                    .fn()
                    .mockReturnValue({ dispose: jest.fn() }),
            });
            const group = fromPartial<DockviewGroupPanel>({
                id: 'test-group-id',
                locked: false,
                model: fromPartial({
                    canDisplayOverlay: jest.fn().mockReturnValue(true),
                    confirmTabGroupDrop: jest.fn().mockReturnValue(true),
                    dropTargetContainer: undefined,
                    getTabGroupForPanel: jest.fn().mockReturnValue(null),
                }),
            });
            const tabs = new Tabs(group, accessor, {
                showTabsOverflowControl: false,
            });
            tabs.direction = 'vertical';

            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);
            tabs.openPanel(createMockPanel('panel-c'), 2);

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'test-group-id',
                        'panel-a'
                    ),
                ],
                PanelTransfer.prototype
            );

            // Simulate what dragstart sets up
            (tabs as any)._reorder.beginDrag({
                sourceTabId: 'panel-a',
                sourceIndex: 0,
                tabPositions: (tabs as any).snapshotTabPositions(),
                chipSizes: new Map(),
                currentInsertionIndex: null,
                targetTabGroupId: null,
                sourceTabGroupId: null,
                sourceGroupPanelIds: null,
                sourceChipSize: 0,
                cursorOffsetFromDragStart: 0,
                sourceGapSize: 0,
                containerStart: 0,
            });

            const tabsList = (tabs as any)._tabsList as HTMLElement;
            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));

            // Fire dragover on _tabsList (empty space where source tab collapsed)
            const dragOverEvent = createOffsetDragOverEvent({
                clientX: 0,
                clientY: 5,
            });
            tabsList.dispatchEvent(dragOverEvent);

            // The fix: preventDefault must have been called so _tabsList is a
            // valid drop target even when the cursor is not over a child tab.
            expect(dragOverEvent.defaultPrevented).toBe(true);

            // drop should now fire and emit the correct index
            fireEvent.drop(tabsList);
            expect(drops).toHaveLength(1);
        });
        test('dropping the source tab back at its own slot fires no drop', () => {
            const accessor = fromPartial<DockviewComponent>({
                id: 'test-accessor-id',
                options: {
                    theme: {
                        name: 'test',
                        className: 'test',
                        tabAnimation: 'smooth',
                    },
                },
                onDidOptionsChange: jest
                    .fn()
                    .mockReturnValue({ dispose: jest.fn() }),
            });
            const group = fromPartial<DockviewGroupPanel>({
                id: 'test-group-id',
                locked: false,
                model: fromPartial({
                    canDisplayOverlay: jest.fn().mockReturnValue(true),
                    confirmTabGroupDrop: jest.fn().mockReturnValue(true),
                    dropTargetContainer: undefined,
                    getTabGroupForPanel: jest.fn().mockReturnValue(null),
                }),
            });
            const tabs = new Tabs(group, accessor, {
                showTabsOverflowControl: false,
            });

            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'test-group-id',
                        'panel-a'
                    ),
                ],
                PanelTransfer.prototype
            );

            // Insertion slot 0 is panel-a's own slot and it is ungrouped.
            (tabs as any)._reorder.beginDrag({
                sourceTabId: 'panel-a',
                sourceIndex: 0,
                tabPositions: (tabs as any).snapshotTabPositions(),
                chipSizes: new Map(),
                currentInsertionIndex: 0,
                targetTabGroupId: null,
                sourceTabGroupId: null,
                sourceGroupPanelIds: null,
                sourceChipSize: 0,
                cursorOffsetFromDragStart: 0,
                sourceGapSize: 0,
                containerStart: 0,
            });

            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));

            fireEvent.drop((tabs as any)._tabsList as HTMLElement);

            expect(drops).toHaveLength(0);
            expect((tabs as any)._animState).toBeNull();
        });
    });

    describe('tab drop index', () => {
        afterEach(() => {
            LocalSelectionTransfer.getInstance<PanelTransfer>().clearData(
                PanelTransfer.prototype
            );
            jest.restoreAllMocks();
        });

        test('same-group: dropping on left half of a tab inserts before it (no source-removal adjustment needed)', () => {
            // [A(0), B(1), C(2)], drag C over left of A → insertionIndex=0, sourceIndex=2
            // 2 < 0 is false → adjustedIndex=0 → openPanel at 0 → [C, A, B]
            const { tabs } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);
            tabs.openPanel(createMockPanel('panel-c'), 2);

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'test-group-id',
                        'panel-c'
                    ),
                ],
                PanelTransfer.prototype
            );

            const index = simulateDropOnTab(tabs, 0, 'left');
            expect(index).toBe(0);
        });

        test('same-group: dropping on right half adjusts index for source removal', () => {
            // [A(0), B(1), C(2)], drag A over right of C → insertionIndex=3, sourceIndex=0
            // 0 < 3 → adjustedIndex=2 → remove A then openPanel at 2 → [B, C, A]
            const { tabs } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);
            tabs.openPanel(createMockPanel('panel-c'), 2);

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'test-group-id',
                        'panel-a'
                    ),
                ],
                PanelTransfer.prototype
            );

            const index = simulateDropOnTab(tabs, 2, 'right');
            expect(index).toBe(2);
        });

        test('same-group: dropping on left half also adjusts when source is before target', () => {
            // [A(0), B(1), C(2)], drag A over left of C → insertionIndex=2, sourceIndex=0
            // 0 < 2 → adjustedIndex=1 → remove A then openPanel at 1 → [B, A, C]
            const { tabs } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);
            tabs.openPanel(createMockPanel('panel-c'), 2);

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'test-group-id',
                        'panel-a'
                    ),
                ],
                PanelTransfer.prototype
            );

            const index = simulateDropOnTab(tabs, 2, 'left');
            expect(index).toBe(1);
        });

        test('cross-group: dropping on left half inserts before target tab', () => {
            // [A(0), B(1), C(2)], external panel over left of B → insertionIndex=1
            // sourceIndex=-1 (not in group) → adjustedIndex=1 → openPanel at 1
            const { tabs } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);
            tabs.openPanel(createMockPanel('panel-c'), 2);

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'other-group-id',
                        'panel-x'
                    ),
                ],
                PanelTransfer.prototype
            );

            const index = simulateDropOnTab(tabs, 1, 'left');
            expect(index).toBe(1);
        });

        test('cross-group: dropping on right half inserts after target tab', () => {
            // [A(0), B(1), C(2)], external panel over right of B → insertionIndex=2
            // sourceIndex=-1 → adjustedIndex=2 → openPanel at 2
            const { tabs } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);
            tabs.openPanel(createMockPanel('panel-c'), 2);

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'other-group-id',
                        'panel-x'
                    ),
                ],
                PanelTransfer.prototype
            );

            const index = simulateDropOnTab(tabs, 1, 'right');
            expect(index).toBe(2);
        });

        test('dropping on a group chip inserts before the group (group is first in tabs)', () => {
            // [chip, A(0,in groupX), B(1,in groupX), C(2)]
            // Drag C over the chip → insert before groupX at index 0.
            // sourceIndex=2, insertionIndex=0, 2 < 0 is false → adjustedIndex=0.
            const { tabs, group } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('panel-a'), 0);
            tabs.openPanel(createMockPanel('panel-b'), 1);
            tabs.openPanel(createMockPanel('panel-c'), 2);

            const noopEvent = () => ({ dispose: jest.fn() });
            const groupX = {
                id: 'group-x',
                panelIds: ['panel-a', 'panel-b'],
                collapsed: false,
                label: '',
                color: undefined,
                onDidChange: noopEvent,
                onDidPanelChange: noopEvent,
                onDidCollapseChange: noopEvent,
            };
            (group.model as any).getTabGroups = () => [groupX];
            tabs.updateTabGroups();

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'test-group-id',
                        'panel-c'
                    ),
                ],
                PanelTransfer.prototype
            );

            const chipEl = (tabs as any)._tabGroupManager._chipRenderers.get(
                'group-x'
            ).chip.element as HTMLElement;
            jest.spyOn(chipEl, 'offsetWidth', 'get').mockReturnValue(40);
            jest.spyOn(chipEl, 'offsetHeight', 'get').mockReturnValue(30);

            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));

            fireEvent.dragEnter(chipEl);
            fireEvent(
                chipEl,
                createOffsetDragOverEvent({ clientX: 10, clientY: 0 })
            );

            const dropzone = chipEl.querySelector('.dv-drop-target-dropzone');
            expect(dropzone).not.toBeNull();

            fireEvent.drop(dropzone!);

            expect(drops).toHaveLength(1);
            expect(drops[0].index).toBe(0);
            expect(drops[0].targetTabGroupId).toBeNull();
        });

        test('dropping a cross-group panel on a chip inserts before the group at firstTabIdx', () => {
            // [X(0), chip, A(1,in groupY), B(2,in groupY)]
            // External drag (different group) onto chip → insert at index 1
            // (firstTabIdx of groupY). sourceIndex=-1 → no adjustment.
            const { tabs, group } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('panel-x'), 0);
            tabs.openPanel(createMockPanel('panel-a'), 1);
            tabs.openPanel(createMockPanel('panel-b'), 2);

            const noopEvent = () => ({ dispose: jest.fn() });
            const groupY = {
                id: 'group-y',
                panelIds: ['panel-a', 'panel-b'],
                collapsed: false,
                label: '',
                color: undefined,
                onDidChange: noopEvent,
                onDidPanelChange: noopEvent,
                onDidCollapseChange: noopEvent,
            };
            (group.model as any).getTabGroups = () => [groupY];
            tabs.updateTabGroups();

            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        'other-group-id',
                        'panel-z'
                    ),
                ],
                PanelTransfer.prototype
            );

            const chipEl = (tabs as any)._tabGroupManager._chipRenderers.get(
                'group-y'
            ).chip.element as HTMLElement;
            jest.spyOn(chipEl, 'offsetWidth', 'get').mockReturnValue(40);
            jest.spyOn(chipEl, 'offsetHeight', 'get').mockReturnValue(30);

            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));

            fireEvent.dragEnter(chipEl);
            fireEvent(
                chipEl,
                createOffsetDragOverEvent({ clientX: 10, clientY: 0 })
            );

            const dropzone = chipEl.querySelector('.dv-drop-target-dropzone');
            expect(dropzone).not.toBeNull();

            fireEvent.drop(dropzone!);

            expect(drops).toHaveLength(1);
            expect(drops[0].index).toBe(1);
            expect(drops[0].targetTabGroupId).toBeNull();
        });
    });

    describe('default-mode drop tab group target', () => {
        // [chip X] a b c d, with a b c in tab group X
        function setup(
            sourceGroupId: string,
            sourceId: string,
            theme: object | undefined = { tabAnimation: 'default' }
        ) {
            const { tabs, group, accessor } = createTabsForDropTest();
            (accessor.options as any).theme = theme;
            ['a', 'b', 'c', 'd'].forEach((id, i) =>
                tabs.openPanel(createMockPanel(id), i)
            );
            const noopEvent = () => ({ dispose: jest.fn() });
            const x = {
                id: 'x',
                panelIds: ['a', 'b', 'c'],
                collapsed: false,
                label: '',
                color: undefined,
                onDidChange: noopEvent,
                onDidPanelChange: noopEvent,
                onDidCollapseChange: noopEvent,
            };
            (group.model as any).getTabGroups = () => [x];
            (group.model as any).getTabGroupForPanel = (id: string) =>
                x.panelIds.includes(id) ? x : undefined;
            tabs.updateTabGroups();
            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [
                    new PanelTransfer(
                        'test-accessor-id',
                        sourceGroupId,
                        sourceId
                    ),
                ],
                PanelTransfer.prototype
            );
            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));
            return { tabs, drops };
        }

        const target = (
            sourceGroupId: string,
            sourceId: string,
            tabIndex: number,
            side: 'left' | 'right'
        ): string | null | undefined => {
            const { tabs, drops } = setup(sourceGroupId, sourceId);
            simulateDropOnTab(tabs, tabIndex, side);
            return drops[0]?.targetTabGroupId;
        };

        test('a drop between two members joins their tab group', () => {
            expect(target('other-group-id', 'z', 1, 'left')).toBe('x');
            expect(target('other-group-id', 'z', 1, 'right')).toBe('x');
        });

        test('a drop into a tab group reports its position among the other members', () => {
            const position = (
                sourceGroupId: string,
                sourceId: string,
                tabIndex: number,
                side: 'left' | 'right'
            ) => {
                const { tabs, drops } = setup(sourceGroupId, sourceId);
                simulateDropOnTab(tabs, tabIndex, side);
                return drops[0]?.indexInTabGroup;
            };
            expect(position('other-group-id', 'z', 0, 'left')).toBe(0);
            expect(position('other-group-id', 'z', 1, 'left')).toBe(1);
            expect(position('other-group-id', 'z', 1, 'right')).toBe(2);
            // c is one of the members: it does not count itself
            expect(position('test-group-id', 'c', 1, 'left')).toBe(1);
        });

        test('a drop on the first member joins at the front', () => {
            expect(target('other-group-id', 'z', 0, 'left')).toBe('x');
        });

        test('a drop after the last member lands outside the tab group', () => {
            expect(target('other-group-id', 'z', 2, 'right')).toBeNull();
            expect(target('other-group-id', 'z', 3, 'left')).toBeNull();
        });

        test('the last member released next to its own slot stays', () => {
            expect(target('test-group-id', 'c', 3, 'left')).toBe('x');
        });

        test('with no theme, a tab from another group follows the same rule', () => {
            for (const [tabIndex, side, expected] of [
                [1, 'left', 'x'],
                [2, 'right', null],
            ] as const) {
                const { tabs, drops } = setup('other-group-id', 'z', undefined);
                simulateDropOnTab(tabs, tabIndex, side);
                expect(drops[0]?.targetTabGroupId).toBe(expected);
            }
        });

        test('with no theme, a drop on the bottom half of a vertical tab lands after it', () => {
            const { tabs, drops } = setup('other-group-id', 'z', undefined);
            tabs.direction = 'vertical';
            const targetEl = getTabElements(tabs)[3];
            jest.spyOn(targetEl, 'offsetWidth', 'get').mockReturnValue(80);
            jest.spyOn(targetEl, 'offsetHeight', 'get').mockReturnValue(30);
            fireEvent.dragEnter(targetEl);
            fireEvent(
                targetEl,
                createOffsetDragOverEvent({ clientX: 40, clientY: 25 })
            );
            fireEvent.drop(targetEl.querySelector('.dv-drop-target-dropzone')!);
            expect(drops[0]?.index).toBe(4);
        });

        test('a drop on a chip keeps a tab released at its own slot in its tab group', () => {
            // [chip Y] a b [chip X] c d: b, the last of Y, dropped on X's
            // chip is back at its own slot, so nothing happens
            const { tabs, group, accessor } = createTabsForDropTest();
            (accessor.options as any).theme = { tabAnimation: 'default' };
            ['a', 'b', 'c', 'd'].forEach((id, i) =>
                tabs.openPanel(createMockPanel(id), i)
            );
            const noopEvent = () => ({ dispose: jest.fn() });
            const tabGroup = (id: string, panelIds: string[]) => ({
                id,
                panelIds,
                collapsed: false,
                label: '',
                color: undefined,
                onDidChange: noopEvent,
                onDidPanelChange: noopEvent,
                onDidCollapseChange: noopEvent,
            });
            const y = tabGroup('y', ['a', 'b']);
            const x = tabGroup('x', ['c', 'd']);
            (group.model as any).getTabGroups = () => [y, x];
            (group.model as any).getTabGroupForPanel = (id: string) =>
                [y, x].find((tg) => tg.panelIds.includes(id));
            tabs.updateTabGroups();

            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));
            const dropOnChip = (sourceId: string) => {
                LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                    [
                        new PanelTransfer(
                            'test-accessor-id',
                            'test-group-id',
                            sourceId
                        ),
                    ],
                    PanelTransfer.prototype
                );
                const chipEl = (
                    tabs as any
                )._tabGroupManager._chipRenderers.get('x').chip
                    .element as HTMLElement;
                jest.spyOn(chipEl, 'offsetWidth', 'get').mockReturnValue(40);
                jest.spyOn(chipEl, 'offsetHeight', 'get').mockReturnValue(30);
                fireEvent.dragEnter(chipEl);
                fireEvent(
                    chipEl,
                    createOffsetDragOverEvent({ clientX: 10, clientY: 0 })
                );
                fireEvent.drop(
                    chipEl.querySelector('.dv-drop-target-dropzone')!
                );
            };

            dropOnChip('b');
            expect(drops).toHaveLength(0);

            // a, the first of Y, lands before X and leaves Y
            dropOnChip('a');
            expect(drops).toEqual([
                expect.objectContaining({ index: 1, targetTabGroupId: null }),
            ]);
        });

        test('a lone member dropped on the next chip stays in its tab group', () => {
            // [chip Y] b [chip X] c d: b is back at its own slot, past its
            // own chip, so nothing happens
            const { tabs, group, accessor } = createTabsForDropTest();
            (accessor.options as any).theme = { tabAnimation: 'default' };
            ['b', 'c', 'd'].forEach((id, i) =>
                tabs.openPanel(createMockPanel(id), i)
            );
            const noopEvent = () => ({ dispose: jest.fn() });
            const tabGroup = (id: string, panelIds: string[]) => ({
                id,
                panelIds,
                collapsed: false,
                label: '',
                color: undefined,
                onDidChange: noopEvent,
                onDidPanelChange: noopEvent,
                onDidCollapseChange: noopEvent,
            });
            const y = tabGroup('y', ['b']);
            const x = tabGroup('x', ['c', 'd']);
            (group.model as any).getTabGroups = () => [y, x];
            (group.model as any).getTabGroupForPanel = (id: string) =>
                [y, x].find((tg) => tg.panelIds.includes(id));
            tabs.updateTabGroups();

            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));
            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [new PanelTransfer('test-accessor-id', 'test-group-id', 'b')],
                PanelTransfer.prototype
            );
            const chipEl = (tabs as any)._tabGroupManager._chipRenderers.get(
                'x'
            ).chip.element as HTMLElement;
            jest.spyOn(chipEl, 'offsetWidth', 'get').mockReturnValue(40);
            jest.spyOn(chipEl, 'offsetHeight', 'get').mockReturnValue(30);
            fireEvent.dragEnter(chipEl);
            fireEvent(
                chipEl,
                createOffsetDragOverEvent({ clientX: 10, clientY: 0 })
            );
            fireEvent.drop(chipEl.querySelector('.dv-drop-target-dropzone')!);

            expect(drops).toHaveLength(0);
        });

        test('an anim-state drop takes its slot and tab group from the hit-test', () => {
            // the hit-test put the drop between a and b; the pointer is
            // released over d
            const { tabs, drops } = setup('other-group-id', 'z');
            (tabs as any)._reorder.beginDrag({
                sourceTabId: 'z',
                sourceIndex: -1,
                currentInsertionIndex: 1,
                targetTabGroupId: 'x',
                sourceTabGroupId: null,
                sourceGroupPanelIds: null,
                tabPositions: new Map(),
                chipSizes: new Map(),
                sourceChipSize: 0,
                cursorOffsetFromDragStart: 0,
                sourceGapSize: 0,
                containerStart: 0,
            });
            // keep the seeded hit-test result through the dragover
            jest.spyOn(
                (tabs as any)._reorder,
                'handleDragOver'
            ).mockImplementation(() => undefined);
            simulateDropOnTab(tabs, 3, 'right');
            expect(
                drops.map(({ index, targetTabGroupId }) => ({
                    index,
                    targetTabGroupId,
                }))
            ).toEqual([{ index: 1, targetTabGroupId: 'x' }]);
        });

        test('an anim-state drop on the bottom half of a vertical tab lands after it', () => {
            // a tab drop that still holds anim state, as one from another
            // dockview instance does with the pointer backend
            const { tabs, drops } = setup('other-group-id', 'z');
            tabs.direction = 'vertical';
            (tabs as any)._reorder.beginDrag({
                sourceTabId: 'z',
                sourceIndex: -1,
                currentInsertionIndex: null,
                targetTabGroupId: null,
                sourceTabGroupId: null,
                sourceGroupPanelIds: null,
                tabPositions: new Map(),
                chipSizes: new Map(),
                sourceChipSize: 0,
                cursorOffsetFromDragStart: 0,
                sourceGapSize: 0,
                containerStart: 0,
            });
            const targetEl = getTabElements(tabs)[3];
            jest.spyOn(targetEl, 'offsetWidth', 'get').mockReturnValue(80);
            jest.spyOn(targetEl, 'offsetHeight', 'get').mockReturnValue(30);
            fireEvent.dragEnter(targetEl);
            fireEvent(
                targetEl,
                createOffsetDragOverEvent({ clientX: 40, clientY: 25 })
            );
            fireEvent.drop(targetEl.querySelector('.dv-drop-target-dropzone')!);
            expect(drops[0]?.index).toBe(4);
        });
    });

    describe('a drag from another dockview instance', () => {
        function setup(data: PanelTransfer) {
            const { tabs, accessor } = createTabsForDropTest();
            (accessor.options as any).theme = { tabAnimation: 'smooth' };
            ['a', 'b', 'c'].forEach((id, i) =>
                tabs.openPanel(createMockPanel(id), i)
            );
            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [data],
                PanelTransfer.prototype
            );
            const reorder = (tabs as any)._reorder;
            const taken = reorder.processDragOver(0, 0);
            return { reorder, taken };
        }

        test('is not taken for this strip when its group id matches', () => {
            const { reorder, taken } = setup(
                new PanelTransfer('other-view', 'test-group-id', 'z')
            );
            expect(taken).toBe(true);
            expect(reorder.animState.sourceIndex).toBe(-1);
        });

        test('does not hide a local tab that shares its id', () => {
            const { reorder } = setup(
                new PanelTransfer('other-view', 'other-group-id', 'b')
            );
            expect(
                reorder
                    ._walkStrip()
                    .stops.map((s: { index: number }) => s.index)
            ).toEqual([0, 1, 2]);
        });

        test('a tab group chip never reads a local group with its id', () => {
            const { reorder, taken } = setup(
                new PanelTransfer('other-view', 'test-group-id', null, 'tg')
            );
            expect(taken).toBe(true);
            expect([...reorder.animState.sourceGroupPanelIds]).toEqual([]);
        });
    });

    describe('drag state paths', () => {
        const dragState = (overrides: object) => ({
            sourceTabId: '',
            sourceIndex: -1,
            currentInsertionIndex: null,
            targetTabGroupId: null,
            sourceTabGroupId: null,
            sourceGroupPanelIds: null,
            tabPositions: new Map(),
            chipSizes: new Map(),
            sourceChipSize: 0,
            cursorOffsetFromDragStart: 0,
            sourceGapSize: 0,
            containerStart: 0,
            ...overrides,
        });

        function setup() {
            const { tabs, accessor } = createTabsForDropTest();
            (accessor.options as any).theme = { tabAnimation: 'default' };
            ['a', 'b', 'c'].forEach((id, i) =>
                tabs.openPanel(createMockPanel(id), i)
            );
            const commitGroupMove = jest
                .spyOn(tabs as any, '_commitGroupMove')
                .mockImplementation(() => undefined);
            return { tabs, accessor, commitGroupMove };
        }

        test('a tab group dropped on the empty strip space moves to its slot', () => {
            const { tabs, commitGroupMove } = setup();
            (tabs as any)._reorder.beginDrag(
                dragState({ sourceTabGroupId: 'g', currentInsertionIndex: 2 })
            );

            const event = new Event('drop') as DragEvent;
            expect(tabs.handleVoidDrop(event)).toBe(true);
            expect(commitGroupMove).toHaveBeenCalledWith('g', 2, event);
            expect((tabs as any)._animState).toBeNull();
        });

        test('the empty strip space ignores a drop that is not a tab group drag', () => {
            const { tabs } = setup();
            expect(tabs.handleVoidDrop(new Event('drop') as DragEvent)).toBe(
                false
            );
        });

        test('a tab group dropped on a tab moves to the tab’s slot', () => {
            const { tabs, commitGroupMove } = setup();
            (tabs as any)._reorder.beginDrag(
                dragState({ sourceTabGroupId: 'g' })
            );

            // the drop the pointer backend delivers to the tab under it,
            // before any drag-over placed the tab group
            const nativeEvent = new Event('drop');
            (tabs as any)._tabs[1].value._onDropped.fire({
                position: 'right',
                nativeEvent,
            });

            expect(commitGroupMove).toHaveBeenCalledWith('g', 2, nativeEvent);
        });

        test('a smooth drop that still holds drag state animates the move', () => {
            const { tabs, accessor } = setup();
            (accessor.options as any).theme = { tabAnimation: 'smooth' };
            const flip = jest
                .spyOn(tabs, 'runFlipAnimation')
                .mockImplementation(() => undefined);
            // a tab from another view, still holding the strip's drag state
            LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                [new PanelTransfer('other-view', 'other-group-id', 'z')],
                PanelTransfer.prototype
            );
            (tabs as any)._reorder.beginDrag(
                dragState({ sourceTabId: 'z', currentInsertionIndex: 1 })
            );
            const drops: TabDropIndexEvent[] = [];
            tabs.onDrop((e) => drops.push(e));

            // the drop the pointer backend delivers to the tab under it
            (tabs as any)._tabs[2].value._onDropped.fire({
                position: 'right',
                nativeEvent: new Event('drop'),
            });

            expect(drops.map((d) => d.index)).toEqual([1]);
            expect(flip).toHaveBeenCalledWith(
                expect.any(Map),
                'z',
                true,
                undefined
            );
        });
    });

    describe('reorder', () => {
        function setup() {
            const { tabs } = createTabsForDropTest();
            ['a', 'b', 'c'].forEach((id, i) =>
                tabs.openPanel(createMockPanel(id), i)
            );
            const list = (tabs as any)._tabsList as HTMLElement;
            const ids = () => [...tabs.panels];
            return { tabs, list, ids };
        }

        test('ignores an order that does not list every tab', () => {
            const { tabs, ids } = setup();
            tabs.reorder(['c', 'a']);
            tabs.reorder(['c', 'a', 'zz']);
            expect(ids()).toEqual(['a', 'b', 'c']);
        });

        test('moves no element when the order is unchanged', () => {
            const { tabs, list } = setup();
            const insert = jest.spyOn(list, 'insertBefore');
            tabs.reorder(['a', 'b', 'c']);
            expect(insert).not.toHaveBeenCalled();
        });

        test('during a drag, re-measures the tabs it moved', () => {
            const { tabs, ids } = setup();
            const reorder = (tabs as any)._reorder;
            const stale = new Map();
            reorder.beginDrag({
                sourceTabId: 'a',
                sourceIndex: 0,
                currentInsertionIndex: null,
                targetTabGroupId: null,
                sourceTabGroupId: null,
                sourceGroupPanelIds: null,
                tabPositions: stale,
                chipSizes: new Map(),
                sourceChipSize: 0,
                cursorOffsetFromDragStart: 0,
                sourceGapSize: 0,
                containerStart: 0,
            });

            tabs.reorder(['c', 'a', 'b']);

            expect(ids()).toEqual(['c', 'a', 'b']);
            expect(reorder.animState.tabPositions).not.toBe(stale);
            expect([...reorder.animState.tabPositions.keys()]).toEqual([
                'c',
                'a',
                'b',
            ]);
        });

        test('outside a drag, measures nothing', () => {
            const { tabs } = setup();
            const reorder = (tabs as any)._reorder;
            const measure = jest.spyOn(reorder, 'snapshotTabPositions');

            tabs.reorder(['c', 'a', 'b']);

            expect(measure).not.toHaveBeenCalled();
            expect(reorder.animState).toBeNull();
        });
    });

    describe('delete', () => {
        test('does not throw when id is not present on an empty tabs list', () => {
            const cut = new Tabs(
                fromPartial<DockviewGroupPanel>({}),
                fromPartial<DockviewComponent>({
                    options: {},
                }),
                {
                    showTabsOverflowControl: false,
                }
            );

            expect(() => cut.delete('does-not-exist')).not.toThrow();
        });

        test('does not throw when deleting an id after the tabs list has been emptied', () => {
            const panel1 = createMockPanel('panel1');

            const cut = new Tabs(
                fromPartial<DockviewGroupPanel>({}),
                fromPartial<DockviewComponent>({
                    options: {},
                    onDidOptionsChange: jest
                        .fn()
                        .mockReturnValue({ dispose: jest.fn() }),
                }),
                {
                    showTabsOverflowControl: false,
                }
            );

            cut.openPanel(panel1);
            cut.delete('panel1');
            expect(cut.tabs).toHaveLength(0);

            expect(() => cut.delete('panel1')).not.toThrow();
        });

        test('an unknown id is a no-op and does not remove the last tab', () => {
            const { tabs } = createTabsForDropTest();
            tabs.openPanel(createMockPanel('p1'));
            tabs.openPanel(createMockPanel('p2'));

            tabs.delete('does-not-exist');

            expect(tabs.panels).toEqual(['p1', 'p2']);
            expect(tabs.indexOf('p2')).toBe(1);
        });
    });

    describe('overflow re-evaluation on tab list changes', () => {
        function createOverflowTabs() {
            const accessor = fromPartial<DockviewComponent>({
                id: 'test-accessor-id',
                options: {},
                onDidOptionsChange: jest
                    .fn()
                    .mockReturnValue({ dispose: jest.fn() }),
            });
            const group = fromPartial<DockviewGroupPanel>({
                id: 'test-group-id',
                locked: false,
                model: fromPartial({
                    getTabGroups: jest.fn().mockReturnValue([]),
                    getTabGroupForPanel: jest.fn().mockReturnValue(null),
                }),
            });
            const tabs = new Tabs(group, accessor, {
                showTabsOverflowControl: true,
            });
            // A 100px wide strip; each tab is 50px, laid out in order, so
            // the strip overflows from the third tab on.
            const tabsList = (tabs as any)._tabsList as HTMLElement;
            jest.spyOn(tabsList, 'getBoundingClientRect').mockReturnValue(
                fromPartial<DOMRect>({
                    left: 0,
                    top: 0,
                    width: 100,
                    height: 30,
                })
            );
            jest.spyOn(tabsList, 'clientWidth', 'get').mockReturnValue(100);
            jest.spyOn(tabsList, 'scrollWidth', 'get').mockImplementation(
                () => tabs.size * 50
            );
            const layout = () => {
                getTabElements(tabs).forEach((el, i) => {
                    jest.spyOn(el, 'getBoundingClientRect').mockReturnValue(
                        fromPartial<DOMRect>({
                            left: i * 50,
                            top: 0,
                            width: 50,
                            height: 30,
                        })
                    );
                });
            };
            const events: { tabs: string[]; reset: boolean }[] = [];
            tabs.onOverflowTabsChange((e) => events.push(e));
            return { tabs, layout, events };
        }

        test('adding a tab that no longer fits surfaces it in the dropdown', async () => {
            const { tabs, layout, events } = createOverflowTabs();
            tabs.openPanel(createMockPanel('p1'));
            tabs.openPanel(createMockPanel('p2'));
            tabs.openPanel(createMockPanel('p3'));
            layout();

            await Promise.resolve();

            expect(events.length).toBeGreaterThan(0);
            expect(events[events.length - 1]).toEqual(
                expect.objectContaining({ tabs: ['p3'], reset: false })
            );
        });

        test('removing the clipped tab clears the dropdown', async () => {
            const { tabs, layout, events } = createOverflowTabs();
            tabs.openPanel(createMockPanel('p1'));
            tabs.openPanel(createMockPanel('p2'));
            tabs.openPanel(createMockPanel('p3'));
            layout();
            await Promise.resolve();
            events.length = 0;

            tabs.delete('p3');
            await Promise.resolve();

            expect(events.length).toBeGreaterThan(0);
            expect(events[events.length - 1]).toEqual(
                expect.objectContaining({ tabs: [], reset: true })
            );
        });

        test('a burst of changes is coalesced into one re-evaluation', async () => {
            const { tabs, layout, events } = createOverflowTabs();
            tabs.openPanel(createMockPanel('p1'));
            tabs.openPanel(createMockPanel('p2'));
            tabs.openPanel(createMockPanel('p3'));
            tabs.delete('p2');
            layout();

            await Promise.resolve();

            expect(events).toHaveLength(1);
            expect(events[0]).toEqual(
                expect.objectContaining({ tabs: [], reset: true })
            );
        });

        test('disabling the overflow control clears it, with no re-evaluation after', async () => {
            const { tabs, events } = createOverflowTabs();
            tabs.showTabsOverflowControl = false;
            expect(events).toEqual([
                expect.objectContaining({ tabs: [], reset: true }),
            ]);
            events.length = 0;

            tabs.openPanel(createMockPanel('p1'));
            await Promise.resolve();

            expect(events).toHaveLength(0);
        });

        test('a pending re-evaluation is dropped once the tabs are disposed', async () => {
            const { tabs, events } = createOverflowTabs();
            tabs.openPanel(createMockPanel('p1'));
            tabs.dispose();

            await Promise.resolve();

            expect(events).toHaveLength(0);
        });
    });

    describe('keyboard tab close', () => {
        function createClosablePanel(id: string): {
            panel: IDockviewPanel;
            close: jest.Mock;
        } {
            const close = jest.fn();
            const panel = fromPartial<IDockviewPanel>({
                id,
                api: fromPartial({ close }),
                view: fromPartial<IDockviewPanelModel>({
                    tab: {
                        element: document.createElement('div'),
                        init: jest.fn(),
                        update: jest.fn(),
                        dispose: jest.fn(),
                    },
                }),
            });
            return { panel, close };
        }

        test.each([
            'Delete',
        ])('pressing %s on a focused tab closes its panel', (key) => {
            const { tabs } = createTabsForDropTest();
            const panels = ['p1', 'p2', 'p3'].map((id) =>
                createClosablePanel(id)
            );
            panels.forEach(({ panel }) => tabs.openPanel(panel));

            fireEvent.keyDown(getTabElements(tabs)[1], { key });

            expect(panels[1].close).toHaveBeenCalledTimes(1);
            expect(panels[0].close).not.toHaveBeenCalled();
            expect(panels[2].close).not.toHaveBeenCalled();
        });

        test('ignores the key when focus is not on a tab element', () => {
            const { tabs } = createTabsForDropTest();
            const { panel, close } = createClosablePanel('p1');
            tabs.openPanel(panel);

            fireEvent.keyDown((tabs as any)._tabsList, { key: 'Delete' });

            expect(close).not.toHaveBeenCalled();
        });
    });

    describe('focusActiveTab', () => {
        test('moves DOM focus to the tab of the group active panel', () => {
            const { tabs } = createTabsForDropTest();
            document.body.appendChild(tabs.element);

            const p1 = createMockPanel('p1');
            const p2 = createMockPanel('p2');
            tabs.openPanel(p1);
            tabs.openPanel(p2);
            // The group reports p2 as active.
            (tabs as any).group.activePanel = p2;

            tabs.focusActiveTab();

            expect(document.activeElement).toBe(getTabElements(tabs)[1]);
            tabs.element.remove();
        });

        test('does not throw when there are no tabs', () => {
            const { tabs } = createTabsForDropTest();
            expect(() => tabs.focusActiveTab()).not.toThrow();
        });
    });

    describe('direction', () => {
        test('direction setter toggles CSS classes', () => {
            const cut = new Tabs(
                fromPartial<DockviewGroupPanel>({}),
                fromPartial<DockviewComponent>({
                    options: {},
                }),
                {
                    showTabsOverflowControl: true,
                }
            );

            const tabsList = cut.element.querySelector(
                '.dv-tabs-container'
            ) as HTMLElement;

            expect(tabsList).toBeTruthy();

            // default direction is horizontal
            expect(cut.direction).toBe('horizontal');

            cut.direction = 'vertical';
            expect(cut.direction).toBe('vertical');
            expect(
                tabsList.classList.contains('dv-tabs-container-vertical')
            ).toBeTruthy();
            expect(tabsList.classList.contains('dv-vertical')).toBeTruthy();
            expect(tabsList.classList.contains('dv-horizontal')).toBeFalsy();

            cut.direction = 'horizontal';
            expect(cut.direction).toBe('horizontal');
            expect(
                tabsList.classList.contains('dv-tabs-container-vertical')
            ).toBeFalsy();
            expect(tabsList.classList.contains('dv-horizontal')).toBeTruthy();
            expect(tabsList.classList.contains('dv-vertical')).toBeFalsy();
        });
    });

    describe('setActivePanel scroll-into-view', () => {
        test('scrolls to the active tab offsetLeft, accounting for gaps/margins', () => {
            const { tabs } = createTabsForDropTest();

            const panels = [
                createMockPanel('p0'),
                createMockPanel('p1'),
                createMockPanel('p2'),
            ];
            panels.forEach((p) => tabs.openPanel(p));

            const elements = (tabs as any)._tabs.map(
                (t: any) => t.value.element as HTMLElement
            );

            // 25px gaps between tabs (margins / group chips) mean each tab's
            // real offsetLeft exceeds the running sum of client widths
            const offsets = [0, 125, 250];
            elements.forEach((el: HTMLElement, i: number) => {
                jest.spyOn(el, 'offsetLeft', 'get').mockReturnValue(offsets[i]);
                jest.spyOn(el, 'offsetWidth', 'get').mockReturnValue(100);
                jest.spyOn(el, 'clientWidth', 'get').mockReturnValue(100);
            });

            const tabsList = (tabs as any)._tabsList as HTMLElement;
            jest.spyOn(tabsList, 'clientWidth', 'get').mockReturnValue(150);
            tabsList.scrollLeft = 0;

            // activating the last (overflowed) tab must scroll to its true
            // offsetLeft (250), not the accumulated client-width sum (200)
            tabs.setActivePanel(panels[2]);

            expect(tabsList.scrollLeft).toBe(250);
        });
    });

    describe('active tab re-reveal (issue #1798)', () => {
        /**
         * Capture the `ResizeObserver` callbacks `watchElementResize` installs
         * (keyed by observed element) and queue `requestAnimationFrame`
         * callbacks, so a test can fire a resize for one element and flush it.
         */
        function setupResizeHarness() {
            const originalResizeObserver = window.ResizeObserver;
            const callbacks = new Map<
                Element,
                (entries: ResizeObserverEntry[]) => void
            >();
            window.ResizeObserver = class {
                constructor(
                    private readonly cb: (
                        entries: ResizeObserverEntry[]
                    ) => void
                ) {}
                observe(element: Element) {
                    callbacks.set(element, this.cb);
                }
                unobserve(element: Element) {
                    callbacks.delete(element);
                }
                disconnect() {
                    /* noop */
                }
            } as unknown as typeof ResizeObserver;

            const frames = new Map<number, FrameRequestCallback>();
            let nextFrameId = 1;
            const raf = jest
                .spyOn(window, 'requestAnimationFrame')
                .mockImplementation((cb) => {
                    const id = nextFrameId++;
                    frames.set(id, cb);
                    return id;
                });
            const caf = jest
                .spyOn(window, 'cancelAnimationFrame')
                .mockImplementation((id) => {
                    frames.delete(id);
                });

            return {
                /** Fire a resize of `element` and run the deferred frames. */
                resize: (element: Element) => {
                    callbacks.get(element)?.([
                        { target: element } as unknown as ResizeObserverEntry,
                    ]);
                    const pending = [...frames.values()];
                    frames.clear();
                    for (const frame of pending) {
                        frame(0);
                    }
                },
                isObserved: (element: Element) => callbacks.has(element),
                restore: () => {
                    raf.mockRestore();
                    caf.mockRestore();
                    window.ResizeObserver = originalResizeObserver;
                },
            };
        }

        /**
         * Three 100px tabs at 0 / 125 / 250 in a strip `listWidth` wide, where
         * the last tab starts out `initialWidth` wide (a framework tab whose
         * content has not mounted yet is only its padding wide). `widths` and
         * `sizes` are live: change them to model a later layout change.
         */
        function setupStrip(initialWidth: number, listWidth: number) {
            const { tabs } = createTabsForDropTest();
            const panels = [
                createMockPanel('p0'),
                createMockPanel('p1'),
                createMockPanel('p2'),
            ];
            for (const panel of panels) {
                tabs.openPanel(panel);
            }

            const elements = getTabElements(tabs);
            const offsets = [0, 125, 250];
            const widths = [100, 100, initialWidth];
            elements.forEach((el, i) => {
                jest.spyOn(el, 'offsetLeft', 'get').mockReturnValue(offsets[i]);
                jest.spyOn(el, 'offsetWidth', 'get').mockImplementation(
                    () => widths[i]
                );
            });

            const sizes = { listWidth };
            const tabsList = tabs.tabsList;
            jest.spyOn(tabsList, 'clientWidth', 'get').mockImplementation(
                () => sizes.listWidth
            );
            tabsList.scrollLeft = 0;

            return { tabs, panels, elements, widths, sizes, tabsList };
        }

        let harness: ReturnType<typeof setupResizeHarness>;

        beforeEach(() => {
            harness = setupResizeHarness();
        });

        afterEach(() => {
            harness.restore();
        });

        test('re-reveals the active tab when it grows after activation', () => {
            const { tabs, panels, elements, widths, tabsList } = setupStrip(
                10,
                150
            );

            tabs.setActivePanel(panels[2]);
            expect(tabsList.scrollLeft).toBe(250);

            // The browser clamps that scroll against the still-short strip,
            // then the tab's content mounts and it grows to its full width.
            tabsList.scrollLeft = 110;
            widths[2] = 100;
            harness.resize(elements[2]);

            expect(tabsList.scrollLeft).toBe(250);
        });

        test('re-reveals the active tab when the strip changes size', () => {
            // wide enough for every tab, so activation scrolls nowhere
            const { tabs, panels, sizes, tabsList } = setupStrip(100, 400);

            tabs.setActivePanel(panels[2]);
            expect(tabsList.scrollLeft).toBe(0);

            // the overflow dropdown button appears a frame later and narrows
            // the strip, clipping the tab that was just revealed
            sizes.listWidth = 150;
            harness.resize(tabsList);

            expect(tabsList.scrollLeft).toBe(250);
        });

        test('a hidden active tab does not scroll the strip', () => {
            // a pinned tab's copy in the main strip is display:none in
            // separate-row mode: it measures as position 0, size 0
            const { tabs, panels, elements, widths, tabsList } = setupStrip(
                0,
                150
            );
            jest.spyOn(elements[2], 'offsetLeft', 'get').mockReturnValue(0);
            tabsList.scrollLeft = 120;

            tabs.setActivePanel(panels[2]);
            harness.resize(tabsList);
            expect(tabsList.scrollLeft).toBe(120);

            // once it is rendered it is revealed as usual
            widths[2] = 100;
            jest.spyOn(elements[2], 'offsetLeft', 'get').mockReturnValue(250);
            harness.resize(elements[2]);
            expect(tabsList.scrollLeft).toBe(250);
        });

        test('a new activation watches the new active tab only', () => {
            const { tabs, panels, elements, widths, tabsList } = setupStrip(
                10,
                150
            );

            tabs.setActivePanel(panels[2]);
            tabs.setActivePanel(panels[0]);
            expect(tabsList.scrollLeft).toBe(0);
            expect(harness.isObserved(elements[2])).toBe(false);
            expect(harness.isObserved(elements[0])).toBe(true);

            widths[2] = 100;
            harness.resize(elements[2]);
            expect(tabsList.scrollLeft).toBe(0);
        });

        test('closing the active tab, deactivating every tab or disposing stops watching', () => {
            const closed = setupStrip(100, 150);
            closed.tabs.setActivePanel(closed.panels[2]);
            closed.tabs.delete('p2');
            expect(harness.isObserved(closed.elements[2])).toBe(false);
            closed.tabs.dispose();

            const cleared = setupStrip(100, 150);
            cleared.tabs.setActivePanel(cleared.panels[2]);
            cleared.tabs.setActivePanel(undefined);
            expect(harness.isObserved(cleared.elements[2])).toBe(false);
            cleared.tabs.dispose();

            const disposed = setupStrip(100, 150);
            disposed.tabs.setActivePanel(disposed.panels[2]);
            disposed.tabs.dispose();
            expect(harness.isObserved(disposed.elements[2])).toBe(false);
            expect(harness.isObserved(disposed.tabsList)).toBe(false);
        });
    });

    describe('showTabsOverflowControl', () => {
        test('disabling at runtime disposes the overflow observer', () => {
            const { tabs } = createTabsForDropTest();

            // constructed with the control off
            expect((tabs as any)._observerDisposable.value).toBeUndefined();

            tabs.showTabsOverflowControl = true;
            expect((tabs as any)._observerDisposable.value).toBeDefined();

            // turning it back off must tear down the observer/scroll listener
            tabs.showTabsOverflowControl = false;
            expect((tabs as any)._observerDisposable.value).toBeUndefined();
        });
    });

    describe('drags in the gaps between tabs', () => {
        const box = (left: number, width: number, top = 0) =>
            ({
                left,
                right: left + width,
                top,
                bottom: top + 30,
                width,
                height: 30,
            }) as DOMRect;

        // Three tabs 12px apart, a fourth wrapped onto a second row.
        function setup() {
            const { tabs } = createTabsForDropTest();
            for (const id of ['a', 'b', 'c', 'd']) {
                tabs.openPanel(createMockPanel(id));
            }
            const all: Tab[] = (tabs as any)._tabs.map((t: any) => t.value);
            const boxes = [
                box(0, 100),
                box(112, 80),
                box(204, 80),
                box(0, 80, 40),
            ];
            all.forEach((tab, i) => {
                tab.element.getBoundingClientRect = () => boxes[i];
            });
            const list: HTMLElement = (tabs as any)._tabsList;
            const ownerAt = (x: number, y: number) =>
                (tabs as any)._tabInGapAt(x, y)?.panel.id;
            return { tabs, all, list, ownerAt };
        }

        test('a point in a gap belongs to the nearer tab', () => {
            const { tabs, ownerAt } = setup();
            expect(ownerAt(104, 15)).toBe('a');
            expect(ownerAt(108, 15)).toBe('b');
            expect(ownerAt(200, 15)).toBe('c');
            // a whole-pixel coordinate a fraction inside a tab still counts
            expect(ownerAt(99, 15)).toBe('a');
            tabs.dispose();
        });

        test('nothing owns a point beside one tab only, or between rows', () => {
            const { tabs, ownerAt } = setup();
            // after the last tab of the first row
            expect(ownerAt(300, 15)).toBeUndefined();
            // beside the lone tab on the second row
            expect(ownerAt(90, 55)).toBeUndefined();
            // between the rows
            expect(ownerAt(104, 35)).toBeUndefined();
            tabs.dispose();
        });

        test('an HTML5 drag on the list itself goes to the owning tab', () => {
            const { tabs, all, list } = setup();
            const over = jest.spyOn(Droptarget.prototype, 'forwardDragOver');
            const leave = jest.spyOn(Droptarget.prototype, 'forwardDragLeave');
            try {
                fireEvent(
                    list,
                    createOffsetDragOverEvent({ clientX: 108, clientY: 15 })
                );
                expect(over).toHaveBeenCalledTimes(1);
                expect(over.mock.contexts[0]).toBe(
                    all[1].dropTargetFor('html5')
                );

                // across the gap's middle: the other tab, and b is left
                fireEvent(
                    list,
                    createOffsetDragOverEvent({ clientX: 104, clientY: 15 })
                );
                expect(over.mock.contexts[1]).toBe(
                    all[0].dropTargetFor('html5')
                );
                expect(leave.mock.contexts).toEqual([
                    all[1].dropTargetFor('html5'),
                ]);

                // into the owning tab: it carries on with its own events
                fireEvent.dragEnter(all[0].element);
                expect(leave).toHaveBeenCalledTimes(1);
            } finally {
                over.mockRestore();
                leave.mockRestore();
            }
            tabs.dispose();
        });
    });
});
