import { fireEvent } from '@testing-library/dom';
import { fromPartial } from '@total-typescript/shoehorn';
import { join } from 'path';
import { DockviewComponent } from '../dockview/dockviewComponent';
import type { DockviewFloatingGroupPanel } from '../dockview/dockviewFloatingGroupPanel';
import type { DockviewGroupPanel } from '../dockview/dockviewGroupPanel';
import type { DockviewOptions } from '../dockview/options';
import { themeLight } from '../dockview/theme';
import type { IContentRenderer } from '../dockview/types';
import { Overlay } from '../overlay/overlay';
import { DefaultHeader } from '../paneview/defaultPaneviewHeader';
import { Scrollbar } from '../scrollbar';
import {
    asLines,
    countInventory,
    type Inventory,
    out,
    rowsOf,
    scanInputEvents,
} from './__test_utils__/inputHandlerInventory';
import {
    type Row,
    runInputHandlerTable,
    type Scene,
} from './__test_utils__/inputHandlerTable';

/*
 * The core input handler table: each listener that acts on user input, run
 * against the conditions that should stop it (a host `preventDefault()`, a key
 * from a text field, a locked layout or group, the `tabCloseGestures`
 * options). See `__test_utils__/inputHandlerTable.ts` for the cells, and the
 * inventory at the end of this file for every input listener in core.
 */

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

function present<T>(value: T | null | undefined): T {
    if (value === null || value === undefined) {
        throw new Error('expected a value');
    }
    return value;
}

const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) {
        cleanups.pop()?.();
    }
});

function mount(options: Partial<DockviewOptions> = {}): DockviewComponent {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
        ...options,
    });
    dockview.layout(1000, 600);
    cleanups.push(() => {
        dockview.dispose();
        container.remove();
    });
    return dockview;
}

/** A dock with panels `p1` and `p2` in one group, `p1` active. */
function twoTabs(options: Partial<DockviewOptions> = {}) {
    const dockview = mount(options);
    dockview.addPanel({ id: 'p1', component: 'default' });
    dockview.addPanel({ id: 'p2', component: 'default' });
    const p1 = present(dockview.getGroupPanel('p1'));
    p1.api.setActive();
    return { dockview, group: p1.group };
}

/** A dock with `p1` and `p2` side by side, `p1`'s group active. */
function twoGroups(options: Partial<DockviewOptions> = {}) {
    const dockview = mount(options);
    dockview.addPanel({ id: 'p1', component: 'default' });
    dockview.addPanel({
        id: 'p2',
        component: 'default',
        position: { referencePanel: 'p1', direction: 'right' },
    });
    const g1 = present(dockview.getGroupPanel('p1')).group;
    const g2 = present(dockview.getGroupPanel('p2')).group;
    dockview.doSetGroupActive(g1);
    return { dockview, g1, g2 };
}

function tab(dockview: DockviewComponent, id: string): HTMLElement {
    return present(
        document.querySelector<HTMLElement>(
            `.dv-tab[data-tab-panel-id="${id}"]`
        )
    );
}

/** An input inside `host`, focused. */
function textField(host: HTMLElement): HTMLInputElement {
    const input = document.createElement('input');
    host.appendChild(input);
    input.focus();
    return input;
}

function menuOpen(): boolean {
    return document.querySelector('.dv-context-menu') !== null;
}

function useFakeTimers(): void {
    jest.useFakeTimers();
    cleanups.push(() => jest.useRealTimers());
}

function middleClick(el: HTMLElement, init?: Record<string, unknown>): void {
    fireEvent.mouseDown(el, { button: 1 });
    fireEvent(
        el,
        new MouseEvent('auxclick', {
            button: 1,
            bubbles: true,
            cancelable: true,
            ...init,
        })
    );
}

function touchLongPress(el: HTMLElement): void {
    fireEvent.pointerDown(el, {
        pointerId: 1,
        pointerType: 'touch',
        bubbles: true,
        cancelable: true,
    });
    jest.advanceTimersByTime(500);
    fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'touch' });
    // let the one-shot guards a long-press installs expire
    jest.advanceTimersByTime(500);
}

const TAB_MENU: Partial<DockviewOptions> = {
    getTabContextMenuItems: () => [{ label: 'Item', action: () => {} }],
};

/** `p1` and `p2` in a tab group, under a theme that renders chips. */
function tabGroupScene(options: Partial<DockviewOptions> = {}) {
    const { dockview, group } = twoTabs({ theme: themeLight, ...options });
    const tabGroup = dockview.api.createTabGroup({ groupId: group.id });
    for (const panelId of ['p1', 'p2']) {
        dockview.api.addPanelToTabGroup({
            groupId: group.id,
            tabGroupId: tabGroup.id,
            panelId,
        });
    }
    // chips render on a microtask; render them now
    (
        group.model.header as unknown as { updateTabGroups(): void }
    ).updateTabGroups();
    return { dockview, group, tabGroup };
}

/** Shows `group`'s overflow button as if `tabs` and `tabGroups` overflowed. */
function overflowButton(
    group: DockviewGroupPanel,
    tabs: string[],
    tabGroups: string[] = []
): HTMLElement {
    (
        group.model.header as unknown as {
            toggleDropdown(options: object): void;
        }
    ).toggleDropdown({ tabs, tabGroups, pinnedTabs: [], reset: false });
    return present(
        group.element.querySelector<HTMLElement>(
            '.dv-tabs-overflow-dropdown-root'
        )
    );
}

function overflowOpen(): boolean {
    return document.querySelector('.dv-tabs-overflow-container') !== null;
}

/** An overlay with a title bar, as a floating group has. */
function overlay() {
    const container = document.createElement('div');
    const header = document.createElement('div');
    const content = document.createElement('div');
    document.body.appendChild(container);
    const cut = new Overlay({
        height: 200,
        width: 200,
        left: 10,
        top: 10,
        minimumInViewportWidth: 0,
        minimumInViewportHeight: 0,
        container,
        content,
        header,
    });
    cut.setupDrag(header);
    cleanups.push(() => {
        cut.dispose();
        container.remove();
    });
    return { cut, header, content };
}

/** Moves the pointer and releases it, after a press that may start a drag. */
function dragPointer(): void {
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 60, clientY: 60 });
}

function endPointer(): void {
    fireEvent.pointerUp(window, { pointerId: 1 });
}

function sash(dockview: DockviewComponent): HTMLElement {
    return present(
        dockview.element.querySelector<HTMLElement>('.dv-grid-view .dv-sash')
    );
}

/**
 * Whether a browser would send pointer events to `sash`: a disabled
 * splitview (a locked layout) sets `pointer-events: none` on its sashes
 * (splitview.scss), which jsdom does not apply.
 */
function hitTestable(sash: HTMLElement): boolean {
    return (
        sash.parentElement?.parentElement?.classList.contains(
            'dv-splitview-disabled'
        ) !== true
    );
}

function sashDrag(el: HTMLElement, beforeRelease?: () => void): void {
    const doc = el.ownerDocument;
    if (!hitTestable(el)) {
        return;
    }
    fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 500 });
    fireEvent.pointerMove(doc, { pointerId: 1, clientX: 400 });
    beforeRelease?.();
    fireEvent.pointerUp(doc, { pointerId: 1, clientX: 400 });
}

