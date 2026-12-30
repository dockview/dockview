import { fromPartial } from '@total-typescript/shoehorn';
import { Tabs } from '../../../../dockview/components/titlebar/tabs';
import { TabAnimationState } from '../../../../dockview/components/titlebar/tabReorderController';
import { DockviewComponent } from '../../../../dockview/dockviewComponent';
import { DockviewGroupPanel } from '../../../../dockview/dockviewGroupPanel';
import { IDockviewPanel } from '../../../../dockview/dockviewPanel';
import { IDockviewPanelModel } from '../../../../dockview/dockviewPanelModel';
import { ITabRenderer } from '../../../../dockview/types';
import {
    IRootDropTargetHost,
    RootDropTargetService,
} from '../../../../dockview/rootDropTargetService';
import { DockviewComponentOptions } from '../../../../dockview/options';
import { DockviewGroupPanelLocked } from '../../../../dockview/dockviewGroupPanelModel';
import { PointerDragController } from '../../../../dnd/pointer/pointerDragController';
import {
    LocalSelectionTransfer,
    PanelTransfer,
} from '../../../../dnd/dataTransfer';

const ACCESSOR_ID = 'test-accessor';

// Layout root geometry. The edge activation band is deliberately wide (100px)
// so the tab strip along the top of the layout falls inside it, which is the
// configuration the double-action bug needs. See `dndEdges` below.
const ROOT_WIDTH = 400;
const ROOT_HEIGHT = 300;
const EDGE_BAND = 100;

// A point in the tab strip's padding: past the last tab, still inside the
// strip, and within the root's top edge band.
const RELEASE_X = 150;
const RELEASE_Y = 5;

function makeDOMRect(
    x: number,
    y: number,
    width: number,
    height: number
): DOMRect {
    return {
        x,
        y,
        width,
        height,
        top: y,
        left: x,
        right: x + width,
        bottom: y + height,
        toJSON: () => ({}),
    } as DOMRect;
}

function createMockPanel(id: string): IDockviewPanel {
    const tab: ITabRenderer = {
        element: document.createElement('div'),
        init: jest.fn(),
        update: jest.fn(),
        dispose: jest.fn(),
    };

    return fromPartial<IDockviewPanel>({
        id,
        view: fromPartial<IDockviewPanelModel>({ tab }),
    });
}

function makePointerEvent(
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    clientX: number,
    clientY: number
): PointerEvent {
    return new PointerEvent(type, {
        pointerId: 1,
        pointerType: 'touch',
        clientX,
        clientY,
        bubbles: true,
        cancelable: true,
    });
}

/**
 * A layout root containing a `Tabs` strip in its group header, wired to the same
 * `RootDropTargetService` the component uses, so a release resolves through the
 * real pointer hit-test.
 */
function createFixture(
    tabAnimation: 'smooth' | 'default' = 'smooth',
    locked: DockviewGroupPanelLocked = false
): {
    tabs: Tabs;
    rootElement: HTMLElement;
    rootService: RootDropTargetService;
    tabsList: HTMLElement;
    dispose: () => void;
} {
    const rootElement = document.createElement('div');
    document.body.appendChild(rootElement);

    Object.defineProperty(rootElement, 'offsetWidth', { value: ROOT_WIDTH });
    Object.defineProperty(rootElement, 'offsetHeight', { value: ROOT_HEIGHT });
    jest.spyOn(rootElement, 'getBoundingClientRect').mockReturnValue(
        makeDOMRect(0, 0, ROOT_WIDTH, ROOT_HEIGHT)
    );

    const rootService = new RootDropTargetService(
        fromPartial<IRootDropTargetHost>({
            id: ACCESSOR_ID,
            element: rootElement,
            options: {
                dndEdges: {
                    activationSize: { type: 'pixels', value: EDGE_BAND },
                    size: { type: 'pixels', value: 20 },
                },
            } as DockviewComponentOptions,
            isGridEmpty: () => false,
            rootDropTargetOverrideTarget: () => undefined,
            dispatchUnhandledDragOver: () => true,
        })
    );

    const accessor = fromPartial<DockviewComponent>({
        id: ACCESSOR_ID,
        options: {
            theme: {
                name: 'test',
                className: 'test',
                tabAnimation,
            },
        },
        onDidOptionsChange: jest.fn().mockReturnValue({ dispose: jest.fn() }),
        getPanel: jest.fn().mockReturnValue(undefined),
        moveGroupOrPanel: jest.fn(),
    });

    const group = fromPartial<DockviewGroupPanel>({
        id: 'test-group',
        locked,
        model: fromPartial({
            canDisplayOverlay: jest.fn().mockReturnValue(true),
            confirmTabGroupDrop: jest.fn().mockReturnValue(true),
            dropTargetContainer: undefined,
        }),
    });

    const tabs = new Tabs(group, accessor, {
        showTabsOverflowControl: false,
    });
    const header = document.createElement('div');
    header.className = 'dv-tabs-and-actions-container';
    header.append(tabs.element);
    rootElement.append(header);

    tabs.openPanel(createMockPanel('panel-a'), 0);
    tabs.openPanel(createMockPanel('panel-b'), 1);

    const tabsList: HTMLElement = (tabs as any)._tabsList;
    jest.spyOn(tabsList, 'getBoundingClientRect').mockReturnValue(
        makeDOMRect(0, 0, ROOT_WIDTH, 30)
    );

    return {
        tabs,
        rootElement,
        rootService,
        tabsList,
        dispose: () => {
            tabs.dispose();
            rootService.dispose();
            rootElement.remove();
        },
    };
}

