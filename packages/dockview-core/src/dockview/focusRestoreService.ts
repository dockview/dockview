import { focusElement, getActiveElement, isFocusLost } from '../dom';
import { CompositeDisposable, IDisposable } from '../lifecycle';
import { DockviewLayoutMutationKind } from './dockviewComponent';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { IFocusRestoreHost } from './moduleContracts';
import { defineModule } from './modules';

/**
 * Changes that can take focus off the element that has it: closing a panel or
 * group, maximizing a group, which hides the others, and adding, moving or
 * floating one. Those take elements out of the page and put them back, even in
 * a group that only makes room for another.
 */
const KINDS: ReadonlySet<DockviewLayoutMutationKind> = new Set([
    'remove',
    'maximize',
    'add',
    'move',
    'float',
]);

type FocusRoot = Document | ShadowRoot;

interface FocusBefore {
    readonly element: Element;
    readonly root: FocusRoot;
    /** The panel whose tab it was, if any. */
    readonly tabOf: string | undefined;
}

/** Whether `element` is in the page but not shown. A browser takes focus off
 *  such an element only at its next frame. */
function isHidden(element: Element): boolean {
    return (
        element.isConnected &&
        element.checkVisibility?.({ visibilityProperty: true }) === false
    );
}

export interface IFocusRestoreService extends IDisposable {
    /** Run `change`, which can take away the element with focus but is not a
     *  layout mutation. Inside another change, that one looks after focus. */
    keepFocus<T>(change: () => T): T;
}

/**
 * Keeps keyboard focus in the dock when a layout change takes away the element
 * that has it, which would otherwise leave focus on the page's `<body>`. Focus
 * goes back to that element if it is still shown, as after a move, or to the
 * same panel's tab if that is another element now. If neither is shown, it goes
 * to the active group, or to another if that one is hidden: to its active tab if
 * a tab had focus or the content is collapsed, or else to its content.
 *
 * Focus outside the dock, or moved by the app during the change, is left alone.
 */
export class FocusRestoreService
    extends CompositeDisposable
    implements IFocusRestoreService
{
    /** Where focus was in the dock before the change under way. */
    private _before: FocusBefore | undefined;
    private _depth = 0;

    constructor(private readonly host: IFocusRestoreHost) {
        super();

        this.addDisposables(
            host.onWillMutateLayout(({ kind }) => {
                this._begin(KINDS.has(kind));
            }),
            host.onDidMutateLayout(() => {
                this._end();
            })
        );
    }

    keepFocus<T>(change: () => T): T {
        this._begin(true);
        try {
            return change();
        } finally {
            this._end();
        }
    }

    private _begin(isRestoring: boolean): void {
        if (this._depth === 0 && isRestoring) {
            this._before = this._readFocus();
        }
        this._depth++;
    }

    private _end(): void {
        this._depth--;
        if (this._depth > 0) {
            return;
        }
        const before = this._before;
        this._before = undefined;
        if (before) {
            this._restore(before);
        }
    }

    private _readFocus(): FocusBefore | undefined {
        const element = this._focusedElement();
        if (!element || !this.host.ownsElement(element)) {
            return undefined;
        }
        return {
            element,
            root: element.getRootNode() as FocusRoot,
            tabOf: element.closest<HTMLElement>('[data-tab-panel-id]')?.dataset
                .tabPanelId,
        };
    }

    /** The focused element of the window that has focus. */
    private _focusedElement(): Element | null {
        for (const win of this.host.getPopoutWindows()) {
            try {
                if (win.document.hasFocus()) {
                    return win.document.activeElement;
                }
            } catch {
                // a window that is closing can throw
            }
        }
        return getActiveElement(this.host.rootElement);
    }

    private _restore({ element, root, tabOf }: FocusBefore): void {
        const isStranded = (place: FocusRoot) =>
            isFocusLost(place) ||
            (place.activeElement === element && isHidden(element));
        if (!isStranded(root)) {
            return;
        }
        if (element.isConnected && !isHidden(element)) {
            focusElement(element as HTMLElement);
            return;
        }
        // the same tab, shown as another element now
        if (tabOf !== undefined) {
            this.host.groups
                .find(({ panels }) => panels.some(({ id }) => id === tabOf))
                ?.model.header.focusTab(tabOf);
            if (!isStranded(root)) {
                return;
            }
        }
        const group = this._target(root);
        // The active group can be in another window, with focus of its own.
        if (!group || !isStranded(group.element.getRootNode() as FocusRoot)) {
            return;
        }
        if (group !== this.host.activeGroup) {
            this.host.doSetGroupActive(group);
        }
        if (tabOf === undefined) {
            group.model.focusContent();
        }
        // The content of a collapsed edge group can't take focus.
        if (tabOf !== undefined || isStranded(root)) {
            group.model.focusActiveTab();
        }
    }

    private _target(root: FocusRoot): DockviewGroupPanel | undefined {
        const { activeGroup, groups } = this.host;
        if (activeGroup && !isHidden(activeGroup.element)) {
            return activeGroup;
        }
        const isShown = (group: DockviewGroupPanel) =>
            group.api.isVisible && group.element.getRootNode() === root;
        return groups.find(isShown) ?? activeGroup;
    }
}

export const FocusRestoreModule = defineModule<
    'focusRestoreService',
    IFocusRestoreHost
>({
    name: 'FocusRestore',
    serviceKey: 'focusRestoreService',
    create: (host) => new FocusRestoreService(host),
});