/** The tab a close gesture closes, which tabs.mdx says a host can veto on. */
function closingTab(scene: Scene): HTMLElement {
    return tab(present(scene.dockview), 'p2');
}

/** A long-press opens its menu through a `contextmenu` the host can veto. */
const LONG_PRESS_POINTERDOWN = {
    event: 'pointerdown',
    expect: {
        byDesign:
            "a cancelled pointerdown is not a veto: the tab's close button prevents it only to keep focus (longPress.ts); contextmenu is the documented veto (tabs.mdx)",
    },
};

const NOT_KEYBOARD = {
    na: 'a pointer gesture; text field focus applies to keys',
};
const NOT_CLOSE = { na: 'not a close gesture' };
const NOT_CLOSE_OPTION = { na: 'tabCloseGestures does not cover it' };

const FLOAT_RAISE_OPEN = {
    open: 'stacking order follows any press inside the float, prevented or not',
};

type DragHandle = 'titlebar' | 'tabbar';
type WindowRole = 'anchor' | 'member';

const WINDOW_CASES: ReadonlyArray<[DragHandle, WindowRole]> = [
    ['titlebar', 'anchor'],
    ['titlebar', 'member'],
    ['tabbar', 'anchor'],
    ['tabbar', 'member'],
];

/**
 * `p1` in the grid, its group active, and one floating window holding `p2`'s
 * group (the window's anchor) and `p3`'s group (a member) side by side.
 */
function floatingWindow(handle: DragHandle, role: WindowRole) {
    const dockview = mount({ floatingGroupDragHandle: handle });
    const grid = dockview.addPanel({ id: 'p1', component: 'default' }).group;
    const anchor = dockview.addPanel({
        id: 'p2',
        component: 'default',
        floating: true,
    }).group;
    const member = dockview.addPanel({
        id: 'p3',
        component: 'default',
        position: { referenceGroup: anchor, direction: 'right' },
    }).group;
    const float = present(dockview.getFloatingWindowForGroup(member));
    if (float.group !== anchor) {
        throw new Error('expected p2 to anchor the floating window');
    }
    dockview.doSetGroupActive(grid);
    const group = role === 'anchor' ? anchor : member;
    return { dockview, float, grid, anchor, group };
}

/**
 * {@link floatingWindow}, after its first anchor moves into the grid and the
 * member takes over as the window's anchor.
 */
function reassignedWindow(handle: DragHandle) {
    const { dockview, float, grid, anchor, group } = floatingWindow(
        handle,
        'member'
    );
    dockview.moveGroup({
        from: { group: anchor },
        to: { group: grid, position: 'right' },
    });
    if (float.group !== group || anchor.api.location.type !== 'grid') {
        throw new Error('expected p3 to anchor the floating window');
    }
    return { dockview, float, oldAnchor: anchor, group };
}

function voidContainerOf(group: DockviewGroupPanel): HTMLElement {
    return present(
        group.element.querySelector<HTMLElement>('.dv-void-container')
    );
}

function contentOf(group: DockviewGroupPanel): HTMLElement {
    return present(
        group.element.querySelector<HTMLElement>('.dv-content-container')
    );
}

function windowMoving(float: DockviewFloatingGroupPanel): boolean {
    return float.overlay.element.classList.contains(
        'dv-resize-container-dragging'
    );
}

/** The element a pointer drag on a window moves it from. */
function moveHandle(
    float: DockviewFloatingGroupPanel,
    handle: DragHandle
): HTMLElement {
    return handle === 'titlebar'
        ? present(
              float.overlay.element.querySelector<HTMLElement>(
                  '.dv-floating-titlebar'
              )
          )
        : voidContainerOf(float.group);
}

/** A `dragstart` carrying `shiftKey`, which jsdom's DragEvent drops. */
function shiftDragStart(el: HTMLElement, shiftKey: boolean): void {
    const event = new Event('dragstart', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'shiftKey', { value: shiftKey });
    fireEvent(el, event);
}

const WINDOW_GESTURE = {
    editable: NOT_KEYBOARD,
    locked: NOT_CLOSE,
    options: NOT_CLOSE_OPTION,
} as const;

function windowRowId(
    handle: DragHandle,
    role: WindowRole | undefined,
    gesture: string
): string {
    const where = role ? `${handle}, ${role}` : handle;
    return `floating window (${where}) ${gesture}`;
}

function headerSpaceActivatesRow(handle: DragHandle, role: WindowRole): Row {
    return {
        id: windowRowId(handle, role, 'header space pointerdown activates'),
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, group } = floatingWindow(handle, role);
            return {
                dockview,
                group,
                fire: () => fireEvent.pointerDown(voidContainerOf(group)),
                acted: () => dockview.activeGroup === group,
            };
        },
        veto: 'blocks',
        ...WINDOW_GESTURE,
    };
}

/**
 * The header space redocks its group with an HTML5 drag. When the header
 * space is the window's move handle, a plain drag on it moves the window, so
 * redocking from it needs Shift.
 */
function headerSpaceRedockRow(handle: DragHandle, role: WindowRole): Row {
    const shiftKey = handle === 'tabbar' && role === 'anchor';
    const gesture = `header space ${shiftKey ? 'shift+' : ''}dragstart redocks`;
    return {
        id: windowRowId(handle, role, gesture),
        event: 'dragstart',
        setup(): Scene {
            const { dockview, group } = floatingWindow(handle, role);
            let dragged: DockviewGroupPanel | undefined;
            dockview.onWillDragGroup((e) => {
                dragged = e.group;
            });
            return {
                dockview,
                group,
                fire: () => {
                    shiftDragStart(voidContainerOf(group), shiftKey);
                    fireEvent.dragEnd(voidContainerOf(group));
                },
                acted: () => dragged === group,
            };
        },
        veto: 'blocks',
        ...WINDOW_GESTURE,
    };
}

function windowMoveRow(handle: DragHandle): Row {
    const gesture =
        handle === 'titlebar'
            ? 'title bar drag moves the window'
            : 'header space drag moves the window';
    return {
        id: windowRowId(
            handle,
            handle === 'tabbar' ? 'anchor' : undefined,
            gesture
        ),
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, float, anchor } = floatingWindow(
                handle,
                'anchor'
            );
            return {
                dockview,
                group: anchor,
                fire: () => {
                    fireEvent.pointerDown(moveHandle(float, handle), {
                        pointerId: 1,
                    });
                    dragPointer();
                },
                acted: () => windowMoving(float),
            };
        },
        veto: 'blocks',
        ...WINDOW_GESTURE,
    };
}

function contentShiftDragRow(handle: DragHandle, role: WindowRole): Row {
    return {
        id: windowRowId(handle, role, 'shift+drag on content moves the window'),
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, float, group } = floatingWindow(handle, role);
            return {
                dockview,
                group,
                fire: () => {
                    fireEvent.pointerDown(contentOf(group), {
                        pointerId: 1,
                        shiftKey: true,
                    });
                    dragPointer();
                },
                acted: () => windowMoving(float),
            };
        },
        veto: 'blocks',
        ...WINDOW_GESTURE,
    };
}