/** Anim state for a smooth-mode intra-group reorder of `panel-a` to the end. */
function reorderAnimState(): TabAnimationState {
    return {
        sourceTabId: 'panel-a',
        sourceIndex: 0,
        tabPositions: new Map([
            ['panel-a', makeDOMRect(0, 0, 80, 30)],
            ['panel-b', makeDOMRect(80, 0, 80, 30)],
        ]),
        chipSizes: new Map(),
        currentInsertionIndex: 2,
        targetTabGroupId: null,
        sourceTabGroupId: null,
        sourceGroupPanelIds: null,
        sourceChipSize: 0,
        cursorOffsetFromDragStart: 40,
        sourceGapSize: 80,
        containerStart: 0,
    };
}

describe('tabs - strip is a pointer hit-test stop', () => {
    let elementsFromPoint: jest.SpyInstance;
    let elementFromPoint: jest.SpyInstance;

    beforeEach(() => {
        elementsFromPoint = jest.spyOn(document, 'elementsFromPoint');
        elementFromPoint = jest.spyOn(document, 'elementFromPoint');
    });

    afterEach(() => {
        PointerDragController.getInstance().cancel();
        LocalSelectionTransfer.getInstance<PanelTransfer>().clearData(
            PanelTransfer.prototype
        );
        jest.restoreAllMocks();
    });

    /**
     * Start a drag and move it to the release point. `animState` is the drag
     * state a drag that starts in the strip leaves at drag start, before the
     * pointer moves.
     */
    function drag(
        fixture: ReturnType<typeof createFixture>,
        source: HTMLElement,
        animState?: TabAnimationState
    ): void {
        // Release lands on the strip's padding: `elementsFromPoint` reports the
        // tabs list, not a tab, so the ancestor walk would otherwise run up to
        // the layout root.
        elementsFromPoint.mockReturnValue([fixture.tabsList]);
        elementFromPoint.mockReturnValue(fixture.tabsList);

        PointerDragController.getInstance().beginDrag({
            pointerEvent: makePointerEvent('pointerdown', 0, 0),
            source,
            getData: () => ({ dispose: jest.fn() }),
        });

        if (animState) {
            (fixture.tabs as any)._reorder.beginDrag(animState);
        }

        window.dispatchEvent(
            makePointerEvent('pointermove', RELEASE_X, RELEASE_Y)
        );
    }

    test('an internal drag released on strip padding reorders only', () => {
        const fixture = createFixture();

        const onTabsDrop = jest.fn();
        const onRootDrop = jest.fn();
        fixture.tabs.onDrop(onTabsDrop);
        fixture.rootService.onDrop(onRootDrop);

        LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
            [new PanelTransfer(ACCESSOR_ID, 'test-group', 'panel-a')],
            PanelTransfer.prototype
        );

        // Pin the reorder state the smooth-mode drag has built up by the time
        // of the release; the release point itself is what is under test.
        drag(
            fixture,
            (fixture.tabs as any)._tabs[0].value.element,
            reorderAnimState()
        );

        window.dispatchEvent(
            makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
        );

        expect(onRootDrop).not.toHaveBeenCalled();
        expect(onTabsDrop).toHaveBeenCalledTimes(1);
        expect(onTabsDrop.mock.calls[0][0]).toEqual(
            expect.objectContaining({ index: 1, targetTabGroupId: null })
        );

        fixture.dispose();
    });

    test('a cross-group tab drag released on strip padding moves into the group only', () => {
        // In smooth mode the tabs decline an internal drag for the strip, so
        // `handlePointerDragEnd` commits a single tab from another group the
        // way the HTML5 tabs-list `drop` listener does. The strip stops the
        // walk for it, or the release would dock at the layout edge as well.
        const fixture = createFixture();

        const onTabsDrop = jest.fn();
        const onRootDrop = jest.fn();
        fixture.tabs.onDrop(onTabsDrop);
        fixture.rootService.onDrop(onRootDrop);

        LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
            [new PanelTransfer(ACCESSOR_ID, 'other-group', 'panel-x')],
            PanelTransfer.prototype
        );

        drag(fixture, document.createElement('div'));

        window.dispatchEvent(
            makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
        );

        expect(onRootDrop).not.toHaveBeenCalled();
        expect(onTabsDrop).toHaveBeenCalledTimes(1);
        expect(onTabsDrop.mock.calls[0][0]).toEqual(
            expect.objectContaining({ index: 2, targetTabGroupId: null })
        );

        fixture.dispose();
    });

    test('in default mode a cross-group tab drag released on strip padding still docks at the edge', () => {
        // Outside smooth mode the per-tab drop targets commit a cross-group
        // tab, and the strip has nothing to commit for a release on its
        // padding. Stopping the walk there would make the release a dead zone.
        const fixture = createFixture('default');

        const onTabsDrop = jest.fn();
        const onRootDrop = jest.fn();
        fixture.tabs.onDrop(onTabsDrop);
        fixture.rootService.onDrop(onRootDrop);

        LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
            [new PanelTransfer(ACCESSOR_ID, 'other-group', 'panel-x')],
            PanelTransfer.prototype
        );

        drag(fixture, document.createElement('div'));

        window.dispatchEvent(
            makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
        );

        expect(onTabsDrop).not.toHaveBeenCalled();
        expect(onRootDrop).toHaveBeenCalledTimes(1);

        fixture.dispose();
    });

    test("a cross-group tab drag released on a no-drop-target group's strip padding still docks at the edge", () => {
        // The group rejects the drop, so the strip has nothing to commit and
        // stopping the walk would make the release a dead zone.
        const fixture = createFixture('smooth', 'no-drop-target');

        const onRootDrop = jest.fn();
        fixture.rootService.onDrop(onRootDrop);

        LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
            [new PanelTransfer(ACCESSOR_ID, 'other-group', 'panel-x')],
            PanelTransfer.prototype
        );

        drag(fixture, document.createElement('div'));

        window.dispatchEvent(
            makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
        );

        expect(onRootDrop).toHaveBeenCalledTimes(1);

        fixture.dispose();
    });

    // A chip drag commits here too, so the strip has to stop the walk for it
    // as well - otherwise the release docks at the layout edge on top of the
    // group move.
    test('a chip drag released on strip padding reorders only', () => {
        const fixture = createFixture();

        const model = (fixture.tabs as any).group.model;
        model.moveTabGroup = jest.fn();
        model.getTabGroups = jest.fn().mockReturnValue([{ id: 'chip-1' }]);

        const onRootDrop = jest.fn();
        fixture.rootService.onDrop(onRootDrop);

        LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
            [new PanelTransfer(ACCESSOR_ID, 'test-group', null, 'chip-1')],
            PanelTransfer.prototype
        );

        drag(fixture, document.createElement('div'), {
            ...reorderAnimState(),
            sourceTabId: '',
            sourceTabGroupId: 'chip-1',
            sourceGroupPanelIds: new Set(['panel-a']),
        });

        window.dispatchEvent(
            makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
        );

        expect(onRootDrop).not.toHaveBeenCalled();
        expect(model.moveTabGroup).toHaveBeenCalledWith('chip-1', 2);

        fixture.dispose();
    });

    test('a whole-group drag released on strip padding still docks at the edge', () => {
        // A group header drag carries a null `panelId` and no tab group, so
        // `handlePointerDragEnd` has nothing to commit for it here.
        const fixture = createFixture();

        const onRootDrop = jest.fn();
        fixture.rootService.onDrop(onRootDrop);

        LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
            [new PanelTransfer(ACCESSOR_ID, 'test-group', null)],
            PanelTransfer.prototype
        );

        drag(fixture, document.createElement('div'));

        window.dispatchEvent(
            makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
        );

        expect(onRootDrop).toHaveBeenCalledTimes(1);

        fixture.dispose();
    });

    test('an external drag released on strip padding still docks at the edge', () => {
        const fixture = createFixture();

        const onTabsDrop = jest.fn();
        const onRootDrop = jest.fn();
        fixture.tabs.onDrop(onTabsDrop);
        fixture.rootService.onDrop(onRootDrop);

        // No panel data at all: a payload from outside dockview.
        drag(fixture, document.createElement('div'));

        window.dispatchEvent(
            makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
        );

        expect(onTabsDrop).not.toHaveBeenCalled();
        expect(onRootDrop).toHaveBeenCalledTimes(1);
        expect(onRootDrop.mock.calls[0][0]).toEqual(
            expect.objectContaining({ position: 'top' })
        );

        fixture.dispose();
    });

    // The strip stopping the hit-test and the strip committing the release
    // must agree for every payload: blocking without committing strands the
    // release, committing without blocking lets the edge act on it too.
    describe('exactly one of the strip or the edge takes a release on its padding', () => {
        const ownChipState = (): TabAnimationState => ({
            ...reorderAnimState(),
            sourceTabId: '',
            sourceTabGroupId: 'chip-1',
            sourceGroupPanelIds: new Set(['panel-a']),
        });

        const cases: {
            name: string;
            transfer: PanelTransfer | null;
            tabAnimation?: 'smooth' | 'default';
            locked?: DockviewGroupPanelLocked;
            animState?: () => TabAnimationState;
            expected: 'strip' | 'edge';
        }[] = [
            {
                name: 'a tab from this strip',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'test-group',
                    'panel-a'
                ),
                animState: reorderAnimState,
                expected: 'strip',
            },
            {
                name: 'a tab from this strip (default)',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'test-group',
                    'panel-a'
                ),
                tabAnimation: 'default',
                expected: 'edge',
            },
            {
                name: 'a chip from this strip',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'test-group',
                    null,
                    'chip-1'
                ),
                animState: ownChipState,
                expected: 'strip',
            },
            {
                // A chip drag leaves drag state in every animation mode.
                name: 'a chip from this strip (default)',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'test-group',
                    null,
                    'chip-1'
                ),
                tabAnimation: 'default',
                animState: ownChipState,
                expected: 'strip',
            },
            {
                name: 'this whole group',
                transfer: new PanelTransfer(ACCESSOR_ID, 'test-group', null),
                expected: 'edge',
            },
            {
                name: 'a tab from another group (smooth)',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    'panel-x'
                ),
                expected: 'strip',
            },
            {
                name: 'a tab from another group (default)',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    'panel-x'
                ),
                tabAnimation: 'default',
                expected: 'edge',
            },
            {
                name: 'a tab from another group onto a no-drop-target group',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    'panel-x'
                ),
                locked: 'no-drop-target',
                expected: 'edge',
            },
            {
                name: 'a chip from another group (smooth)',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    null,
                    'chip-x'
                ),
                expected: 'strip',
            },
            {
                name: 'a chip from another group (default)',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    null,
                    'chip-x'
                ),
                tabAnimation: 'default',
                expected: 'edge',
            },
            {
                name: 'a chip from another group onto a no-drop-target group',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    null,
                    'chip-x'
                ),
                locked: 'no-drop-target',
                expected: 'edge',
            },
            {
                name: 'a tab from another group onto a locked group',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    'panel-x'
                ),
                locked: true,
                expected: 'edge',
            },
            {
                name: 'a chip from another group onto a locked group',
                transfer: new PanelTransfer(
                    ACCESSOR_ID,
                    'other-group',
                    null,
                    'chip-x'
                ),
                locked: true,
                expected: 'edge',
            },
            {
                name: 'a tab from another dockview',
                transfer: new PanelTransfer(
                    'other-view',
                    'other-group',
                    'panel-x'
                ),
                expected: 'edge',
            },
            {
                name: 'a payload from outside dockview',
                transfer: null,
                expected: 'edge',
            },
        ];

        test.each(cases)('$name: $expected', (c) => {
            const fixture = createFixture(c.tabAnimation, c.locked);

            const model = (fixture.tabs as any).group.model;
            model.moveTabGroup = jest.fn();
            model.getTabGroups = jest.fn().mockReturnValue([{ id: 'chip-1' }]);

            const onTabsDrop = jest.fn();
            const onRootDrop = jest.fn();
            fixture.tabs.onDrop(onTabsDrop);
            fixture.rootService.onDrop(onRootDrop);

            if (c.transfer) {
                LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
                    [c.transfer],
                    PanelTransfer.prototype
                );
            }

            drag(fixture, document.createElement('div'), c.animState?.());

            // The target the hit-test resolved under the release point.
            const hit = (PointerDragController.getInstance() as any)
                ._currentTarget?.element;
            const blocked = hit === fixture.tabsList;

            window.dispatchEvent(
                makePointerEvent('pointerup', RELEASE_X, RELEASE_Y)
            );

            const accessor = (fixture.tabs as any).accessor;
            const committed =
                onTabsDrop.mock.calls.length +
                model.moveTabGroup.mock.calls.length +
                accessor.moveGroupOrPanel.mock.calls.length;

            expect({ blocked, committed }).toEqual(
                c.expected === 'strip'
                    ? { blocked: true, committed: 1 }
                    : { blocked: false, committed: 0 }
            );
            if (c.expected === 'edge') {
                // Not stranded: the walk reached the layout root.
                expect(hit).toBe(fixture.rootElement);
            } else {
                expect(onRootDrop).not.toHaveBeenCalled();
            }

            fixture.dispose();
        });
    });
});
