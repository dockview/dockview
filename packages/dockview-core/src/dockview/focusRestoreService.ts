import {
    getActiveElement,
    getDeepActiveElement,
    isFocusLost,
    isHidden,
} from '../dom';
import {
    CompositeDisposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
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

/** How long the element that had focus may take to be shown again. */
const RETRY_FRAMES = 3;

type FocusRoot = Document | ShadowRoot;

interface FocusBefore {
    readonly element: Element;
    /** What had focus in `element`'s own open shadow root, or `element`. */
    readonly inner: Element;
    readonly root: FocusRoot;
    /** The panel whose tab it was, if any. */
    readonly tabOf: string | undefined;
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
 * to the active group, or to another if that one is hidden or has nothing to
 * focus: to its active tab if a tab had focus or the content is collapsed, or
 * else to its content.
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
    private readonly _pendingRetry = new MutableDisposable();

    constructor(private readonly host: IFocusRestoreHost) {
        super();

        this.addDisposables(
            this._pendingRetry,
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
            inner: getDeepActiveElement(element),
            root: element.getRootNode() as FocusRoot,
            tabOf: this._panelOfTab(element),
        };
    }

    /** A panel can hold a dock of its own, whose tabs are only content here. */
    private _panelOfTab(element: Element): string | undefined {
        const tab = element.closest<HTMLElement>('[data-tab-panel-id]');
        const owner = tab?.closest('.dv-groupview');
        return this.host.groups.some((group) => group.element === owner)
            ? tab?.dataset.tabPanelId
            : undefined;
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

    private _restore({ element, inner, root, tabOf }: FocusBefore): void {
        const isStranded = (place: FocusRoot) =>
            this._isStranded(place, element);
        if (!isStranded(root)) {
            return;
        }
        if (inner.isConnected && !isHidden(inner)) {
            (inner as HTMLElement).focus({ preventScroll: true });
            if (!isStranded(root)) {
                return;
            }
        }
        this._focusTab(tabOf);
        if (!isStranded(root)) {
            return;
        }
        this._focusTarget(root, tabOf !== undefined, isStranded);
        this._retry(inner);
    }

    /** Content of the `always` renderer that is back in the page is hidden for
     *  a frame or two, until it has its position. It then takes focus back,
     *  unless focus has moved on from where it went meanwhile. */
    private _retry(inner: Element, frames = RETRY_FRAMES): void {
        const win = inner.ownerDocument.defaultView;
        const root = inner.getRootNode() as FocusRoot;
        const fallback = root.activeElement;
        if (!win || !inner.isConnected || !fallback) {
            return;
        }
        const attempt = () => {
            if (root.activeElement !== fallback) {
                return;
            }
            if (!isHidden(inner)) {
                (inner as HTMLElement).focus({ preventScroll: true });
            } else if (--frames > 0) {
                schedule();
            }
        };
        const schedule = () => {
            const handle = win.requestAnimationFrame(attempt);
            this._pendingRetry.value = {
                dispose: () => win.cancelAnimationFrame(handle),
            };
        };
        schedule();
    }

    private _focusTarget(
        root: FocusRoot,
        wasOnTab: boolean,
        isStranded: (place: FocusRoot) => boolean
    ): void {
        for (const group of this._targets(root)) {
            const place = group.element.getRootNode() as FocusRoot;
            // The active group can be in another window, with focus of its own.
            if (!isStranded(place)) {
                return;
            }
            this._focusGroup(group, wasOnTab, () => isStranded(place));
            if (!isStranded(place)) {
                if (group !== this.host.activeGroup) {
                    this.host.doSetGroupActive(group);
                }
                return;
            }
        }
    }

    /** Whether nothing shown has focus. The change can itself have moved focus,
     *  to an element of the dock that is now hidden too. */
    private _isStranded(place: FocusRoot, before: Element): boolean {
        if (isFocusLost(place)) {
            return true;
        }
        const active = place.activeElement;
        return (
            active !== null &&
            (active === before || this.host.ownsElement(active)) &&
            isHidden(active)
        );
    }

    /** Focus the tab of `panelId`, which can be another element than before. */
    private _focusTab(panelId: string | undefined): void {
        this.host.groups
            .find(({ panels }) => panels.some(({ id }) => id === panelId))
            ?.model.header.focusTab(panelId!);
    }

    private _focusGroup(
        group: DockviewGroupPanel,
        isOnTab: boolean,
        isStranded: () => boolean
    ): void {
        if (!isOnTab) {
            group.model.focusContent({ preventScroll: true });
        }
        // The content of a collapsed edge group can't take focus.
        if (isOnTab || isStranded()) {
            group.model.focusActiveTab();
        }
    }

    /** Where focus can go, best first: the active group, then the others of the
     *  window it was in, those with their content on screen first. */
    private _targets(root: FocusRoot): DockviewGroupPanel[] {
        const { activeGroup, groups } = this.host;
        const others = groups.filter(
            (group) =>
                group !== activeGroup &&
                this.host.isGroupShown(group) &&
                group.element.getRootNode() === root
        );
        return [
            ...(activeGroup && !isHidden(activeGroup.element)
                ? [activeGroup]
                : []),
            ...others.filter((group) => group.api.isVisible),
            ...others.filter((group) => !group.api.isVisible),
        ];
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