function contentRaisesRow(handle: DragHandle, role: WindowRole): Row {
    return {
        id: windowRowId(handle, role, 'pointerdown on content raises it'),
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, float, group } = floatingWindow(handle, role);
            const above = present(
                dockview.addPanel({
                    id: 'p4',
                    component: 'default',
                    floating: true,
                }).api.group
            );
            const other = present(dockview.getFloatingWindowForGroup(above));
            const level = (w: DockviewFloatingGroupPanel) =>
                Number(w.overlay.element.getAttribute('data-dv-overlay-level'));
            return {
                dockview,
                group,
                fire: () => fireEvent.pointerDown(contentOf(group)),
                acted: () => level(float) > level(other),
            };
        },
        veto: FLOAT_RAISE_OPEN,
        ...WINDOW_GESTURE,
    };
}

/**
 * After the anchor is reassigned, the new anchor's tab bar moves the window
 * ('tabbar') and the title bar still does ('titlebar').
 */
function reassignedWindowMoveRow(handle: DragHandle): Row {
    const gesture =
        handle === 'titlebar'
            ? 'title bar drag moves the window'
            : 'header space drag moves the window';
    return {
        id: windowRowId(handle, 'new anchor', gesture),
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, float, group } = reassignedWindow(handle);
            return {
                dockview,
                group,
                fire: () => {
                    fireEvent.pointerDown(moveHandle(float, handle), {
                        pointerId: 1,
                    });
                    dragPointer();
                },
                acted: () => windowMoving(float),
            };
        },
        veto: 'blocks',
        ...WINDOW_GESTURE,
    };
}

/** The new anchor's tab bar redocks with Shift, as the first anchor's did. */
const reassignedHeaderSpaceRedockRow: Row = {
    id: windowRowId(
        'tabbar',
        'new anchor',
        'header space shift+dragstart redocks'
    ),
    event: 'dragstart',
    setup(): Scene {
        const { dockview, group } = reassignedWindow('tabbar');
        let dragged: DockviewGroupPanel | undefined;
        dockview.onWillDragGroup((e) => {
            dragged = e.group;
        });
        return {
            dockview,
            group,
            fire: () => {
                shiftDragStart(voidContainerOf(group), true);
                fireEvent.dragEnd(voidContainerOf(group));
            },
            acted: () => dragged === group,
        };
    },
    veto: 'blocks',
    ...WINDOW_GESTURE,
};

const titleBarActivatesAnchorRow: Row = {
    id: windowRowId(
        'titlebar',
        'member',
        'title bar pointerdown activates the anchor'
    ),
    event: 'pointerdown',
    setup(): Scene {
        const { dockview, float, anchor, group } = floatingWindow(
            'titlebar',
            'member'
        );
        dockview.doSetGroupActive(group);
        return {
            dockview,
            group,
            fire: () => fireEvent.pointerDown(moveHandle(float, 'titlebar')),
            acted: () => dockview.activeGroup === anchor,
        };
    },
    veto: 'blocks',
    ...WINDOW_GESTURE,
};

/**
 * The floating rows again inside a window of two groups, for each
 * `floatingGroupDragHandle` and each group's role in the window.
 */
const FLOATING_WINDOW_ROWS: Row[] = [
    ...WINDOW_CASES.flatMap(([handle, role]) => [
        headerSpaceActivatesRow(handle, role),
        headerSpaceRedockRow(handle, role),
        contentShiftDragRow(handle, role),
        contentRaisesRow(handle, role),
    ]),
    windowMoveRow('titlebar'),
    windowMoveRow('tabbar'),
    reassignedWindowMoveRow('titlebar'),
    reassignedWindowMoveRow('tabbar'),
    reassignedHeaderSpaceRedockRow,
    titleBarActivatesAnchorRow,
];

