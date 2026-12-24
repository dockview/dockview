import { fireEvent } from '@testing-library/dom';
import {
    DockviewComponent,
    type DockviewOptions,
    type IContentRenderer,
} from 'dockview-core';
import { join } from 'path';
import {
    asLines,
    countInventory,
    type Inventory,
    out,
    rowsOf,
    scanInputEvents,
} from '../../../dockview-core/src/__tests__/__test_utils__/inputHandlerInventory';
import {
    type Row,
    runInputHandlerTable,
    type Scene,
} from '../../../dockview-core/src/__tests__/__test_utils__/inputHandlerTable';

/*
 * The enterprise input handler table: the same cells as core's
 * (`dockview-core/src/__tests__/inputHandlers.spec.ts`) for the listeners the
 * enterprise features add, and the inventory of every input listener here.
 */

class ButtonPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        for (const label of ['b1', 'b2']) {
            const button = document.createElement('button');
            button.textContent = label;
            this.element.appendChild(button);
        }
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
        createComponent: () => new ButtonPanel(),
        ...options,
    });
    dockview.layout(1000, 1000);
    cleanups.push(() => {
        dockview.dispose();
        container.remove();
    });
    return dockview;
}

function tab(id: string): HTMLElement {
    return present(
        document.querySelector<HTMLElement>(
            `.dv-tab[data-tab-panel-id="${id}"]`
        )
    );
}

/** An input inside `host`, focused. */
function textField(host: Element): HTMLInputElement {
    const input = document.createElement('input');
    host.appendChild(input);
    input.focus();
    return input;
}

function contentOf(dockview: DockviewComponent, id: string): HTMLElement {
    return present(dockview.getGroupPanel(id)).view.content.element;
}

/** `p1` and `p2` side by side, `p1`'s group active. */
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

/** A collapsed auto-hide edge group holding `p1`. */
function autoHideScene() {
    const dockview = mount({ autoHideEdgeGroups: true });
    dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
    dockview.addPanel({
        id: 'p1',
        component: 'default',
        position: { referenceGroup: 'edge', direction: 'within' },
    });
    dockview.autoHideEdgeGroup('left');
    const group = present(dockview.getGroupPanel('p1')).group;
    const peeking = () => document.querySelector('.dv-edge-peek') !== null;
    return { dockview, group, peeking };
}

/**
 * {@link autoHideScene} with the peek open, and a focusable button in the
 * grid away from it.
 */
function peekScene() {
    const scene = autoHideScene();
    const outside = outsidePeek(scene.dockview);
    fireEvent.click(tab('p1'));
    if (!scene.peeking()) {
        throw new Error('expected the peek to open');
    }
    return { ...scene, outside };
}

/** jsdom lays nothing out, so the button's box is set outside the peek's. */
function outsidePeek(dockview: DockviewComponent): HTMLElement {
    dockview.addPanel({
        id: 'grid',
        component: 'default',
        position: { direction: 'right' },
    });
    const button = present(
        contentOf(dockview, 'grid').querySelector<HTMLElement>('button')
    );
    button.getBoundingClientRect = () => new DOMRect(500, 500, 10, 10);
    return button;
}

/** `a` pinned in the separate pinned row, `b` active. */
function pinnedRowScene() {
    const dockview = mount({
        pinnedTabs: { enabled: true, mode: 'separate-row' },
    });
    const a = dockview.addPanel({ id: 'a', component: 'default' });
    dockview.addPanel({ id: 'b', component: 'default' });
    a.api.setPinned(true);
    present(dockview.getGroupPanel('b')).api.setActive();
    const rowTab = () =>
        present(document.querySelector<HTMLElement>('.dv-pinned-tab'));
    return { dockview, group: a.group, rowTab };
}

function middleClick(el: HTMLElement): void {
    fireEvent.mouseDown(el, { button: 1 });
    fireEvent(
        el,
        new MouseEvent('auxclick', {
            button: 1,
            bubbles: true,
            cancelable: true,
        })
    );
}