const ROWS: Row[] = [
    {
        id: 'tab strip arrow keys',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            return {
                dockview,
                group,
                fire: (init) =>
                    fireEvent.keyDown(tab(dockview, 'p1'), {
                        key: 'ArrowRight',
                        ...init,
                    }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(tab(dockview, 'p1')), {
                        key: 'ArrowRight',
                    }),
                acted: () => document.activeElement === tab(dockview, 'p2'),
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab reorder keys',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            const keys = { key: 'ArrowRight', altKey: true, shiftKey: true };
            return {
                dockview,
                group,
                fire: (init) =>
                    fireEvent.keyDown(tab(dockview, 'p1'), {
                        ...keys,
                        ...init,
                    }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(tab(dockview, 'p1')), keys),
                acted: () => group.panels[0].id === 'p2',
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    ...(['tab', 'content', 'always content'] as const).map(
        (from): Row => ({
            id: `keyboard resize from ${from}`,
            event: 'keydown',
            setup(): Scene {
                const { dockview, g1 } = twoGroups();
                const panel = present(g1.activePanel);
                if (from === 'always content') {
                    panel.api.setRenderer('always');
                }
                const element =
                    from === 'tab'
                        ? tab(dockview, 'p1')
                        : present(
                              panel.view.content.element.closest<HTMLElement>(
                                  '.dv-content-container, .dv-render-overlay'
                              )
                          );
                const keys = { key: 'R', altKey: true, shiftKey: true };
                return {
                    dockview,
                    group: g1,
                    fire: (init) =>
                        fireEvent.keyDown(element, { ...keys, ...init }),
                    fireFromEditable: () =>
                        fireEvent.keyDown(textField(element), keys),
                    acted: () =>
                        g1.element.classList.contains('dv-group-resizing'),
                };
            },
            veto: 'blocks',
            editable: 'blocks',
            locked: NOT_CLOSE,
            options: NOT_CLOSE_OPTION,
        })
    ),
    {
        id: 'floating window keys',
        event: 'keydown',
        setup(): Scene {
            const { cut, content } = overlay();
            let moved = false;
            cut.onDidChangeByKey(() => {
                moved = true;
            });
            return {
                fire: (init) =>
                    fireEvent.keyDown(cut.element, {
                        key: 'ArrowRight',
                        ...init,
                    }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(content), {
                        key: 'ArrowRight',
                    }),
                acted: () => moved,
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab close keys',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            return {
                dockview,
                group,
                fire: (init) =>
                    fireEvent.keyDown(tab(dockview, 'p2'), {
                        key: 'Delete',
                        ...init,
                    }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(tab(dockview, 'p2')), {
                        key: 'Delete',
                    }),
                acted: () => !dockview.getGroupPanel('p2'),
            };
        },
        veto: 'blocks',
        vetoTarget: closingTab,
        editable: 'blocks',
        locked: 'blocks',
        options: {
            defaults: { tabCloseGestures: undefined },
            variants: [
                {
                    name: 'keys: false',
                    options: { tabCloseGestures: { keys: false } },
                    expect: 'blocks',
                },
                {
                    name: "keys: ['ctrl+w'], Delete",
                    options: { tabCloseGestures: { keys: ['ctrl+w'] } },
                    expect: 'blocks',
                },
                {
                    name: "keys: ['ctrl+w'], Ctrl+W",
                    options: { tabCloseGestures: { keys: ['ctrl+w'] } },
                    init: { key: 'w', ctrlKey: true },
                    expect: 'acts',
                },
            ],
        },
    },
    {
        id: 'tab middle-click close',
        event: 'auxclick',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            return {
                dockview,
                group,
                fire: (init) => middleClick(tab(dockview, 'p2'), init),
                acted: () => !dockview.getGroupPanel('p2'),
            };
        },
        veto: 'blocks',
        vetoTarget: closingTab,
        editable: NOT_KEYBOARD,
        locked: 'blocks',
        options: {
            defaults: { tabCloseGestures: undefined },
            variants: [
                {
                    name: 'middleClick: false',
                    options: { tabCloseGestures: { middleClick: false } },
                    expect: 'blocks',
                },
            ],
        },
    },
    {
        id: 'tab middle-button mousedown',
        event: 'mousedown',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            let prevented = false;
            return {
                dockview,
                group,
                fire: () => {
                    prevented = !fireEvent.mouseDown(tab(dockview, 'p2'), {
                        button: 1,
                    });
                },
                acted: () => prevented,
            };
        },
        veto: {
            na: 'its only action is preventDefault(), which a prevented event already has',
        },
        editable: NOT_KEYBOARD,
        locked: 'blocks',
        options: {
            defaults: { tabCloseGestures: undefined },
            variants: [
                {
                    name: 'middleClick: false',
                    options: { tabCloseGestures: { middleClick: false } },
                    expect: 'blocks',
                },
            ],
        },
    },
    {
        id: 'tab context menu',
        event: 'contextmenu',
        setup(): Scene {
            const { dockview, group } = twoTabs(TAB_MENU);
            return {
                dockview,
                group,
                fire: () => fireEvent.contextMenu(tab(dockview, 'p1')),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab Shift+F10 menu',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = twoTabs(TAB_MENU);
            const element = tab(dockview, 'p1');
            const key = { key: 'F10', shiftKey: true };
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(element, key),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(element), key),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab group chip keys',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group, tabGroup } = tabGroupScene();
            const chip = present(
                group.element.querySelector<HTMLElement>('.dv-tab-group-chip')
            );
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(chip, { key: 'Enter' }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(chip), { key: 'Enter' }),
                acted: () => tabGroup.collapsed,
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab group chip Shift+F10 menu',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = tabGroupScene({
                getTabGroupChipContextMenuItems: () => ['collapse'],
            });
            const element = present(
                group.element.querySelector<HTMLElement>('.dv-tab-group-chip')
            );
            const key = { key: 'F10', shiftKey: true };
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(element, key),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(element), key),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'context menu keys',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = twoTabs(TAB_MENU);
            fireEvent.contextMenu(tab(dockview, 'p1'));
            const menu = present(
                document.querySelector<HTMLElement>('.dv-context-menu')
            );
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(menu, { key: 'Escape' }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(menu), { key: 'Escape' }),
                acted: () => !menuOpen(),
            };
        },
        veto: 'blocks',
        editable: {
            byDesign: 'Escape in a text field in the menu closes the menu',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab touch long-press menu',
        event: 'pointerdown',
        vetoEvent: 'contextmenu',
        setup(): Scene {
            useFakeTimers();
            const { dockview, group } = twoTabs(TAB_MENU);
            return {
                dockview,
                group,
                fire: () => touchLongPress(tab(dockview, 'p1')),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        otherVetoes: [LONG_PRESS_POINTERDOWN],
        editable: NOT_KEYBOARD,
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab pointerdown activates',
        event: 'pointerdown',
        setup(): Scene {
            // the pointer backend activates synchronously
            const { dockview, group } = twoTabs({ dndStrategy: 'pointer' });
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.pointerDown(tab(dockview, 'p2'), { button: 0 }),
                acted: () => group.activePanel?.id === 'p2',
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab shift+pointerdown floats',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            return {
                dockview,
                group,
                fire: () => {
                    fireEvent.pointerDown(tab(dockview, 'p2'), {
                        button: 0,
                        shiftKey: true,
                    });
                    endPointer();
                },
                acted: () => dockview.floatingGroups.length > 0,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab strip pointerdown activates the group',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, g2 } = twoGroups();
            return {
                dockview,
                group: g2,
                fire: () =>
                    fireEvent.pointerDown(tab(dockview, 'p2'), { button: 0 }),
                acted: () => dockview.activeGroup === g2,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'edge group tab click',
        event: 'click',
        setup(): Scene {
            const dockview = mount();
            dockview.addEdgeGroup('left', { id: 'edge' });
            dockview.addPanel({ id: 'p1', component: 'default' });
            dockview.addPanel({
                id: 'p2',
                component: 'default',
                position: { referenceGroup: 'edge' },
            });
            const group = present(dockview.getGroupPanel('p2')).group;
            const initial = group.api.isCollapsed();
            return {
                dockview,
                group,
                fire: () => fireEvent.click(tab(dockview, 'p2')),
                acted: () => group.api.isCollapsed() !== initial,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'header space pointerdown activates',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, g2 } = twoGroups();
            return {
                dockview,
                group: g2,
                fire: () =>
                    fireEvent.pointerDown(
                        present(
                            g2.element.querySelector<HTMLElement>(
                                '.dv-void-container'
                            )
                        )
                    ),
                acted: () => dockview.activeGroup === g2,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'header space shift+pointerdown floats',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, g2 } = twoGroups();
            return {
                dockview,
                group: g2,
                fire: () => {
                    fireEvent.pointerDown(
                        present(
                            g2.element.querySelector<HTMLElement>(
                                '.dv-void-container'
                            )
                        ),
                        { shiftKey: true }
                    );
                    endPointer();
                },
                acted: () => dockview.floatingGroups.length > 0,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'floating title bar pointerdown activates',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, g1 } = twoGroups();
            const p2 = present(dockview.getGroupPanel('p2'));
            dockview.addFloatingGroup(p2.group);
            const floating = p2.group;
            dockview.doSetGroupActive(g1);
            return {
                dockview,
                group: floating,
                fire: () =>
                    fireEvent.pointerDown(
                        present(
                            document.querySelector<HTMLElement>(
                                '.dv-floating-titlebar'
                            )
                        )
                    ),
                acted: () => dockview.activeGroup === floating,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'watermark pointerdown activates',
        event: 'pointerdown',
        setup(): Scene {
            const dockview = mount();
            const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
            const empty = dockview.addGroup({
                referencePanel: 'p1',
                direction: 'right',
            });
            dockview.doSetGroupActive(p1.group);
            return {
                dockview,
                group: empty,
                fire: () =>
                    fireEvent.pointerDown(
                        present(
                            empty.element.querySelector<HTMLElement>(
                                '.dv-watermark'
                            )
                        )
                    ),
                acted: () => dockview.activeGroup === empty,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab overflow button click',
        event: 'click',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            const trigger = overflowButton(group, ['p2']);
            return {
                dockview,
                group,
                fire: () => fireEvent.click(trigger),
                acted: overflowOpen,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab overflow list keys',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            fireEvent.click(overflowButton(group, ['p2']));
            const list = present(
                document.querySelector<HTMLElement>('[role="listbox"]')
            );
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(list, { key: 'Escape' }),
                acted: () => !overflowOpen(),
            };
        },
        veto: 'blocks',
        editable: 'n/a: its own search field drives the list',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab overflow group header click',
        event: 'click',
        setup(): Scene {
            const { dockview, group, tabGroup } = tabGroupScene();
            tabGroup.collapse();
            fireEvent.click(overflowButton(group, ['p1', 'p2'], [tabGroup.id]));
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.click(
                        present(
                            document.querySelector<HTMLElement>(
                                '.dv-tabs-overflow-group-header'
                            )
                        )
                    ),
                acted: () => !tabGroup.collapsed,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab overflow row click',
        event: 'click',
        setup(): Scene {
            // jsdom has no scrollIntoView
            Element.prototype.scrollIntoView = () => {};
            cleanups.push(() => {
                delete (Element.prototype as Partial<Element>).scrollIntoView;
            });
            const { dockview, group } = twoTabs();
            const trigger = overflowButton(group, ['p2']);
            fireEvent.click(trigger);
            return {
                dockview,
                group,
                fire: () => {
                    fireEvent.click(
                        present(
                            document.querySelector<HTMLElement>(
                                '.dv-tabs-overflow-container .dv-tab'
                            )
                        )
                    );
                },
                acted: () => group.activePanel?.id === 'p2',
                pinnedOutcome: () =>
                    !overflowOpen() && group.activePanel?.id !== 'p2',
            };
        },
        veto: {
            byDesign:
                'a prevented row click closes the menu without activating the panel (tabs.mdx)',
        },
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab close button click',
        event: 'click',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.click(
                        present(
                            tab(dockview, 'p2').querySelector<HTMLElement>(
                                '.dv-default-tab-action'
                            )
                        )
                    ),
                acted: () => !dockview.getGroupPanel('p2'),
            };
        },
        veto: 'blocks',
        vetoTarget: closingTab,
        editable: NOT_KEYBOARD,
        locked: {
            byDesign: 'the close button is an explicit control (tabs.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab group chip click',
        event: 'click',
        setup(): Scene {
            const { dockview, group, tabGroup } = tabGroupScene();
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.click(
                        present(
                            group.element.querySelector<HTMLElement>(
                                '.dv-tab-group-chip'
                            )
                        )
                    ),
                acted: () => tabGroup.collapsed,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab group chip context menu',
        event: 'contextmenu',
        setup(): Scene {
            const { dockview, group } = tabGroupScene({
                getTabGroupChipContextMenuItems: () => ['collapse'],
            });
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.contextMenu(
                        present(
                            group.element.querySelector<HTMLElement>(
                                '.dv-tab-group-chip'
                            )
                        )
                    ),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'custom tab group chip context menu',
        event: 'contextmenu',
        setup(): Scene {
            const { dockview, group } = tabGroupScene({
                getTabGroupChipContextMenuItems: () => ['collapse'],
                createTabGroupChipComponent: () => {
                    const element = document.createElement('div');
                    element.className = 'custom-chip';
                    return { element, init: () => {}, dispose: () => {} };
                },
            });
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.contextMenu(
                        present(
                            group.element.querySelector<HTMLElement>(
                                '.custom-chip'
                            )
                        )
                    ),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab group chip touch long-press menu',
        event: 'pointerdown',
        vetoEvent: 'contextmenu',
        setup(): Scene {
            useFakeTimers();
            const { dockview, group } = tabGroupScene({
                getTabGroupChipContextMenuItems: () => ['collapse'],
            });
            return {
                dockview,
                group,
                fire: () =>
                    touchLongPress(
                        present(
                            group.element.querySelector<HTMLElement>(
                                '.dv-tab-group-chip'
                            )
                        )
                    ),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        otherVetoes: [LONG_PRESS_POINTERDOWN],
        editable: NOT_KEYBOARD,
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'custom tab group chip touch long-press menu',
        event: 'pointerdown',
        vetoEvent: 'contextmenu',
        setup(): Scene {
            useFakeTimers();
            const { dockview, group } = tabGroupScene({
                getTabGroupChipContextMenuItems: () => ['collapse'],
                createTabGroupChipComponent: () => {
                    const element = document.createElement('div');
                    element.className = 'custom-chip';
                    return { element, init: () => {}, dispose: () => {} };
                },
            });
            return {
                dockview,
                group,
                fire: () =>
                    touchLongPress(
                        present(
                            group.element.querySelector<HTMLElement>(
                                '.custom-chip'
                            )
                        )
                    ),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        otherVetoes: [LONG_PRESS_POINTERDOWN],
        editable: NOT_KEYBOARD,
        locked: {
            byDesign:
                'the context menu is an explicit control (tabs.mdx, locked.mdx)',
        },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'paneview header click',
        event: 'click',
        setup(): Scene {
            const header = new DefaultHeader();
            let expanded = true;
            header.init(
                fromPartial({
                    title: 't',
                    api: fromPartial({
                        get isExpanded() {
                            return expanded;
                        },
                        setExpanded: (value: boolean) => {
                            expanded = value;
                        },
                        onDidExpansionChange: () => ({ dispose: () => {} }),
                    }),
                })
            );
            document.body.appendChild(header.element);
            cleanups.push(() => header.element.remove());
            return {
                fire: () => fireEvent.click(header.element),
                acted: () => !expanded,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: { na: 'paneview has no locking' },
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'sash drag',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, g1 } = twoGroups();
            const start = g1.api.width;
            return {
                dockview,
                group: g1,
                fire: () => sashDrag(sash(dockview)),
                acted: () => g1.api.width !== start,
            };
        },
        veto: {
            open: 'a prevented pointerdown still starts a resize; sashes are not in the documented list',
        },
        editable: NOT_KEYBOARD,
        // the listener does not check: the sash takes no pointer events
        locked: 'blocks',
        locks: ['layout'],
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'sash double-click',
        event: 'dblclick',
        setup(): Scene {
            const { dockview, g1 } = twoGroups();
            g1.api.setSize({ width: 300 });
            const start = g1.api.width;
            return {
                dockview,
                group: g1,
                fire: () => fireEvent.dblClick(sash(dockview)),
                acted: () => g1.api.width !== start,
            };
        },
        veto: {
            byDesign:
                "a double-click or double tap on a sash evens the groups whatever the event's default (sizing.mdx)",
        },
        editable: NOT_KEYBOARD,
        locked: 'blocks',
        locks: ['layout'],
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'sash touch double tap',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, g1 } = twoGroups();
            g1.api.setSize({ width: 300 });
            const start = g1.api.width;
            return {
                dockview,
                group: g1,
                fire: () => {
                    const el = sash(dockview);
                    for (let i = 0; i < 2; i++) {
                        fireEvent.pointerDown(el, {
                            pointerId: 1,
                            pointerType: 'touch',
                            button: 0,
                            clientX: 300,
                        });
                        fireEvent.pointerUp(el.ownerDocument, {
                            pointerId: 1,
                            pointerType: 'touch',
                            clientX: 300,
                        });
                    }
                },
                acted: () => g1.api.width !== start,
            };
        },
        veto: {
            byDesign:
                "a double-click or double tap on a sash evens the groups whatever the event's default (sizing.mdx)",
        },
        editable: NOT_KEYBOARD,
        locked: 'blocks',
        locks: ['layout'],
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'sash right-click menu',
        event: 'contextmenu',
        setup(): Scene {
            const { dockview, g1 } = twoGroups({ sashContextMenu: true });
            return {
                dockview,
                group: g1,
                fire: () => fireEvent.contextMenu(sash(dockview)),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: 'blocks',
        locks: ['layout'],
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'sash touch long-press menu',
        event: 'pointerdown',
        vetoEvent: 'contextmenu',
        setup(): Scene {
            useFakeTimers();
            const { dockview, g1 } = twoGroups({ sashContextMenu: true });
            return {
                dockview,
                group: g1,
                fire: () => touchLongPress(sash(dockview)),
                acted: menuOpen,
            };
        },
        veto: 'blocks',
        otherVetoes: [LONG_PRESS_POINTERDOWN],
        editable: NOT_KEYBOARD,
        locked: 'blocks',
        locks: ['layout'],
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'sash drag Escape cancels',
        event: 'keydown',
        setup(): Scene {
            useFakeTimers();
            const { dockview, g1 } = twoGroups();
            const start = g1.api.width;
            let moved = false;
            return {
                dockview,
                group: g1,
                fire: () =>
                    sashDrag(sash(dockview), () => {
                        // the drag applies its moves on the next frame
                        jest.advanceTimersByTime(16);
                        moved = g1.api.width !== start;
                        fireEvent.keyDown(document, { key: 'Escape' });
                    }),
                acted: () => moved && g1.api.width === start,
            };
        },
        veto: {
            open: 'Escape cancels the drag even when prevented, so a drag can always be undone',
        },
        editable: {
            na: 'listens only during a sash drag, which the pointer holds',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'floating group drag',
        event: 'pointerdown',
        setup(): Scene {
            const { cut, header } = overlay();
            return {
                fire: () => {
                    fireEvent.pointerDown(header, { pointerId: 1 });
                    dragPointer();
                },
                acted: () =>
                    cut.element.classList.contains(
                        'dv-resize-container-dragging'
                    ),
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'floating group shift+drag on content',
        event: 'pointerdown',
        setup(): Scene {
            const { cut, content } = overlay();
            return {
                fire: () => {
                    fireEvent.pointerDown(content, {
                        pointerId: 1,
                        shiftKey: true,
                    });
                    dragPointer();
                },
                acted: () =>
                    cut.element.classList.contains(
                        'dv-resize-container-dragging'
                    ),
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'floating group resize handle',
        event: 'pointerdown',
        setup(): Scene {
            const dockview = mount();
            dockview.addPanel({ id: 'p1', component: 'default' });
            const p2 = dockview.addPanel({
                id: 'p2',
                component: 'default',
                floating: true,
            });
            const floating = present(dockview.floatingGroups[0]);
            let changes = 0;
            floating.overlay.onDidChange(() => changes++);
            return {
                dockview,
                group: p2.group,
                fire: () => {
                    fireEvent.pointerDown(
                        present(
                            floating.overlay.element.querySelector<HTMLElement>(
                                '.dv-resize-handle-right'
                            )
                        ),
                        { pointerId: 1 }
                    );
                    dragPointer();
                    endPointer();
                },
                acted: () => changes > 0,
            };
        },
        veto: {
            open: 'a prevented pointerdown still starts a resize, like a sash',
        },
        editable: NOT_KEYBOARD,
        locked: {
            byDesign:
                "a locked layout stops the handles between groups; a floating window's outer edges still resize it (locked.mdx)",
        },
        locks: ['layout'],
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'floating group pointerdown raises it',
        event: 'pointerdown',
        setup(): Scene {
            const below = overlay();
            const above = overlay();
            const level = (o: Overlay) =>
                Number(o.element.getAttribute('data-dv-overlay-level'));
            return {
                fire: () => fireEvent.pointerDown(below.content),
                acted: () => level(below.cut) > level(above.cut),
            };
        },
        veto: FLOAT_RAISE_OPEN,
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'custom scrollbar wheel',
        event: 'wheel',
        setup(): Scene {
            const scrollbar = new Scrollbar(document.createElement('div'));
            document.body.appendChild(scrollbar.element);
            cleanups.push(() => {
                scrollbar.dispose();
                scrollbar.element.remove();
            });
            const offset = () =>
                (scrollbar as unknown as { _scrollOffset: number })
                    ._scrollOffset;
            return {
                fire: () => fireEvent.wheel(scrollbar.element, { deltaY: 10 }),
                acted: () => offset() !== 0,
            };
        },
        veto: {
            open: 'scrolls on a prevented wheel event; wheel is not in the documented list',
        },
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'custom scrollbar thumb drag',
        event: 'pointerdown',
        setup(): Scene {
            const scrollbar = new Scrollbar(document.createElement('div'));
            document.body.appendChild(scrollbar.element);
            cleanups.push(() => {
                scrollbar.dispose();
                scrollbar.element.remove();
            });
            let dragging = false;
            return {
                fire: () => {
                    fireEvent.pointerDown(
                        present(
                            scrollbar.element.querySelector<HTMLElement>(
                                '.dv-scrollbar'
                            )
                        )
                    );
                    dragging = scrollbar.element.classList.contains(
                        'dv-scrollable-scrolling'
                    );
                    // ends the drag, so it leaves no document listeners
                    fireEvent.pointerUp(document);
                },
                acted: () => dragging,
            };
        },
        veto: {
            open: 'a prevented pointerdown still starts a thumb drag, like a sash',
        },
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab strip wheel',
        event: 'wheel',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            const list = present(
                group.element.querySelector<HTMLElement>('.dv-tabs-container')
            );
            let scrollLeft = 0;
            Object.defineProperties(list, {
                scrollWidth: { value: 1000 },
                clientWidth: { value: 100 },
                scrollLeft: {
                    get: () => scrollLeft,
                    set: (v: number) => {
                        scrollLeft = v;
                    },
                },
            });
            return {
                dockview,
                group,
                fire: () => fireEvent.wheel(list, { deltaY: 50 }),
                acted: () => scrollLeft !== 0,
            };
        },
        veto: {
            open: 'scrolls the strip on a prevented wheel event; wheel is not in the documented list',
        },
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'popover Escape closes',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group } = twoTabs(TAB_MENU);
            fireEvent.contextMenu(tab(dockview, 'p1'));
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(document, { key: 'Escape' }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(document.body), {
                        key: 'Escape',
                    }),
                acted: () => !menuOpen(),
            };
        },
        veto: 'blocks',
        editable: {
            byDesign:
                'popovers hold text fields of their own (tab group rename, overflow search) that close on Escape',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'popover outside pointerdown closes',
        event: 'pointerdown',
        setup(): Scene {
            const now = jest.spyOn(Date, 'now').mockReturnValue(0);
            cleanups.push(() => now.mockRestore());
            const { dockview, group } = twoTabs(TAB_MENU);
            fireEvent.contextMenu(tab(dockview, 'p1'));
            if (!menuOpen()) {
                throw new Error('expected the menu to open');
            }
            // past the grace period after opening
            now.mockReturnValue(1000);
            return {
                dockview,
                group,
                fire: () => fireEvent.pointerDown(document.body),
                acted: () => !menuOpen(),
            };
        },
        veto: {
            byDesign:
                'editors, canvases and drag libraries prevent pointerdown to keep focus, and a press into them still closes the popover (tabs.mdx)',
        },
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'context menu item click',
        event: 'click',
        setup(): Scene {
            let ran = false;
            const { dockview, group } = twoTabs({
                getTabContextMenuItems: () => [
                    {
                        label: 'Item',
                        action: () => {
                            ran = true;
                        },
                    },
                ],
            });
            const item = () =>
                document.querySelector<HTMLElement>('.dv-context-menu-item');
            return {
                dockview,
                group,
                // a click on an item closes the menu, so open it for each click
                fire: () => {
                    if (!item()) {
                        fireEvent.contextMenu(tab(dockview, 'p1'));
                    }
                    fireEvent.click(present(item()));
                },
                acted: () => ran,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab group colour swatch click',
        event: 'click',
        setup(): Scene {
            const { dockview, group, tabGroup } = tabGroupScene({
                getTabGroupChipContextMenuItems: () => ['colorPicker'],
            });
            fireEvent.contextMenu(
                present(
                    group.element.querySelector<HTMLElement>(
                        '.dv-tab-group-chip'
                    )
                )
            );
            const initial = tabGroup.color;
            return {
                dockview,
                group,
                fire: () => {
                    const swatches = document.querySelectorAll<HTMLElement>(
                        '.dv-context-menu-color-swatch'
                    );
                    fireEvent.click(present(swatches.item(1)));
                },
                acted: () => tabGroup.color !== initial,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab HTML5 dragstart',
        event: 'dragstart',
        setup(): Scene {
            const { dockview, group } = twoTabs();
            let started = false;
            dockview.onWillDragPanel(() => {
                started = true;
            });
            return {
                dockview,
                group,
                fire: () => {
                    fireEvent.dragStart(tab(dockview, 'p2'));
                    fireEvent.dragEnd(tab(dockview, 'p2'));
                },
                acted: () => started,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'tab pointer drag',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, group } = twoTabs({ dndStrategy: 'pointer' });
            let started = false;
            dockview.onWillDragPanel(() => {
                started = true;
            });
            return {
                dockview,
                group,
                fire: () => {
                    fireEvent.pointerDown(tab(dockview, 'p2'), {
                        pointerId: 1,
                        pointerType: 'mouse',
                        button: 0,
                        clientX: 0,
                        clientY: 0,
                    });
                    fireEvent.pointerMove(window, {
                        pointerId: 1,
                        pointerType: 'mouse',
                        clientX: 50,
                        clientY: 50,
                    });
                    endPointer();
                },
                acted: () => started,
            };
        },
        veto: {
            open: 'a prevented pointerdown still arms the drag (the close button prevents it only to keep focus, see longPress.ts); onWillDragPanel is the documented veto',
        },
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    ...FLOATING_WINDOW_ROWS,
];

const DND = out(
    'drag and drop plumbing: drops are vetoed through onWillDrop and onWillShowOverlay, drags through onWillDragPanel and onWillDragGroup (events.mdx)'
);
const IN_GESTURE = out(
    'listens only while a gesture an inventoried row started is in progress'
);

/**
 * Every input event name and input helper call in core's source, by file and
 * event or helper.
 */
const NOT_A_LISTENER = out('not a listener');
const KEEPS_FOCUS = out('only calls preventDefault() to keep focus');
const FOCUS_TRACKING = out('focus tracking; focus events cannot be cancelled');
const STOPS_PROPAGATION = out('only stops propagation');
const FOCUS_OUT = out(
    'focus-out dismissal; the createDismissableLayer( call sites that turn it on carry its rows'
);
const FORWARDS = out('forwards the event to the app');
const SASHES = [
    'sash drag',
    'sash double-click',
    'sash touch double tap',
    'sash drag Escape cancels',
];
const SAME_DRAG_SOURCE = out(
    "the backend drag source the 'tab HTML5 dragstart' and 'tab pointer drag' rows cover; drags are vetoed through onWillDragPanel and onWillDragGroup (events.mdx)"
);
const SHIFT_MARKER = out(
    'marks the event so the float move and the HTML5 drag do not both run; no action of its own'
);
const REDOCK_MIRROR = out(
    'drops the pending touch redock once the float starts moving; no action of its own'
);

/** The ids of the floating window rows whose gesture ends with `suffix`. */
function windowRowIds(suffix: string): string[] {
    return FLOATING_WINDOW_ROWS.map((row) => row.id).filter((id) =>
        id.endsWith(suffix)
    );
}

const INVENTORY: Inventory = {
    'dockview/components/titlebar/tabs.ts': {
        keydown: [
            [
                'tab strip arrow keys',
                'tab reorder keys',
                'keyboard resize from tab',
                'tab close keys',
                'tab Shift+F10 menu',
            ],
            out('the same handler, on the pinned row'),
        ],
        pointerdown: ['tab strip pointerdown activates the group'],
        wheel: ['tab strip wheel'],
        'new Scrollbar(': [
            ['custom scrollbar wheel', 'custom scrollbar thumb drag'],
        ],
        '.createDropForwarder(': [DND, DND],
        dragover: [DND, DND],
        drop: [DND, DND],
        dragleave: [DND],
        dragend: [DND],
    },
    'dockview/components/tab/tab.ts': {
        auxclick: ['tab middle-click close'],
        mousedown: ['tab middle-button mousedown'],
        contextmenu: ['tab context menu'],
        pointerdown: [
            ['tab pointerdown activates', 'tab shift+pointerdown floats'],
        ],
        click: ['edge group tab click'],
        dragend: [DND],
        'new LongPressDetector(': ['tab touch long-press menu'],
        '.createDragSource(': ['tab HTML5 dragstart', 'tab pointer drag'],
        '.createDropTarget(': [DND, DND],
    },
    'dockview/components/tab/defaultTab.ts': {
        click: ['tab close button click'],
        pointerdown: [KEEPS_FOCUS],
    },
    'dnd/pointer/longPress.ts': {
        pointerdown: ['tab touch long-press menu'],
        contextmenu: [
            'tab touch long-press menu',
            IN_GESTURE,
            out('swallows the duplicate menu after a long-press'),
        ],
        click: [out('swallows the release click after a long-press')],
        pointermove: [IN_GESTURE],
        pointerup: [IN_GESTURE],
        pointercancel: [IN_GESTURE],
    },
    'dockview/components/titlebar/voidContainer.ts': {
        pointerdown: [
            [
                'header space pointerdown activates',
                ...windowRowIds('header space pointerdown activates'),
            ],
            SHIFT_MARKER,
        ],
        'new GroupDragSource(': [windowRowIds('dragstart redocks')],
        '.createDropTarget(': [DND, DND],
    },
    'dockview/components/titlebar/tabsContainer.ts': {
        pointerdown: ['header space shift+pointerdown floats', KEEPS_FOCUS],
        click: [
            'tab overflow button click',
            'tab overflow group header click',
            'tab overflow row click',
        ],
        dragleave: [DND, DND],
    },
    'dockview/components/titlebar/overflowListbox.ts': {
        keydown: ['tab overflow list keys'],
    },
    'dockview/components/titlebar/floatingTitleBar.ts': {
        pointerdown: [
            [
                'floating title bar pointerdown activates',
                ...windowRowIds('title bar pointerdown activates the anchor'),
            ],
            SHIFT_MARKER,
        ],
        'new GroupDragSource(': [SAME_DRAG_SOURCE],
    },
    'dockview/dockviewGroupPanelModel.ts': {
        keydown: ['keyboard resize from content'],
        pointerdown: ['watermark pointerdown activates'],
    },
    'dockview/components/titlebar/tabGroupChip.ts': {
        click: ['tab group chip click'],
        contextmenu: ['tab group chip context menu'],
        keydown: [['tab group chip keys', 'tab group chip Shift+F10 menu']],
        'new LongPressDetector(': ['tab group chip touch long-press menu'],
    },
    'dockview/components/titlebar/tabGroups.ts': {
        contextmenu: [
            'custom tab group chip context menu',
            out(
                'cancels a pending drag under any menu, a host menu included, as the tab does (respectPreventDefault.spec.ts)'
            ),
        ],
        dragend: [DND],
        'new LongPressDetector(': [
            'custom tab group chip touch long-press menu',
        ],
        '.createDragSource(': [SAME_DRAG_SOURCE, SAME_DRAG_SOURCE],
        '.createDropTarget(': [DND, DND],
    },
    'dockview/components/titlebar/groupDragSource.ts': {
        pointerdown: [REDOCK_MIRROR],
        '.createDragSource(': [SAME_DRAG_SOURCE, SAME_DRAG_SOURCE],
    },
    'paneview/draggablePaneviewPanel.ts': {
        '.createDragSource(': [SAME_DRAG_SOURCE, SAME_DRAG_SOURCE],
        '.createDropTarget(': [DND, DND],
    },
    'dockview/keyboardResizeService.ts': {
        blur: [IN_GESTURE],
        keydown: [IN_GESTURE],
    },
    'dockview/components/panel/content.ts': {
        '.createDropTarget(': [DND],
        'new Droptarget(': [DND],
        'trackFocus(': [FOCUS_TRACKING],
    },
    'gridview/basePanelView.ts': {
        'trackFocus(': [FOCUS_TRACKING],
    },
    'gridview/branchNode.ts': {
        'new Splitview(': [SASHES, SASHES],
    },
    'paneview/paneview.ts': {
        'new Splitview(': [SASHES],
    },
    'splitview/splitviewComponent.ts': {
        'new Splitview(': [SASHES, SASHES],
    },
    'dockview/dockviewShell.ts': {
        'new Splitview(': [SASHES, SASHES],
    },
    'dockview/components/popupService.ts': {
        'createDismissableLayer(': [
            ['popover Escape closes', 'popover outside pointerdown closes'],
        ],
    },
    'dnd/droptarget.ts': {
        'new DragAndDropObserver(': [DND],
    },
    'overlay/overlayRenderContainer.ts': {
        focus: [out('only draws the focus ring')],
        blur: [out('only draws the focus ring')],
        keydown: ['keyboard resize from always content'],
        'new DragAndDropObserver(': [DND],
    },
    'paneview/defaultPaneviewHeader.ts': {
        click: ['paneview header click'],
    },
    'splitview/splitview.ts': {
        pointerdown: [['sash drag', 'sash touch double tap']],
        dblclick: ['sash double-click'],
        keydown: ['sash drag Escape cancels'],
        pointermove: [IN_GESTURE],
        pointerup: [IN_GESTURE],
        pointercancel: [IN_GESTURE],
        contextmenu: [IN_GESTURE, 'sash right-click menu'],
        'disableTextSelection(': [IN_GESTURE],
        'new LongPressDetector(': ['sash touch long-press menu'],
    },
    'overlay/overlay.ts': {
        focus: [FOCUS_TRACKING],
        keydown: ['floating window keys'],
        pointerdown: [
            'floating group drag',
            'floating group shift+drag on content',
            'floating group resize handle',
            'floating group pointerdown raises it',
        ],
        pointermove: [IN_GESTURE, IN_GESTURE],
        pointerup: [IN_GESTURE, IN_GESTURE],
        pointercancel: [IN_GESTURE, IN_GESTURE],
    },
    'scrollbar.ts': {
        wheel: ['custom scrollbar wheel'],
        pointerdown: ['custom scrollbar thumb drag'],
        pointermove: [IN_GESTURE],
        pointerup: [IN_GESTURE],
        pointercancel: [IN_GESTURE],
    },
    'dismissableLayer.ts': {
        keydown: ['popover Escape closes'],
        pointerdown: ['popover outside pointerdown closes'],
        focusin: [FOCUS_OUT, FOCUS_OUT],
    },
    'dockview/components/contextMenu/contextMenuItems.ts': {
        click: [
            'context menu item click',
            'tab group colour swatch click',
            STOPS_PROPAGATION,
        ],
        input: [out("typing in dockview's own field"), NOT_A_LISTENER],
    },
    'dockview/components/contextMenu/contextMenuKeyboard.ts': {
        keydown: ['context menu keys'],
        contextmenu: [
            out(
                "only drops the browser's own menu for the key that opened this one (contextMenu.spec.ts)"
            ),
        ],
        input: [NOT_A_LISTENER, NOT_A_LISTENER, NOT_A_LISTENER],
    },
    'dockview/components/contextMenu/contextMenuKey.ts': {
        contextmenu: [NOT_A_LISTENER],
    },
    'dnd/backend.ts': {
        dragstart: ['tab HTML5 dragstart'],
        dragend: [DND],
        'new PointerDragSource(': ['tab pointer drag'],
        'new Html5DropForwarder(': [DND],
        'new PointerDropForwarder(': [DND],
        'new Droptarget(': [DND],
    },
    'dnd/pointer/pointerDragSource.ts': {
        pointerdown: ['tab pointer drag'],
        pointermove: [IN_GESTURE],
        pointerup: [IN_GESTURE],
        pointercancel: [IN_GESTURE],
        'disableTextSelection(': [IN_GESTURE],
    },
    'dnd/pointer/pointerDragController.ts': {
        pointermove: [IN_GESTURE],
        pointerup: [IN_GESTURE],
        pointercancel: [IN_GESTURE],
        'new PointerDragController(': [IN_GESTURE],
        'disableTextSelection(': [IN_GESTURE],
    },
    'dnd/dnd.ts': {
        dragenter: [DND],
        dragover: [DND],
        dragleave: [DND],
        dragend: [DND],
        drop: [DND],
    },
    'dnd/dropForwarder.ts': {
        dragenter: [DND],
        dragover: [DND],
        dragleave: [DND],
        drop: [DND],
    },
    'dockview/dockviewComponent.ts': {
        dragend: [DND],
        'new Overlay(': ['floating group resize handle'],
        '.setupDrag(': [
            [
                'floating group drag',
                'floating group shift+drag on content',
                'floating group pointerdown raises it',
                ...windowRowIds('moves the window'),
                ...windowRowIds('raises it'),
            ],
        ],
        '.createDropTarget(': [DND, DND],
    },
    'paneview/paneviewPanel.ts': {
        mouseenter: [FORWARDS],
        mouseleave: [FORWARDS],
    },
    'dom.ts': {
        focus: [FOCUS_TRACKING],
        blur: [FOCUS_TRACKING],
        selectstart: [IN_GESTURE],
    },
    'dockview/rootDropTargetService.ts': {
        drag: [NOT_A_LISTENER],
        '.createDropTarget(': [DND, DND],
    },
    'dockview/types.ts': {
        focus: [NOT_A_LISTENER],
    },
};

describe('input handlers (core)', () => {
    test('the inventory lists every input event name and helper call in the source', () => {
        expect(asLines(countInventory(INVENTORY))).toEqual(
            asLines(scanInputEvents(join(__dirname, '..')))
        );
    });

    test('each in-scope entry has a row and each row an entry', () => {
        const ids = new Set(ROWS.map((row) => row.id));
        const covered = rowsOf(INVENTORY);
        expect([...covered].filter((id) => !ids.has(id))).toEqual([]);
        expect([...ids].filter((id) => !covered.has(id))).toEqual([]);
    });

    runInputHandlerTable(ROWS);
});