function setGeometry(el: HTMLElement, top: number, left: number): void {
    Object.defineProperties(el, {
        offsetTop: { value: top, configurable: true },
        offsetLeft: { value: left, configurable: true },
        offsetWidth: { value: 50, configurable: true },
    });
}

function moving(): boolean {
    return document.querySelector('[data-dv-kbd-moving]') !== null;
}

/** `main` in the grid and `float` in a floating group, keymap on. */
function floatScene() {
    const dockview = mount({ keyboardNavigation: true });
    dockview.addPanel({ id: 'main', component: 'default' });
    dockview.addPanel({ id: 'float', component: 'default', floating: true });
    const float = present(document.querySelector('[role="dialog"]'));
    return { dockview, float };
}

/** The row tab a middle-click closes; a host vetoes on the tab element (tabs.mdx). */
function closingRowTab(): HTMLElement {
    return present(document.querySelector<HTMLElement>('.dv-pinned-tab'));
}

const NOT_KEYBOARD = {
    na: 'a pointer gesture; text field focus applies to keys',
};
const NOT_CLOSE = { na: 'not a close gesture' };
const NOT_CLOSE_OPTION = { na: 'tabCloseGestures does not cover it' };
const PEEK_NOT_CLOSE = { na: 'dismisses the peek; closes no panel' };

const ROWS: Row[] = [
    {
        id: 'auto-hide strip tab click peeks',
        event: 'click',
        setup(): Scene {
            const { dockview, group, peeking } = autoHideScene();
            return {
                dockview,
                group,
                fire: () => fireEvent.click(tab('p1')),
                acted: peeking,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'auto-hide strip tab Enter peeks',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group, peeking } = autoHideScene();
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(tab('p1'), { key: 'Enter' }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(tab('p1')), { key: 'Enter' }),
                acted: peeking,
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'auto-hide peek pin button',
        event: 'click',
        setup(): Scene {
            const { dockview, group } = autoHideScene();
            fireEvent.click(tab('p1'));
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.click(
                        present(
                            document.querySelector<HTMLElement>(
                                '.dv-edge-peek-pin'
                            )
                        )
                    ),
                acted: () => !group.api.isCollapsed(),
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'auto-hide docked pin button',
        event: 'click',
        setup(): Scene {
            const { dockview, group } = autoHideScene();
            fireEvent.click(tab('p1'));
            fireEvent.click(
                present(
                    document.querySelector<HTMLElement>('.dv-edge-peek-pin')
                )
            );
            if (group.api.isCollapsed()) {
                throw new Error('expected the edge group to be docked');
            }
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.click(
                        present(
                            group.element.querySelector<HTMLElement>(
                                '.dv-edge-peek-pin'
                            )
                        )
                    ),
                acted: () => group.api.isCollapsed(),
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'auto-hide peek Escape dismisses',
        event: 'keydown',
        setup(): Scene {
            const { dockview, group, peeking } = peekScene();
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(tab('p1'), { key: 'Escape' }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(contentOf(dockview, 'p1')), {
                        key: 'Escape',
                    }),
                acted: () => !peeking(),
            };
        },
        veto: 'blocks',
        editable: {
            byDesign:
                'Escape from a text field in the peek closes it, as for popovers; a field that uses Escape prevents it and keeps the peek open (autoHideEdgeGroups.mdx)',
        },
        locked: PEEK_NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'auto-hide peek outside pointerdown dismisses',
        event: 'pointerdown',
        setup(): Scene {
            const { dockview, group, peeking, outside } = peekScene();
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.pointerDown(outside, {
                        clientX: 500,
                        clientY: 500,
                    }),
                acted: () => !peeking(),
            };
        },
        veto: {
            byDesign:
                'editors, canvases and drag libraries prevent pointerdown to keep focus, and a press into them still closes the peek (autoHideEdgeGroups.mdx)',
        },
        editable: NOT_KEYBOARD,
        locked: PEEK_NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'auto-hide peek focus-out dismisses',
        event: 'focusin',
        setup(): Scene {
            const { dockview, group, peeking, outside } = peekScene();
            return {
                dockview,
                group,
                fire: () => outside.focus(),
                acted: () => !peeking(),
            };
        },
        veto: { na: 'focus events cannot be cancelled' },
        editable: { na: 'a focus move, not a key' },
        locked: PEEK_NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'pinned row click activates',
        event: 'click',
        setup(): Scene {
            const { dockview, group, rowTab } = pinnedRowScene();
            return {
                dockview,
                group,
                fire: () => fireEvent.click(rowTab()),
                acted: () => group.activePanel?.id === 'a',
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'pinned row unpin button click',
        event: 'click',
        setup(): Scene {
            const { dockview, group, rowTab } = pinnedRowScene();
            const a = present(dockview.getGroupPanel('a'));
            return {
                dockview,
                group,
                fire: () =>
                    fireEvent.click(
                        present(
                            rowTab().querySelector<HTMLElement>(
                                '.dv-pinned-tab-unpin'
                            )
                        )
                    ),
                acted: () => !a.api.isPinned,
            };
        },
        veto: 'blocks',
        editable: NOT_KEYBOARD,
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'pinned row middle-click close',
        event: 'auxclick',
        setup(): Scene {
            const { dockview, group, rowTab } = pinnedRowScene();
            return {
                dockview,
                group,
                fire: () => middleClick(rowTab()),
                acted: () => !dockview.getGroupPanel('a'),
            };
        },
        veto: 'blocks',
        vetoTarget: closingRowTab,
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
        id: 'pinned row middle-button mousedown',
        event: 'mousedown',
        setup(): Scene {
            const { dockview, group, rowTab } = pinnedRowScene();
            let prevented = false;
            return {
                dockview,
                group,
                fire: () => {
                    prevented = !fireEvent.mouseDown(rowTab(), { button: 1 });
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
        id: 'wrapped tab rows ArrowDown',
        event: 'keydown',
        setup(): Scene {
            const dockview = mount({ overflow: { mode: 'wrap' } });
            for (const id of ['p1', 'p2', 'p3', 'p4']) {
                dockview.addPanel({ id, component: 'default' });
            }
            const group = present(dockview.activeGroup);
            const tabs = ['p1', 'p2', 'p3', 'p4'].map(tab);
            setGeometry(tabs[0], 0, 0);
            setGeometry(tabs[1], 0, 50);
            setGeometry(tabs[2], 30, 0);
            setGeometry(tabs[3], 30, 50);
            return {
                dockview,
                group,
                fire: () => {
                    tabs[0].focus();
                    fireEvent.keyDown(tabs[0], { key: 'ArrowDown' });
                },
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(tabs[0]), {
                        key: 'ArrowDown',
                    }),
                acted: () => document.activeElement === tabs[2],
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'advanced overflow menu keys',
        event: 'keydown',
        setup(): Scene {
            const dockview = mount({ overflow: { search: true } });
            dockview.addPanel({ id: 'p1', component: 'default' });
            dockview.addPanel({ id: 'p2', component: 'default' });
            const group = present(dockview.activeGroup);
            (
                group.model.header as unknown as {
                    toggleDropdown(options: object): void;
                }
            ).toggleDropdown({
                tabs: ['p2'],
                tabGroups: [],
                pinnedTabs: [],
                reset: false,
            });
            fireEvent.click(
                present(
                    group.element.querySelector<HTMLElement>(
                        '.dv-tabs-overflow-dropdown-root'
                    )
                )
            );
            const search = present(
                document.querySelector<HTMLInputElement>(
                    '.dv-tabs-overflow-search'
                )
            );
            const focused = () =>
                document.querySelector<HTMLElement>(
                    '.dv-tabs-overflow-option--focused'
                )?.id;
            const initial = focused();
            const listbox = present(
                document.querySelector<HTMLElement>('[role="listbox"]')
            );
            return {
                dockview,
                group,
                fire: () => fireEvent.keyDown(listbox, { key: 'ArrowDown' }),
                fireFromEditable: () =>
                    fireEvent.keyDown(search, { key: 'ArrowDown' }),
                acted: () => focused() !== initial,
            };
        },
        veto: 'blocks',
        editable: {
            byDesign:
                'the search field drives the list: the menu keys work from it (advanced overflow docs)',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'keymap shortcut (nextTab)',
        event: 'keydown',
        setup(): Scene {
            const dockview = mount({ keyboardNavigation: true });
            dockview.addPanel({ id: 'p1', component: 'default' });
            dockview.addPanel({ id: 'p2', component: 'default' });
            const p1 = present(dockview.getGroupPanel('p1'));
            p1.api.setActive();
            const key = { key: ']', ctrlKey: true };
            return {
                dockview,
                group: p1.group,
                fire: () => fireEvent.keyDown(tab('p1'), key),
                fireFromEditable: () =>
                    fireEvent.keyDown(
                        textField(contentOf(dockview, 'p1')),
                        key
                    ),
                acted: () => p1.group.activePanel?.id === 'p2',
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'keymap F6 (focusNextGroup)',
        event: 'keydown',
        setup(): Scene {
            const { dockview, g2 } = twoGroups({ keyboardNavigation: true });
            return {
                dockview,
                group: g2,
                fire: () => fireEvent.keyDown(tab('p1'), { key: 'F6' }),
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(contentOf(dockview, 'p1')), {
                        key: 'F6',
                    }),
                acted: () => dockview.activeGroup === g2,
            };
        },
        veto: 'blocks',
        editable: {
            byDesign:
                'focusNextGroup and focusPrevGroup fire from a text field so focus can leave it (keyboard.mdx)',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'floating group Escape returns focus',
        event: 'keydown',
        setup(): Scene {
            const { dockview, float } = floatScene();
            const invoker = tab('main');
            invoker.focus();
            const floatTab = tab('float');
            return {
                dockview,
                fire: () => {
                    floatTab.focus();
                    fireEvent.keyDown(floatTab, { key: 'Escape' });
                },
                fireFromEditable: () =>
                    fireEvent.keyDown(
                        textField(
                            present(
                                float.querySelector('.dv-content-container')
                            )
                        ),
                        { key: 'Escape' }
                    ),
                acted: () => document.activeElement === invoker,
            };
        },
        veto: 'blocks',
        editable: {
            open: 'Escape out of a text field in a floating group returns focus, as from anywhere in it; a field that uses Escape prevents it',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'floating group Tab trap',
        event: 'keydown',
        setup(): Scene {
            const { dockview, float } = floatScene();
            const content = present(
                float.querySelector<HTMLElement>('.dv-content-container')
            );
            const buttons = Array.from(content.querySelectorAll('button'));
            const last = buttons[buttons.length - 1];
            // the float's active tab, the first tabbable before its content
            const first = tab('float');
            return {
                dockview,
                fire: () => {
                    last.focus();
                    fireEvent.keyDown(last, { key: 'Tab' });
                },
                // the field is appended last, so its Tab wraps too
                fireFromEditable: () =>
                    fireEvent.keyDown(textField(content), { key: 'Tab' }),
                acted: () => document.activeElement === first,
            };
        },
        veto: 'blocks',
        editable: {
            byDesign:
                'a Tab the field does not handle still cycles the float (keyboard.mdx, "Tab inside a floating group")',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'keyboard move start (dock key)',
        event: 'keydown',
        setup(): Scene {
            const { dockview, g1 } = twoGroups({ keyboardNavigation: true });
            const key = { key: 'm', ctrlKey: true };
            return {
                dockview,
                group: g1,
                fire: () => fireEvent.keyDown(tab('p1'), key),
                fireFromEditable: () =>
                    fireEvent.keyDown(
                        textField(contentOf(dockview, 'p1')),
                        key
                    ),
                acted: moving,
            };
        },
        veto: 'blocks',
        editable: 'blocks',
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
    {
        id: 'keyboard move keys (Escape cancels)',
        event: 'keydown',
        setup(): Scene {
            const { dockview, g1 } = twoGroups({ keyboardNavigation: true });
            fireEvent.keyDown(tab('p1'), { key: 'm', ctrlKey: true });
            if (!moving()) {
                throw new Error('expected a keyboard move');
            }
            return {
                dockview,
                group: g1,
                fire: () => fireEvent.keyDown(tab('p1'), { key: 'Escape' }),
                acted: () => !moving(),
            };
        },
        veto: {
            byDesign:
                'keys during a keyboard move are not vetoed, so a move can always finish (keyboard.mdx)',
        },
        editable: {
            na: 'a keyboard move holds every key until it ends',
        },
        locked: NOT_CLOSE,
        options: NOT_CLOSE_OPTION,
    },
];

const DND = out(
    'drag and drop plumbing: drops are vetoed through onWillDrop and onWillShowOverlay, drags through onWillDragPanel (events.mdx)'
);
const IN_GESTURE = out('listens only while a drag is in progress');

/**
 * Every input event name and input helper call in enterprise's source, by
 * file and event or helper.
 */
const NOT_A_LISTENER = out('not a listener');
const FOCUS_TRACKING = out('focus tracking; focus events cannot be cancelled');
/** The keydown listeners `bindDocumentListeners(` adds for the keymap. */
const KEYMAP = [
    'keymap shortcut (nextTab)',
    'keymap F6 (focusNextGroup)',
    'floating group Escape returns focus',
    'floating group Tab trap',
];
const KEYBOARD_MOVE = [
    'keyboard move start (dock key)',
    'keyboard move keys (Escape cancels)',
];

const INVENTORY: Inventory = {
    'autoHideEdgeGroupService.ts': {
        click: [
            'auto-hide strip tab click peeks',
            ['auto-hide peek pin button', 'auto-hide docked pin button'],
        ],
        keydown: ['auto-hide strip tab Enter peeks'],
        'createDismissableLayer(': [
            'auto-hide peek Escape dismisses',
            [
                'auto-hide peek outside pointerdown dismisses',
                'auto-hide peek focus-out dismisses',
            ],
        ],
    },
    'pinnedTabsService.ts': {
        click: [
            ['pinned row click activates', 'pinned row unpin button click'],
        ],
        auxclick: ['pinned row middle-click close'],
        mousedown: ['pinned row middle-button mousedown'],
        dragstart: [DND],
        dragover: [DND],
        dragleave: [DND],
        drop: [DND],
        dragend: [DND],
    },
    'multiRowTabsService.ts': {
        keydown: ['wrapped tab rows ArrowDown'],
    },
    'advancedOverflowService.ts': {
        keydown: ['advanced overflow menu keys'],
        input: [out("typing in dockview's own field"), NOT_A_LISTENER],
    },
    'keyboardNavigationService.ts': {
        keydown: [
            ['keymap shortcut (nextTab)', 'keymap F6 (focusNextGroup)'],
            'floating group Escape returns focus',
            'floating group Tab trap',
        ],
        focusin: [FOCUS_TRACKING, FOCUS_TRACKING],
        'bindDocumentListeners(': [KEYMAP],
        'bindShadowRootListeners(': [FOCUS_TRACKING],
    },
    'keyboardDockingService.ts': {
        keydown: [KEYBOARD_MOVE],
        'bindDocumentListeners(': [KEYBOARD_MOVE],
    },
    'dndCompassService.ts': {
        drop: [IN_GESTURE],
        dragend: [IN_GESTURE],
        pointerup: [IN_GESTURE],
        pointercancel: [IN_GESTURE],
        pointermove: [IN_GESTURE],
        dragover: [IN_GESTURE],
    },
    'autoEdgeGroupService.ts': {
        drop: [IN_GESTURE, IN_GESTURE],
        dragend: [IN_GESTURE, IN_GESTURE],
        pointerup: [IN_GESTURE, IN_GESTURE],
        pointercancel: [IN_GESTURE],
        drag: [NOT_A_LISTENER],
        '.createEdgeDropTarget(': [DND],
    },
};

describe('input handlers (enterprise)', () => {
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

    test('a text field in the peek that prevents Escape keeps the peek open', () => {
        const { dockview, peeking } = peekScene();
        const field = textField(contentOf(dockview, 'p1'));
        field.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
            }
        });
        fireEvent.keyDown(field, { key: 'Escape' });
        expect(peeking()).toBe(true);
    });
});
