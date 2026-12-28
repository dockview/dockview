/*---------------------------------------------------------------------------------------------
 * Accreditation: This file is largly based upon the MIT licenced VSCode sourcecode found at:
 * https://github.com/microsoft/vscode/tree/main/src/vs/base/browser/ui/splitview
 *--------------------------------------------------------------------------------------------*/

import {
    removeClasses,
    addClasses,
    toggleClass,
    disableIframePointEvents,
    disableTextSelection,
    DoubleTapTracker,
} from '../dom';
import { Event, Emitter } from '../events';
import { pushToStart, pushToEnd, firstIndex } from '../array';
import { range, clamp } from '../math';
import { ViewItem } from './viewItem';
import { IDisposable } from '../lifecycle';
import { LongPressDetector } from '../dnd/pointer/longPress';

export enum Orientation {
    HORIZONTAL = 'HORIZONTAL',
    VERTICAL = 'VERTICAL',
}

export enum SashState {
    MAXIMUM,
    MINIMUM,
    DISABLED,
    ENABLED,
}

export interface ISplitviewStyles {
    separatorBorder: string;
}

/**
 * How the space a view frees when hidden, and needs again when shown, is
 * shared out among the visible views.
 *
 * - `'last'`: the last visible view takes it all, moving on to the view
 *   before it when it reaches its minimum or maximum. The behaviour found
 *   in VS Code.
 * - `'proportional'`: every visible view gives or takes a share in
 *   proportion to its size, so a shown view does not squeeze one sibling.
 *   A view's `LayoutPriority` plays no part in the share it gives or takes;
 *   it decides where what the minimums, maximums and rounding leave over
 *   goes.
 */
export type VisibilityDistribution = 'last' | 'proportional';

export interface SplitViewOptions {
    orientation?: Orientation;
    descriptor?: ISplitViewDescriptor;
    proportionalLayout?: boolean;
    styles?: ISplitviewStyles;
    margin?: number;
    visibilityDistribution?: VisibilityDistribution;
    /**
     * Turns off sash double-click. By default, double-clicking a sash (or
     * double-tapping it) shares the space of the views on either side of it
     * evenly, and shift-double-click shares the space of every resizable
     * view evenly.
     */
    disableSashDoubleClick?: boolean;
}

/**
 * Sash behaviour a splitview reads each time it is used. A gridview shares
 * one object among all its splitviews (and dockview among its floating and
 * popout gridviews), so a change reaches every row and column at once.
 */
export interface SashSettings {
    disableSashDoubleClick: boolean;
    /** Opens a menu for a sash. Without it a sash has none. */
    openSashMenu?: (sash: SashHandle, event: MouseEvent) => void;
}

/** What can be done to one sash without dragging it.
 *
 * @internal
 */
export interface SashHandle {
    /** The side the sash moves along. */
    readonly orientation: Orientation;
    /** The nearest visible views, left or above and right or below. */
    readonly before: IView | undefined;
    readonly after: IView | undefined;
    /** Move the sash as a finished drag of `delta` pixels would. */
    move(delta: number): boolean;
    /** Share the space of the views on either side evenly between them. */
    even(): boolean;
}

export enum LayoutPriority {
    Low = 'low', // view is offered space last
    High = 'high', // view is offered space first
    Normal = 'normal', // view is offered space in view order
}

export interface IBaseView extends IDisposable {
    minimumSize: number;
    maximumSize: number;
    snap?: boolean;
    priority?: LayoutPriority;
}

export interface IView extends IBaseView {
    readonly element: HTMLElement | DocumentFragment;
    readonly onDidChange: Event<{ size?: number; orthogonalSize?: number }>;
    layout(size: number, orthogonalSize: number): void;
    setVisible(visible: boolean): void;
    /**
     * Captures the layout of the views inside this one and returns a
     * function that puts it back, for a cancelled sash drag that resized
     * this view. See {@link Splitview.captureLayout}.
     * @internal
     */
    captureLayout?(undoResizes?: boolean): () => void;
}

interface ISashItem {
    container: HTMLElement;
    disposable: () => void;
    // last `left`/`top` written by `layoutViews`, used to skip no-op style
    // writes on frames where the sash didn't move
    appliedLeft?: string;
    appliedTop?: string;
}

function setSashPosition(sash: ISashItem, left: string, top: string): void {
    if (sash.appliedLeft !== left) {
        sash.appliedLeft = left;
        sash.container.style.left = left;
    }
    if (sash.appliedTop !== top) {
        sash.appliedTop = top;
        sash.container.style.top = top;
    }
}

interface ISashDragSnapState {
    readonly index: number;
    readonly limitDelta: number;
    /**
     * The size the view keeps while snapped shut: its size at the start, or
     * the size it kept if it started hidden.
     */
    readonly size: number;
}

type ViewItemSize = number | { cachedVisibleSize: number };

export type DistributeSizing = { type: 'distribute' };
/**
 * On add, the new view takes half of the view at `index`. Not valid on
 * removal.
 */
export type SplitSizing = { type: 'split'; index: number };
/**
 * On add, the new view starts hidden at this kept size. Not valid on
 * removal.
 */
export type InvisibleSizing = { type: 'invisible'; cachedVisibleSize: number };
/**
 * On removal, the freed space goes to the nearest visible neighbour. Not
 * valid on add.
 */
export type AdjacentSizing = { type: 'adjacent' };
/**
 * On add, the new view gets exactly `size` (within its limits), taken from
 * the view at `index` first (counted before the insert, as for
 * {@link SplitSizing}), then from the nearest views outward. Without `index`
 * the view before the insert gives first, or the one after it at the start.
 * While the splitview has no usable size the size is held until it does.
 * Not valid on removal.
 */
export type ExactSizing = { type: 'exact'; size: number; index?: number };
export type Sizing =
    | DistributeSizing
    | SplitSizing
    | InvisibleSizing
    | AdjacentSizing
    | ExactSizing;

/** Names of the sizings only valid on add, for the error on removal. */
const ADD_ONLY_SIZING_NAMES: Partial<Record<Sizing['type'], string>> = {
    split: 'Split',
    invisible: 'Invisible',
    exact: 'Exact',
};

export namespace Sizing {
    export const Distribute: DistributeSizing = { type: 'distribute' };
    export const Adjacent: AdjacentSizing = { type: 'adjacent' };
    export function Split(index: number): SplitSizing {
        return { type: 'split', index };
    }
    export function Invisible(cachedVisibleSize: number): InvisibleSizing {
        return { type: 'invisible', cachedVisibleSize };
    }
    export function Exact(size: number, index?: number): ExactSizing {
        return { type: 'exact', size, index };
    }
}

export interface ISplitViewDescriptor {
    size: number;
    views: {
        visible?: boolean;
        size: number;
        view: IView;
    }[];
}

/** The size a view takes on screen: its size, or 0 while it is hidden. */
function shownSize(item: ViewItem): number {
    return item.visible ? item.size : 0;
}

export class Splitview {
    private readonly element: HTMLElement;
    private readonly viewContainer: HTMLElement;
    private readonly sashContainer: HTMLElement;
    private readonly viewItems: ViewItem[] = [];
    private readonly sashes: ISashItem[] = [];
    private _orientation: Orientation;
    private _size = 0;
    private _orthogonalSize = 0;
    private _contentSize = 0;
    private _proportions: (number | undefined)[] | undefined = undefined;
    /**
     * The share of the content a hidden view had when it was hidden, kept
     * beside `_proportions` so that its stored size follows the container
     * while it is hidden and it comes back at the same share.
     */
    private _hiddenProportions: (number | undefined)[] | undefined = undefined;
    /**
     * Sizes asked for while the splitview is too small to honour them
     * (`isUndersized`), applied at the first layout that can.
     */
    private readonly _pendingSizes = new Map<ViewItem, number>();
    /** A pending size detached by a `skipLayout` removal, for the re-add. */
    private _detachedPendingSize: number | undefined = undefined;
    /**
     * The held sizes a sash drag dropped when it first moved, put back if
     * it ends where it started or is cancelled. Sizes dropped on purpose
     * meanwhile are dropped from here too.
     */
    private _heldBeforeDrag: Map<ViewItem, number> | undefined = undefined;
    /**
     * Counts the views added and removed and the layouts the splitview
     * makes other than in `layout`, which tell `captureLayout` a change
     * made to the views from a layout given by the parent.
     */
    private _changes = 0;
    private _proportionalLayout: boolean;
    private _visibilityDistribution: VisibilityDistribution = 'last';
    private _startSnappingEnabled = true;
    private _endSnappingEnabled = true;
    private _disabled = false;
    private readonly _sashSettings: SashSettings;
    private readonly _skipFixedSashNeighbours: boolean;
    /** Touch and pen taps on the sashes, for double taps. */
    private readonly _sashTaps = new DoubleTapTracker();
    /**
     * The sash drag in progress, if any: `end` finishes it as a release
     * does, `stop` drops it where it is (on dispose).
     */
    private _sashDrag: { end: () => void; stop: () => void } | undefined =
        undefined;
    private _margin = 0;
    /** The view laid out over the whole splitview while it is maximised. */
    private _maximizedItem: ViewItem | undefined;

    private readonly _onDidSashEnd = new Emitter<void>();
    readonly onDidSashEnd = this._onDidSashEnd.event;
    private readonly _onDidAddView = new Emitter<IView>();
    readonly onDidAddView = this._onDidAddView.event;
    private readonly _onDidRemoveView = new Emitter<IView>();
    readonly onDidRemoveView = this._onDidRemoveView.event;

    get contentSize(): number {
        return this._contentSize;
    }

    get size(): number {
        return this._size;
    }

    set size(value: number) {
        this._size = value;
    }

    get orthogonalSize(): number {
        return this._orthogonalSize;
    }

    set orthogonalSize(value: number) {
        this._orthogonalSize = value;
    }

    public get length(): number {
        return this.viewItems.length;
    }

    public get proportions(): (number | undefined)[] | undefined {
        return this._proportions ? [...this._proportions] : undefined;
    }

    get visibilityDistribution(): VisibilityDistribution {
        return this._visibilityDistribution;
    }

    set visibilityDistribution(value: VisibilityDistribution) {
        this._visibilityDistribution = value;
    }

    get proportionalLayout(): boolean {
        return this._proportionalLayout;
    }

    set proportionalLayout(value: boolean) {
        if (this._proportionalLayout === value) {
            return;
        }

        this._proportionalLayout = value;

        // enabling adopts the current sizes as the proportions to preserve,
        // rather than waiting for the next size-changing operation; disabling
        // drops them so `layout` falls back to priority-based distribution
        if (value) {
            this.saveProportions();
        } else {
            this._proportions = undefined;
            this._hiddenProportions = undefined;
        }
    }

    get orientation(): Orientation {
        return this._orientation;
    }

    set orientation(value: Orientation) {
        if (this._orientation === value) {
            return;
        }

        this._orientation = value;

        const tmp = this.size;
        this.size = this.orthogonalSize;
        this.orthogonalSize = tmp;

        // views keep their proportion of the old axis, so the next `layout`
        // has no delta left to push onto the last view
        this.rescaleViews(this.layoutSize);

        removeClasses(this.element, 'dv-horizontal', 'dv-vertical');
        this.element.classList.add(
            this.orientation == Orientation.HORIZONTAL
                ? 'dv-horizontal'
                : 'dv-vertical'
        );
    }

    // The splitview's own constraints: the views' constraints plus the gaps
    // between the visible views, which take space the views cannot.
    get minimumSize(): number {
        return (
            this.viewItems.reduce((r, item) => r + item.minimumSize, 0) +
            this.gapsSize(this.visibleViewCount)
        );
    }

    get maximumSize(): number {
        return this.length === 0
            ? Number.POSITIVE_INFINITY
            : this.viewItems.reduce((r, item) => r + item.maximumSize, 0) +
                  this.gapsSize(this.visibleViewCount);
    }

    get startSnappingEnabled(): boolean {
        return this._startSnappingEnabled;
    }

    set startSnappingEnabled(startSnappingEnabled: boolean) {
        if (this._startSnappingEnabled === startSnappingEnabled) {
            return;
        }

        this._startSnappingEnabled = startSnappingEnabled;
        this.updateSashEnablement();
    }

    get endSnappingEnabled(): boolean {
        return this._endSnappingEnabled;
    }

    set endSnappingEnabled(endSnappingEnabled: boolean) {
        if (this._endSnappingEnabled === endSnappingEnabled) {
            return;
        }

        this._endSnappingEnabled = endSnappingEnabled;
        this.updateSashEnablement();
    }

    get disabled(): boolean {
        return this._disabled;
    }

    set disabled(value: boolean) {
        this._disabled = value;

        toggleClass(this.element, 'dv-splitview-disabled', value);
    }

    get disableSashDoubleClick(): boolean {
        return this._sashSettings.disableSashDoubleClick;
    }

    /** Writes the settings object, so a shared one changes for every user. */
    set disableSashDoubleClick(value: boolean) {
        this._sashSettings.disableSashDoubleClick = value;
    }

    get margin(): number {
        return this._margin;
    }

    private get visibleViewCount(): number {
        let count = 0;
        for (const item of this.viewItems) {
            if (item.visible) {
                count++;
            }
        }
        return count;
    }

    /**
     * The space the views share once the fixed gaps between them are taken
     * out: `n` visible views are separated by `n - 1` gaps of `margin`. The
     * visible views' sizes always sum to this.
     */
    private get layoutSize(): number {
        return this._size - this.gapsSize(this.visibleViewCount);
    }

    /**
     * Whether the splitview is too small for its views' minimum sizes, as
     * before its first layout. Sizes asked for meanwhile are held in
     * `_pendingSizes`.
     */
    private get isUndersized(): boolean {
        if (this._size <= 0) {
            return true;
        }
        let minimum = 0;
        for (const item of this.viewItems) {
            minimum += item.minimumSize;
        }
        return this.layoutSize + 1e-6 < minimum;
    }

    private gapsSize(visibleViewCount: number): number {
        return this._margin * Math.max(0, visibleViewCount - 1);
    }

    /**
     * Rounds a view size so that its *extent*, the size plus an even share of
     * the gaps (`margin * (n - 1) / n` for `n` visible views), is whole. The
     * extent is what a layout persists, so whole extents reload to exactly the
     * numbers they were saved with; without a margin this is `Math.round`.
     */
    private roundToExtent(size: number): number {
        const n = this.visibleViewCount;
        const share = n > 0 ? this.gapsSize(n) / n : 0;
        return Math.round(size + share) - share;
    }

    set margin(value: number) {
        this._margin = value;

        toggleClass(this.element, 'dv-splitview-has-margin', value !== 0);
    }

    /**
     * @param options `skipFixedSashNeighbours` makes a double-click look past
     * fixed-size views (as well as hidden ones) for the views it evens,
     * instead of doing nothing. A paneview sets it, so a collapsed pane
     * between two expanded ones doesn't block the double-click.
     * @param sashSettings a settings object to read by reference, shared
     * with other splitviews; without one the splitview keeps its own, from
     * `options`
     */
    constructor(
        private readonly container: HTMLElement,
        options: SplitViewOptions & { skipFixedSashNeighbours?: boolean },
        sashSettings?: SashSettings
    ) {
        this._orientation = options.orientation ?? Orientation.VERTICAL;
        this.element = this.createContainer();

        this.margin = options.margin ?? 0;
        this._sashSettings = sashSettings ?? {
            disableSashDoubleClick: !!options.disableSashDoubleClick,
        };
        this._skipFixedSashNeighbours = !!options.skipFixedSashNeighbours;

        this._proportionalLayout =
            options.proportionalLayout === undefined
                ? true
                : !!options.proportionalLayout;
        this._visibilityDistribution = options.visibilityDistribution ?? 'last';

        this.viewContainer = this.createViewContainer();
        this.sashContainer = this.createSashContainer();

        this.element.appendChild(this.sashContainer);
        this.element.appendChild(this.viewContainer);

        this.container.appendChild(this.element);

        this.style(options.styles);

        if (options.descriptor) {
            this._size = options.descriptor.size;
            options.descriptor.views.forEach((viewDescriptor, index) => {
                const sizing =
                    viewDescriptor.visible === undefined ||
                    viewDescriptor.visible
                        ? viewDescriptor.size
                        : ({
                              type: 'invisible',
                              cachedVisibleSize: viewDescriptor.size,
                          } as InvisibleSizing);

                const view = viewDescriptor.view;
                this.addView(
                    view,
                    sizing,
                    index,
                    true
                    // true skip layout
                );
            });

            this._contentSize = this.viewItems.reduce((r, i) => r + i.size, 0);
            this.saveProportions();
        }
    }

    style(styles?: ISplitviewStyles): void {
        if (styles?.separatorBorder === 'transparent') {
            removeClasses(this.element, 'dv-separator-border');
            this.element.style.removeProperty('--dv-separator-border');
        } else {
            addClasses(this.element, 'dv-separator-border');
            if (styles?.separatorBorder) {
                this.element.style.setProperty(
                    '--dv-separator-border',
                    styles.separatorBorder
                );
            }
        }
    }

    isViewVisible(index: number): boolean {
        if (index < 0 || index >= this.viewItems.length) {
            throw new Error('Index out of bounds');
        }

        const viewItem = this.viewItems[index];
        return viewItem.visible;
    }

    /**
     * Shows the view at `index` over the whole splitview, with the other
     * views and the sashes hidden, or with `undefined` shows them all again.
     * Every view keeps its size, which layouts go on changing as before.
     */
    setMaximizedView(index: number | undefined): void {
        const item = index === undefined ? undefined : this.viewItems[index];
        if (index !== undefined && !item) {
            throw new Error(`dockview: no view at index ${index}`);
        }
        if (item === this._maximizedItem) {
            return;
        }
        this._maximizedItem?.container.classList.remove('dv-view-maximized');
        this._maximizedItem = item;
        item?.container.classList.add('dv-view-maximized');
        this.element.classList.toggle('dv-splitview-maximized', !!item);
        // only the containers move: no view changes size
        this.layoutViews(this.viewItems.map(shownSize));
    }

    setViewVisible(index: number, visible: boolean): void {
        if (index < 0 || index >= this.viewItems.length) {
            throw new Error('Index out of bounds');
        }

        const viewItem = this.viewItems[index];

        if (!visible) {
            this.dropHeld(viewItem);
        }

        viewItem.setVisible(visible, viewItem.size);

        if (this._visibilityDistribution === 'proportional') {
            this.distributeProportionally(index);
        }
        this.distributeEmptySpace(index);
        this.layoutViews();
        this.saveProportions();
    }

    /**
     * Captures the sizes the views have, keep for being shown and are held
     * at, and the layout of the views inside them, and returns a function
     * that puts them back without a layout, for the parent to lay out at
     * the size it has then. It undoes the layouts the parent gave meanwhile,
     * and keeps any other change (a view added, removed, moved, shown,
     * hidden or resized): the views are then laid out from that change. The
     * views inside are put back the same way, each on its own.
     *
     * With `undoResizes` it undoes resizes too, and gives way only to a view
     * added, removed, moved, shown or hidden.
     * @internal
     */
    captureLayout(undoResizes = false): () => void {
        const items = [...this.viewItems];
        const visible = items.map((item) => item.visible);
        const sizes = items.map((item) => item.size);
        const cachedSizes = items.map((item) => item.cachedVisibleSize);
        const pendingSizes = new Map(this._pendingSizes);
        const changes = this._changes;
        const size = this._size;
        const orthogonalSize = this._orthogonalSize;
        const contentSize = this._contentSize;
        const proportions = this._proportions;
        const hiddenProportions = this._hiddenProportions;
        const inner = items.map((item) =>
            item.view.captureLayout?.(undoResizes)
        );

        return () => {
            items.forEach((item, i) => {
                if (this.viewItems.includes(item)) {
                    inner[i]?.();
                }
            });
            const isKept = undoResizes
                ? this.viewItems.length === items.length &&
                  this.viewItems.every(
                      (item, i) =>
                          item === items[i] && item.visible === visible[i]
                  )
                : this._changes === changes;
            if (!isKept) {
                return;
            }
            items.forEach((item, i) => {
                item.size = sizes[i];
                const cachedSize = cachedSizes[i];
                if (cachedSize !== undefined) {
                    item.setCachedVisibleSize(cachedSize);
                }
            });
            this._pendingSizes.clear();
            for (const [item, pending] of pendingSizes) {
                this._pendingSizes.set(item, pending);
            }
            this._size = size;
            this._orthogonalSize = orthogonalSize;
            this._contentSize = contentSize;
            // a splitview turned off meanwhile keeps no proportions; one
            // turned on has none captured, so its next layout adopts the
            // sizes put back
            if (this._proportionalLayout) {
                this._proportions = proportions;
                this._hiddenProportions = hiddenProportions;
            }
        };
    }

    getViewSize(index: number): number {
        if (index < 0 || index >= this.viewItems.length) {
            return -1;
        }

        return this.viewItems[index].size;
    }

    resizeView(index: number, size: number): void {
        if (index < 0 || index >= this.viewItems.length) {
            return;
        }

        const indexes = range(this.viewItems.length).filter((i) => i !== index);
        const lowPriorityIndexes = [
            ...indexes.filter(
                (i) => this.viewItems[i].priority === LayoutPriority.Low
            ),
            index,
        ];
        const highPriorityIndexes = indexes.filter(
            (i) => this.viewItems[i].priority === LayoutPriority.High
        );

        // The size is kept as given: under a margin a view's size is a whole
        // extent less its share of the gaps, so rounding here would move a
        // restored layout off the numbers it was saved with.
        const item = this.viewItems[index];

        this.holdSize(item, size);

        size = clamp(
            size,
            item.minimumSize,
            Math.min(item.maximumSize, this.layoutSize)
        );

        item.size = size;
        if (item.visible) {
            this.takeSpaceFromNeighbours(index);
        }
        this.relayout(lowPriorityIndexes, highPriorityIndexes);
    }

    public getViews<T extends IView>(): T[] {
        return this.viewItems.map((x) => x.view as T);
    }

    private onDidChange(item: ViewItem, size: number | undefined): void {
        const index = this.viewItems.indexOf(item);

        if (index < 0 || index >= this.viewItems.length) {
            return;
        }

        const requested = typeof size === 'number';
        size = clamp(size ?? item.size, item.minimumSize, item.maximumSize);

        if (requested) {
            this.holdSize(item, size);
        }

        item.size = size;
        if (requested && item.visible) {
            this.takeSpaceFromNeighbours(index);
        }

        const indexes = range(this.viewItems.length).filter((i) => i !== index);
        const lowPriorityIndexes = [
            ...indexes.filter(
                (i) => this.viewItems[i].priority === LayoutPriority.Low
            ),
            index,
        ];
        const highPriorityIndexes = indexes.filter(
            (i) => this.viewItems[i].priority === LayoutPriority.High
        );

        /**
         * add this view we are changing to the low-index list since we have determined the size
         * here and don't want it changed
         */
        this.relayout([...lowPriorityIndexes, index], highPriorityIndexes);
    }

    /**
     * The size for a view added by splitting the view at `index`, which it
     * takes from that view, with the gap that now separates the pair: the
     * pair then fills exactly the space the one view did, so the relayout
     * that follows has no deficit to claw back from a sibling with slack
     * (#1612) and the siblings keep their sizes. A hidden view is split at
     * the size it keeps for when it is shown: the new view takes half of
     * that now, and the hidden view keeps the other half for later. A view
     * too small to halve keeps its minimum.
     */
    private splitSize(index: number): number {
        const splitTarget = this.viewItems[index];
        if (!splitTarget) {
            return Math.max(0, this.getViewSize(index) - this._margin) / 2;
        }

        const targetSize = splitTarget.cachedVisibleSize ?? splitTarget.size;
        const room = Math.max(0, targetSize - this._margin);
        const half = clamp(
            Math.floor(room / 2),
            splitTarget.viewMinimumSize,
            splitTarget.viewMaximumSize
        );
        if (splitTarget.visible) {
            splitTarget.size = half;
        } else {
            splitTarget.setCachedVisibleSize(half);
        }
        return Math.max(0, room - half);
    }

    public addView(
        view: IView,
        size: number | Sizing = Sizing.Distribute,
        index: number = this.viewItems.length,
        skipLayout?: boolean
    ): void {
        if (typeof size !== 'number' && size.type === 'adjacent') {
            throw new Error(
                'dockview: Sizing.Adjacent only applies to removeView'
            );
        }
        this._changes++;

        const container = document.createElement('div');
        container.className = 'dv-view';

        container.appendChild(view.element);

        let viewSize: ViewItemSize;

        if (typeof size === 'number') {
            viewSize = size;
        } else if (size.type === 'exact') {
            viewSize = size.size;
        } else if (size.type === 'split') {
            viewSize = this.splitSize(size.index);
        } else if (size.type === 'invisible') {
            viewSize = { cachedVisibleSize: size.cachedVisibleSize };
        } else {
            viewSize = view.minimumSize;
        }

        const disposable = view.onDidChange((newSize) =>
            this.onDidChange(viewItem, newSize.size)
        );

        const viewItem = new ViewItem(container, view, viewSize, {
            dispose: () => {
                disposable.dispose();
                container.remove();
            },
        });

        if (index === this.viewItems.length) {
            this.viewContainer.appendChild(container);
        } else {
            this.viewContainer.insertBefore(
                container,
                this.viewContainer.children.item(index)
            );
        }

        this.viewItems.splice(index, 0, viewItem);

        if (this.viewItems.length > 1) {
            const sash = document.createElement('div');
            sash.className = 'dv-sash';

            const onPointerStart = (event: PointerEvent) => {
                // a second pointer finishes the drag in progress first, so
                // this drag starts from its saved sizes
                this._sashDrag?.end();

                // A double tap that evens something replaces the drag. One
                // that can't (double-click off, locked, nothing to even)
                // is an ordinary press, so the drag still starts.
                if (
                    this._sashTaps.tap(sash, event) &&
                    this.onSashDoubleClick(sash, event.shiftKey)
                ) {
                    return;
                }

                // a drag that moves a sash replaces the held sizes with the
                // sizes shown; a click or a cancelled drag keeps them, unless
                // a size was asked for meanwhile
                const restoreHeld = () => {
                    const held = this._heldBeforeDrag ?? new Map();
                    this._heldBeforeDrag = undefined;
                    for (const [item, size] of held) {
                        if (
                            this.viewItems.includes(item) &&
                            !this._pendingSizes.has(item)
                        ) {
                            this._pendingSizes.set(item, size);
                        }
                    }
                };

                for (const item of this.viewItems) {
                    item.enabled = false;
                }

                // The sash may live in a popout document; bind the drag to that
                // document so pointermove/up are heard there, not on the opener.
                const doc = sash.ownerDocument ?? document;
                const iframes = disableIframePointEvents(doc);
                const selection = disableTextSelection(sash);

                const start =
                    this._orientation === Orientation.HORIZONTAL
                        ? event.clientX
                        : event.clientY;
                // only the pointer that started the drag moves, ends or
                // cancels it
                const pointerId = event.pointerId;

                const sashIndex = firstIndex(
                    this.sashes,
                    (s) => s.container === sash
                );

                //
                const sizes = this.viewItems.map((x) => x.size);
                // restored if the drag is cancelled; set only for the views
                // hidden at the start
                const cachedSizesAtStart = this.viewItems.map(
                    (x) => x.cachedVisibleSize
                );
                // a layout mid-drag (a view's constraints changing, an API
                // call) may save the mid-drag sizes as the proportions
                const proportionsAtStart = this._proportions;
                const hiddenProportionsAtStart = this._hiddenProportions;
                // the views inside the views the drag resizes
                const innerLayoutsAtStart = new Map(
                    this.viewItems.map((item) => [
                        item,
                        item.view.captureLayout?.(),
                    ])
                );

                //
                let snapBefore: ISashDragSnapState | undefined;
                let snapAfter: ISashDragSnapState | undefined;
                const upIndexes = range(sashIndex, -1);
                const downIndexes = range(sashIndex + 1, this.viewItems.length);
                const minDeltaUp = upIndexes.reduce(
                    (r, i) => r + (this.viewItems[i].minimumSize - sizes[i]),
                    0
                );
                const maxDeltaUp = upIndexes.reduce(
                    (r, i) =>
                        r + (this.viewItems[i].viewMaximumSize - sizes[i]),
                    0
                );
                const maxDeltaDown =
                    downIndexes.length === 0
                        ? Number.POSITIVE_INFINITY
                        : downIndexes.reduce(
                              (r, i) =>
                                  r +
                                  (sizes[i] - this.viewItems[i].minimumSize),
                              0
                          );
                const minDeltaDown =
                    downIndexes.length === 0
                        ? Number.NEGATIVE_INFINITY
                        : downIndexes.reduce(
                              (r, i) =>
                                  r +
                                  (sizes[i] -
                                      this.viewItems[i].viewMaximumSize),
                              0
                          );
                const minDelta = Math.max(minDeltaUp, minDeltaDown);
                const maxDelta = Math.min(maxDeltaDown, maxDeltaUp);
                const snapBeforeIndex = this.findFirstSnapIndex(upIndexes);
                const snapAfterIndex = this.findFirstSnapIndex(downIndexes);
                if (typeof snapBeforeIndex === 'number') {
                    const snappedViewItem = this.viewItems[snapBeforeIndex];
                    const halfSize = Math.floor(
                        snappedViewItem.viewMinimumSize / 2
                    );

                    snapBefore = {
                        index: snapBeforeIndex,
                        limitDelta: snappedViewItem.visible
                            ? minDelta - halfSize
                            : minDelta + halfSize,
                        size:
                            snappedViewItem.cachedVisibleSize ??
                            snappedViewItem.size,
                    };
                }

                if (typeof snapAfterIndex === 'number') {
                    const snappedViewItem = this.viewItems[snapAfterIndex];
                    const halfSize = Math.floor(
                        snappedViewItem.viewMinimumSize / 2
                    );

                    snapAfter = {
                        index: snapAfterIndex,
                        limitDelta: snappedViewItem.visible
                            ? maxDelta + halfSize
                            : maxDelta - halfSize,
                        size:
                            snappedViewItem.cachedVisibleSize ??
                            snappedViewItem.size,
                    };
                }

                // at most one layout per animation frame: a pointer move only
                // records the latest delta and the frame applies it. The
                // frame comes from the sash's own window (popouts).
                const win = doc.defaultView ?? window;
                let pendingDelta: number | undefined;
                let frame: number | undefined;
                // a frame resized a view, which also lays out the views
                // inside it, even if a later frame put its size back
                let resizedMidDrag = false;

                // A frame lays out only the views it resized or moved. The
                // release lays out every view, and so does a frame that snaps
                // a view, which moves a gap without changing any size.
                const applyDelta = (delta: number, onlyChanged: boolean) => {
                    // once: a size asked for later in the drag stays held
                    if (!this._heldBeforeDrag) {
                        this._heldBeforeDrag = new Map(this._pendingSizes);
                        this._pendingSizes.clear();
                    }
                    const visibleBefore = this.viewItems.map(
                        (item) => item.visible
                    );
                    const shownBefore = this.viewItems.map(shownSize);
                    this.resize(
                        sashIndex,
                        delta,
                        sizes,
                        undefined,
                        undefined,
                        minDelta,
                        maxDelta,
                        snapBefore,
                        snapAfter
                    );
                    this.distributeEmptySpace();
                    const snapped = this.viewItems.some(
                        (item, i) => item.visible !== visibleBefore[i]
                    );
                    resizedMidDrag ||=
                        snapped ||
                        this.viewItems.some(
                            (item, i) => shownSize(item) !== shownBefore[i]
                        );
                    this.layoutViews(
                        snapped || !onlyChanged ? undefined : shownBefore
                    );
                };

                const flush = (onlyChanged: boolean) => {
                    frame = undefined;
                    if (pendingDelta === undefined) {
                        return;
                    }
                    const delta = pendingDelta;
                    pendingDelta = undefined;
                    applyDelta(delta, onlyChanged);
                };

                const onFrame = () => flush(true);

                const onPointerMove = (event: PointerEvent) => {
                    if (event.pointerId !== pointerId) {
                        return;
                    }
                    const current =
                        this._orientation === Orientation.HORIZONTAL
                            ? event.clientX
                            : event.clientY;
                    pendingDelta = current - start;

                    frame ??= win.requestAnimationFrame(onFrame);
                };

                const stop = () => {
                    if (frame !== undefined) {
                        win.cancelAnimationFrame(frame);
                        frame = undefined;
                    }

                    for (const item of this.viewItems) {
                        item.enabled = true;
                    }

                    iframes.release();
                    selection.release();

                    doc.removeEventListener('pointermove', onPointerMove);
                    doc.removeEventListener('pointerup', onPointerUp);
                    doc.removeEventListener('pointercancel', onPointerCancel);
                    doc.removeEventListener('contextmenu', end);
                    doc.removeEventListener('keydown', onKeyDown, true);

                    this._sashDrag = undefined;
                };

                const end = () => {
                    // the release applies the last position at once, so the
                    // final sizes do not wait for a frame
                    if (frame !== undefined) {
                        win.cancelAnimationFrame(frame);
                    }
                    flush(false);
                    stop();

                    // A drag that moved nothing (a click, or each click of a
                    // double-click) is not a resize: nothing is saved or
                    // reported.
                    const moved =
                        this.viewItems.length !== sizes.length ||
                        this.viewItems.some(
                            (item, i) => item.size !== sizes[i]
                        );
                    if (!moved) {
                        restoreHeld();
                        return;
                    }
                    this._heldBeforeDrag = undefined;
                    // a drag that resized something is not the first tap of
                    // a double tap
                    this._sashTaps.reset();

                    this.saveProportions();
                    this._onDidSashEnd.fire(undefined);
                };

                // Escape, or the browser taking the pointer away, puts the
                // views back as they were when the drag started. Nothing is
                // saved or reported.
                const cancel = () => {
                    pendingDelta = undefined;
                    stop();
                    restoreHeld();

                    if (this.viewItems.length !== sizes.length) {
                        // views were added or removed mid-drag
                        return;
                    }

                    const moved = this.viewItems.some(
                        (item, i) =>
                            item.size !== sizes[i] ||
                            item.cachedVisibleSize !== cachedSizesAtStart[i]
                    );
                    if (!moved && !resizedMidDrag) {
                        return;
                    }
                    if (moved) {
                        this._sashTaps.reset();
                    }
                    const shownAtCancel = this.viewItems.map(shownSize);
                    const visibleAtCancel = this.viewItems.map(
                        (item) => item.visible
                    );

                    for (let i = 0; i < this.viewItems.length; i++) {
                        const item = this.viewItems[i];
                        const cachedSize = cachedSizesAtStart[i];
                        if (cachedSize === undefined) {
                            item.setVisible(true);
                            item.size = sizes[i];
                        } else {
                            item.setVisible(false, cachedSize);
                            // showing and hiding it mid-drag through the
                            // API replaces the size it keeps
                            item.setCachedVisibleSize(cachedSize);
                        }
                    }

                    // Laying out by the start proportions fits the start
                    // layout to the splitview, which may have been resized
                    // during the drag. Not through `layout`, which would
                    // apply and drop any held sizes.
                    if (this._proportionalLayout) {
                        this._proportions = proportionsAtStart;
                        this._hiddenProportions = hiddenProportionsAtStart;
                        if (proportionsAtStart) {
                            this.layoutProportionally(
                                proportionsAtStart,
                                this.layoutSize
                            );
                        }
                    }
                    this.distributeEmptySpace();
                    for (const item of this.viewItems) {
                        innerLayoutsAtStart.get(item)?.();
                    }
                    // views whose size and place are unchanged need laying
                    // out again only if they hold views that were put back
                    const unchanged = this.viewItems.every(
                        (item, i) =>
                            item.visible === visibleAtCancel[i] &&
                            shownSize(item) === shownAtCancel[i]
                    );
                    this.layoutViews(
                        unchanged
                            ? this.viewItems.map((item, i) =>
                                  innerLayoutsAtStart.get(item)
                                      ? undefined
                                      : shownAtCancel[i]
                              )
                            : undefined
                    );
                };

                const onPointerUp = (event: PointerEvent) => {
                    if (event.pointerId !== pointerId) {
                        return;
                    }
                    end();
                };

                const onPointerCancel = (event: PointerEvent) => {
                    // e.g. another finger's touch becoming a scroll
                    if (event.pointerId !== pointerId) {
                        return;
                    }
                    cancel();
                };

                const onKeyDown = (event: KeyboardEvent) => {
                    if (event.key !== 'Escape') {
                        return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    cancel();
                };

                this._sashDrag = { end, stop };

                doc.addEventListener('pointermove', onPointerMove);
                doc.addEventListener('pointerup', onPointerUp);
                doc.addEventListener('pointercancel', onPointerCancel);
                doc.addEventListener('contextmenu', end);
                doc.addEventListener('keydown', onKeyDown, true);
            };

            const onDoubleClick = (event: MouseEvent) => {
                this.onSashDoubleClick(sash, event.shiftKey);
            };

            const onContextMenu = (event: MouseEvent) => {
                if (event.defaultPrevented || this._disabled) {
                    return;
                }
                this._sashSettings.openSashMenu?.(this.sashHandle(sash), event);
            };

            sash.addEventListener('pointerdown', onPointerStart);
            sash.addEventListener('dblclick', onDoubleClick);
            sash.addEventListener('contextmenu', onContextMenu);
            const longPress = new LongPressDetector(sash, {
                isEnabled: () => !!this._sashSettings.openSashMenu,
            });

            const sashItem: ISashItem = {
                container: sash,
                disposable: () => {
                    sash.removeEventListener('pointerdown', onPointerStart);
                    sash.removeEventListener('dblclick', onDoubleClick);
                    sash.removeEventListener('contextmenu', onContextMenu);
                    longPress.dispose();
                    this._sashTaps.reset(sash);
                    sash.remove();
                },
            };

            this.sashContainer.appendChild(sash);
            this.sashes.push(sashItem);
        }

        if (!skipLayout && typeof size !== 'number' && size.type === 'exact') {
            this.sizeExactView(index, size);
        }

        if (!skipLayout) {
            // a pending size detached by a skipLayout removal belongs to the
            // view added in its place, which only `layoutAdoptedViews` knows
            this._detachedPendingSize = undefined;
            this.relayout([index]);
        }

        if (
            !skipLayout &&
            typeof size !== 'number' &&
            size.type === 'distribute'
        ) {
            this.distributeViewSizes();
        }

        this._onDidAddView.fire(view);
    }

    /**
     * Shares the space of the nearest visible view on each side of the sash
     * at `sashIndex` evenly between them, within their limits, and reports
     * it as a finished sash drag would: one layout, the proportions saved,
     * and `onDidSashEnd`. Does nothing when the splitview is disabled
     * (locked) or either view can't be resized.
     *
     * @returns whether any size changed
     */
    evenSashNeighbours(sashIndex: number): boolean {
        if (!this.canUseSash(sashIndex)) {
            return false;
        }

        const isFlexible = (item: ViewItem) =>
            item.maximumSize - item.minimumSize > 0;
        const isNeighbour = this._skipFixedSashNeighbours
            ? (item: ViewItem) => item.visible && isFlexible(item)
            : (item: ViewItem) => item.visible;

        const before = this.findView(sashIndex, -1, isNeighbour);
        const after = this.findView(sashIndex + 1, 1, isNeighbour);
        if (!before || !after) {
            return false;
        }

        if (!isFlexible(before) || !isFlexible(after)) {
            return false;
        }

        const total = before.size + after.size;
        // `before` takes half, inside its own limits and inside what
        // `after`'s limits leave it
        const lower = Math.max(before.minimumSize, total - after.maximumSize);
        const upper = Math.min(before.maximumSize, total - after.minimumSize);
        if (lower > upper) {
            return false;
        }
        const size = clamp(this.roundToExtent(total / 2), lower, upper);
        if (size === before.size) {
            return false;
        }

        before.size = size;
        after.size = total - size;

        this.layoutViews();
        this.saveProportions();
        this._onDidSashEnd.fire(undefined);
        return true;
    }

    /**
     * Gives every resizable view an even share of the space, as
     * {@link distributeViewSizes} does, and reports it as a finished sash
     * drag would. Fixed-size and hidden views keep their size. Does nothing
     * when the splitview is disabled (locked).
     *
     * @returns whether any size changed
     */
    distributeSashViews(): boolean {
        if (!this.canUseSash(0)) {
            return false;
        }

        const previous = this.viewItems.map((item) => item.size);
        this.distributeViewSizes();
        const changed = this.viewItems.some(
            (item, i) => item.size !== previous[i]
        );
        if (changed) {
            this._onDidSashEnd.fire(undefined);
        }
        return changed;
    }

    /**
     * Moves the sash at `sashIndex` by `delta` pixels, as far as the views'
     * limits allow, and reports it as a finished drag would.
     *
     * @returns whether any size changed
     */
    moveSash(sashIndex: number, delta: number): boolean {
        if (!this.canUseSash(sashIndex)) {
            return false;
        }
        const sizes = this.viewItems.map((item) => item.size);
        this.resize(sashIndex, delta, sizes);
        this.distributeEmptySpace();
        if (this.viewItems.every((item, i) => item.size === sizes[i])) {
            return false;
        }
        // the sizes shown replace any size asked for earlier
        this._pendingSizes.clear();
        this.layoutViews();
        this.saveProportions();
        this._onDidSashEnd.fire(undefined);
        return true;
    }

    private sashHandle(sash: HTMLElement): SashHandle {
        const isVisible = (item: ViewItem) => item.visible;
        // read at each use: views may come and go while a menu is open
        const index = () =>
            firstIndex(this.sashes, (s) => s.container === sash);
        return {
            orientation: this._orientation,
            before: this.findView(index(), -1, isVisible)?.view,
            after: this.findView(index() + 1, 1, isVisible)?.view,
            move: (delta) => this.moveSash(index(), delta),
            even: () => this.evenSashNeighbours(index()),
        };
    }

    private canUseSash(sashIndex: number): boolean {
        return (
            !this._disabled && sashIndex >= 0 && sashIndex < this.sashes.length
        );
    }

    private findView(
        from: number,
        step: 1 | -1,
        matches: (item: ViewItem) => boolean
    ): ViewItem | undefined {
        for (let i = from; i >= 0 && i < this.viewItems.length; i += step) {
            if (matches(this.viewItems[i])) {
                return this.viewItems[i];
            }
        }
        return undefined;
    }

    /** @returns whether any size changed */
    private onSashDoubleClick(sash: HTMLElement, shiftKey: boolean): boolean {
        if (this._sashSettings.disableSashDoubleClick) {
            return false;
        }
        if (shiftKey) {
            return this.distributeSashViews();
        }
        return this.evenSashNeighbours(
            firstIndex(this.sashes, (s) => s.container === sash)
        );
    }

    distributeViewSizes(): void {
        // an even share replaces any size asked for earlier
        this._pendingSizes.clear();
        this._heldBeforeDrag?.clear();

        const flexibleViewItems: ViewItem[] = [];
        let flexibleSize = 0;
        let fixedSize = 0;

        for (const item of this.viewItems) {
            if (item.maximumSize - item.minimumSize > 0) {
                flexibleViewItems.push(item);
                flexibleSize += item.size;
            } else {
                fixedSize += item.size;
            }
        }

        if (flexibleViewItems.length === 0) {
            return;
        }

        // Share the space the gaps leave once it is known; before the first
        // layout only the views' own sizes say how much there is.
        const available =
            this._size > 0
                ? Math.max(0, this.layoutSize - fixedSize)
                : flexibleSize;
        const size = Math.floor(available / flexibleViewItems.length);

        for (const item of flexibleViewItems) {
            item.size = clamp(size, item.minimumSize, item.maximumSize);
        }

        const indexes = range(this.viewItems.length);
        const lowPriorityIndexes = indexes.filter(
            (i) => this.viewItems[i].priority === LayoutPriority.Low
        );
        const highPriorityIndexes = indexes.filter(
            (i) => this.viewItems[i].priority === LayoutPriority.High
        );

        this.relayout(lowPriorityIndexes, highPriorityIndexes);
    }

    public removeView(
        index: number,
        sizing?: Sizing,
        skipLayout = false
    ): IView {
        const addOnlyName = sizing && ADD_ONLY_SIZING_NAMES[sizing.type];
        if (addOnlyName) {
            throw new Error(
                `dockview: Sizing.${addOnlyName} only applies to addView`
            );
        }
        if (sizing?.type === 'adjacent' && skipLayout) {
            throw new Error('dockview: Sizing.Adjacent requires a layout');
        }
        this._changes++;

        const viewItem = this.viewItems.splice(index, 1)[0];
        viewItem.dispose();
        this.detachPendingSize(viewItem, skipLayout);
        if (viewItem === this._maximizedItem) {
            this._maximizedItem = undefined;
            this.element.classList.remove('dv-splitview-maximized');
        }

        if (this.viewItems.length >= 1) {
            const sashIndex = Math.max(index - 1, 0);
            const sashItem = this.sashes.splice(sashIndex, 1)[0];
            sashItem.disposable();
        }

        if (sizing?.type === 'adjacent') {
            // grown before the relayout, which clamps it to its constraints;
            // a visible view also takes one gap with it
            const neighbour = this.findAdjacentVisibleView(index);
            if (neighbour) {
                neighbour.size +=
                    viewItem.size + (viewItem.visible ? this._margin : 0);
            }
        }

        if (!skipLayout) {
            this.relayout();
        }

        if (sizing?.type === 'distribute') {
            this.distributeViewSizes();
        }

        this._onDidRemoveView.fire(viewItem.view);

        return viewItem.view;
    }

    private findAdjacentVisibleView(index: number): ViewItem | undefined {
        for (let i = index - 1; i >= 0; i--) {
            if (this.viewItems[i].visible) {
                return this.viewItems[i];
            }
        }
        for (let i = index; i < this.viewItems.length; i++) {
            if (this.viewItems[i].visible) {
                return this.viewItems[i];
            }
        }
        return undefined;
    }

    getViewCachedVisibleSize(index: number): number | undefined {
        if (index < 0 || index >= this.viewItems.length) {
            throw new Error('Index out of bounds');
        }

        const viewItem = this.viewItems[index];
        return viewItem.cachedVisibleSize;
    }

    public moveView(from: number, to: number): void {
        const cachedVisibleSize = this.getViewCachedVisibleSize(from);
        const sizing =
            cachedVisibleSize === undefined
                ? this.getViewSize(from)
                : Sizing.Invisible(cachedVisibleSize);
        const view = this.removeView(from, undefined, true);
        const pending = this._detachedPendingSize;
        this._detachedPendingSize = undefined;
        this.addView(view, sizing, to);
        if (pending !== undefined) {
            this._pendingSizes.set(this.viewItems[to], pending);
        }
    }

    public layout(size: number, orthogonalSize: number): void {
        const previousSize = Math.max(this.layoutSize, this._contentSize);
        this.size = size;
        this.orthogonalSize = orthogonalSize;

        if (this._pendingSizes.size > 0 && !this.isUndersized) {
            this.applyPendingSizes();
        }

        // views added with `skipLayout` have no proportions yet; adopt their
        // current sizes before laying out
        if (!this._proportions) {
            this.saveProportions();
        }

        // the views share what is left once the gaps are taken out
        const available = this.layoutSize;

        if (this.proportions) {
            this.layoutProportionally(this.proportions, available);
        } else {
            const indexes = range(this.viewItems.length);
            const lowPriorityIndexes = indexes.filter(
                (i) => this.viewItems[i].priority === LayoutPriority.Low
            );
            const highPriorityIndexes = indexes.filter(
                (i) => this.viewItems[i].priority === LayoutPriority.High
            );

            this.resize(
                this.viewItems.length - 1,
                available - previousSize,
                undefined,
                lowPriorityIndexes,
                highPriorityIndexes
            );
        }

        this.distributeEmptySpace();
        this.layoutViews(undefined, true);
    }

    /**
     * Shares `available` out between the views that have a proportion; the
     * others (hidden views) keep their size and are taken off the top.
     */
    private layoutProportionally(
        proportions: (number | undefined)[],
        available: number
    ): void {
        let total = 0;

        for (let i = 0; i < this.viewItems.length; i++) {
            const proportion = proportions[i];

            if (typeof proportion === 'number') {
                total += proportion;
            } else {
                available -= this.viewItems[i].size;
            }
        }

        if (total <= 0) {
            return;
        }

        for (let i = 0; i < this.viewItems.length; i++) {
            const item = this.viewItems[i];
            const proportion = proportions[i];

            if (typeof proportion !== 'number') {
                this.rescaleHiddenView(i, available / total);
                continue;
            }

            const target = (proportion * available) / total;
            // a layout that leaves a view its room leaves it its size:
            // rounding only when the size changes keeps a restored layout on
            // the numbers it was saved with
            const size =
                Math.abs(target - item.size) < 1e-6
                    ? item.size
                    : this.roundToExtent(target);
            item.size = clamp(size, item.minimumSize, item.maximumSize);
        }
    }

    /**
     * Sets a hidden view's stored size to its saved share of `content`, the
     * space the proportioned views are laid out in, so that it shrinks and
     * grows with the container while hidden. Each layout starts from the
     * saved share rather than the last stored size, so repeated small
     * resizes do not round it away. Like a shown view's size, it is rounded
     * on the extent it would persist with: its size plus the gap share it
     * would take among the shown views.
     */
    private rescaleHiddenView(index: number, content: number): void {
        const item = this.viewItems[index];
        const proportion = this._hiddenProportions?.[index];

        if (item.visible || typeof proportion !== 'number') {
            return;
        }

        const target = proportion * content;
        if (Math.abs(target - (item.cachedVisibleSize ?? 0)) < 1e-6) {
            return;
        }

        const n = this.visibleViewCount + 1;
        const share = this.gapsSize(n) / n;
        item.setCachedVisibleSize(
            Math.max(1, Math.round(target + share) - share)
        );
    }

    /**
     * Lays the views out from their sizes after views were added at
     * `indexes` with `skipLayout`, in place of a view that was removed the
     * same way. Room the views leave, when they were adopted hidden, or
     * need, when a shown view replaces a hidden one, is shared out as hiding
     * or showing a view there would share it: by the views other than
     * those, the last first, or under `visibilityDistribution:
     * 'proportional'` by every visible view in proportion to its size.
     */
    public layoutAdoptedViews(
        indexes: number[],
        pendingSizes: (number | undefined)[] = []
    ): void {
        this.adoptPendingSizes(indexes, pendingSizes);

        if (this._visibilityDistribution === 'proportional') {
            this.distributeProportionally(indexes[0]);
        }
        this.relayout(indexes);
    }

    /**
     * Carries held sizes over to the views adopted at `indexes`
     * (`pendingSizes`, in the same order). If they hold none, a size the
     * removed view held is shared among the shown ones by their sizes.
     */
    private adoptPendingSizes(
        indexes: number[],
        pendingSizes: (number | undefined)[]
    ): void {
        const detached = this._detachedPendingSize;
        this._detachedPendingSize = undefined;

        const shown = indexes
            .map((i) => this.viewItems[i])
            .filter((item) => item?.visible);

        if (pendingSizes.some((size) => size !== undefined)) {
            for (let k = 0; k < indexes.length; k++) {
                const item = this.viewItems[indexes[k]];
                const size = pendingSizes[k];
                if (item?.visible && size !== undefined) {
                    this._pendingSizes.set(item, size);
                }
            }
            return;
        }

        if (detached === undefined || shown.length === 0) {
            return;
        }
        const room = Math.max(0, detached - this._margin * (shown.length - 1));
        const total = shown.reduce((sum, item) => sum + item.size, 0);
        for (const item of shown) {
            const share =
                total > 0 ? (room * item.size) / total : room / shown.length;
            this._pendingSizes.set(
                item,
                clamp(share, item.minimumSize, item.maximumSize)
            );
        }
    }

    /** The size held for the view at `index`, if any. */
    getViewPendingSize(index: number): number | undefined {
        const item = this.viewItems[index];
        return item ? this._pendingSizes.get(item) : undefined;
    }

    /**
     * Makes room for the view just added at `index` at its own size. The
     * space comes from the reference view (`referenceIndex`, counted before
     * the insert) first, then in `neighbourOrder`.
     */
    private takeSpaceForView(index: number, referenceIndex?: number): void {
        // the other views give only what the new view can keep
        const added = this.viewItems[index];
        added.size = clamp(added.size, added.minimumSize, added.maximumSize);

        const count = this.viewItems.length;
        let reference = index - 1;
        if (referenceIndex !== undefined) {
            reference =
                referenceIndex >= index ? referenceIndex + 1 : referenceIndex;
        }
        if (reference < 0 || reference >= count || reference === index) {
            reference = index + 1 < count ? index + 1 : index - 1;
        }

        this.distributeDelta([...this.neighbourOrder(index, reference), index]);
    }

    /**
     * Gives the view at `index` its current size. The difference comes from
     * (or goes to) the view after it first, then in `neighbourOrder`; the
     * view itself gives back only what the others can't absorb.
     */
    private takeSpaceFromNeighbours(index: number): void {
        const first = index + 1 < this.viewItems.length ? index + 1 : index - 1;
        this.distributeDelta([...this.neighbourOrder(index, first), index]);
    }

    /**
     * The visible views other than `index`, in the order they give or take
     * space for it: `first`, then the others nearest first (hidden views
     * between do not count), alternating sides starting on `first`'s side.
     * Views with a high layout priority come first and those with a low one
     * last.
     */
    private neighbourOrder(index: number, first: number): number[] {
        const step = first < index ? -1 : 1;
        const shown = range(this.viewItems.length).filter(
            (i) => i === index || this.viewItems[i].visible
        );
        const position = shown.indexOf(index);

        const order: number[] = [];
        for (let distance = 1; distance < shown.length; distance++) {
            for (const side of [step, -step]) {
                const i = position + side * distance;
                if (i >= 0 && i < shown.length) {
                    order.push(shown[i]);
                }
            }
        }
        // `first` leads, even when it is not adjacent
        const at = order.indexOf(first);
        if (at > 0) {
            order.splice(at, 1);
            order.unshift(first);
        }

        const priorityOf = (i: number) =>
            this.viewItems[i].priority ?? LayoutPriority.Normal;
        return [
            ...order.filter((i) => priorityOf(i) === LayoutPriority.High),
            ...order.filter(
                (i) =>
                    priorityOf(i) !== LayoutPriority.High &&
                    priorityOf(i) !== LayoutPriority.Low
            ),
            ...order.filter((i) => priorityOf(i) === LayoutPriority.Low),
        ];
    }

    /**
     * Gives the view just added at `index` its exact size, or holds it while
     * the splitview is too small.
     */
    private sizeExactView(index: number, sizing: ExactSizing): void {
        if (!this.isUndersized) {
            this.takeSpaceForView(index, sizing.index);
            return;
        }
        const item = this.viewItems[index];
        this._pendingSizes.set(
            item,
            clamp(sizing.size, item.minimumSize, item.maximumSize)
        );
    }

    /**
     * Holds `size` for `item` until the first layout that fits while the
     * splitview is too small, or drops any size held for it when the size
     * applies now, so a stale one cannot override it later.
     */
    private holdSize(item: ViewItem, size: number): void {
        if (this.isUndersized && item.visible) {
            this._pendingSizes.set(
                item,
                clamp(size, item.minimumSize, item.maximumSize)
            );
        } else {
            this.dropHeld(item);
        }
    }

    /** Drops the size held for `item`, during a sash drag too. */
    private dropHeld(item: ViewItem): void {
        this._pendingSizes.delete(item);
        this._heldBeforeDrag?.delete(item);
    }

    /**
     * Drops a removed view's held size, or keeps it for the view a
     * `skipLayout` removal is followed by.
     */
    private detachPendingSize(item: ViewItem, skipLayout: boolean): void {
        this._detachedPendingSize = skipLayout
            ? this._pendingSizes.get(item)
            : undefined;
        this._pendingSizes.delete(item);
    }

    /**
     * Gives each held view its size and shares the rest among the other
     * visible views by proportion. What limits leave over goes to the views
     * without a held size first.
     */
    private applyPendingSizes(): void {
        const available = this.layoutSize;
        const held: number[] = [];
        const others: number[] = [];
        let heldTotal = 0;

        for (let i = 0; i < this.viewItems.length; i++) {
            const item = this.viewItems[i];
            if (!item.visible) {
                continue;
            }
            const pending = this._pendingSizes.get(item);
            if (pending === undefined) {
                others.push(i);
                continue;
            }
            item.size = clamp(pending, item.minimumSize, item.maximumSize);
            heldTotal += item.size;
            held.push(i);
        }
        this._pendingSizes.clear();

        const weights = others.map(
            (i) => this._proportions?.[i] ?? this.viewItems[i].size
        );
        const weightTotal = weights.reduce((r, w) => r + w, 0);
        const remainder = Math.max(0, available - heldTotal);

        for (let k = 0; k < others.length; k++) {
            const item = this.viewItems[others[k]];
            const share =
                weightTotal > 0
                    ? (remainder * weights[k]) / weightTotal
                    : remainder / others.length;
            item.size = clamp(
                this.roundToExtent(share),
                item.minimumSize,
                item.maximumSize
            );
        }

        this.distributeDelta([
            ...[...others].reverse(),
            ...[...held].reverse(),
        ]);

        // the held sizes are now real: keep them as proportions
        this._proportions = undefined;
        this.saveProportions();
    }

    /**
     * Gives the room the views leave (or takes what they lack) to the views
     * at `indexes`, in that order, each within its limits.
     */
    private distributeDelta(indexes: number[]): void {
        let emptyDelta = this.layoutSize;
        for (const item of this.viewItems) {
            emptyDelta -= item.size;
        }

        for (
            let i = 0;
            Math.abs(emptyDelta) > 1e-6 && i < indexes.length;
            i++
        ) {
            const item = this.viewItems[indexes[i]];
            if (!item.visible) {
                continue;
            }
            const size = clamp(
                item.size + emptyDelta,
                item.minimumSize,
                item.maximumSize
            );
            emptyDelta -= size - item.size;
            item.size = size;
        }
    }

    private relayout(
        lowPriorityIndexes?: number[],
        highPriorityIndexes?: number[]
    ): void {
        const contentSize = this.viewItems.reduce((r, i) => r + i.size, 0);

        this.resize(
            this.viewItems.length - 1,
            this.layoutSize - contentSize,
            undefined,
            lowPriorityIndexes,
            highPriorityIndexes
        );
        this.distributeEmptySpace();
        this.layoutViews();
        this.saveProportions();
    }

    /**
     * Shares the space the view at `index` freed by hiding, or took by
     * showing, among the other visible views in proportion to their sizes.
     * What their minimum and maximum sizes, and rounding, leave over is for
     * `distributeEmptySpace` to place.
     */
    private distributeProportionally(index: number): void {
        let contentSize = 0;
        for (const item of this.viewItems) {
            contentSize += item.size;
        }
        const emptyDelta = this.layoutSize - contentSize;

        if (Math.abs(emptyDelta) < 1e-6) {
            return;
        }

        const others = this.viewItems.filter(
            (item, i) => i !== index && item.visible
        );
        const othersSize = others.reduce((total, item) => total + item.size, 0);

        if (othersSize <= 0) {
            return;
        }

        for (const item of others) {
            const target = item.size + (emptyDelta * item.size) / othersSize;
            item.size = clamp(
                this.roundToExtent(target),
                item.minimumSize,
                item.maximumSize
            );
        }
    }

    private distributeEmptySpace(lowPriorityIndex?: number): void {
        let contentSize = 0;
        for (const item of this.viewItems) {
            contentSize += item.size;
        }
        const emptyDelta = this.layoutSize - contentSize;

        // nothing to redistribute — bail before allocating any index bookkeeping
        // (`distributeDelta` would no-op anyway). Common on frames where the
        // content already fills the container exactly; fractional sizes
        // (a whole extent less its gap share) leave a float residue that is
        // not worth moving.
        if (Math.abs(emptyDelta) < 1e-6) {
            return;
        }

        const indexes = range(this.viewItems.length - 1, -1);

        // Only partition by priority when some view actually declares a
        // non-Normal priority. The common case has none, so we skip the two
        // `.filter` allocations and the reorder passes and keep `indexes` in
        // its natural order — behaviourally identical to filtering out nothing.
        let hasPriority = false;
        for (const item of this.viewItems) {
            if (
                item.priority === LayoutPriority.Low ||
                item.priority === LayoutPriority.High
            ) {
                hasPriority = true;
                break;
            }
        }

        if (hasPriority) {
            const lowPriorityIndexes = indexes.filter(
                (i) => this.viewItems[i].priority === LayoutPriority.Low
            );
            const highPriorityIndexes = indexes.filter(
                (i) => this.viewItems[i].priority === LayoutPriority.High
            );

            for (const index of highPriorityIndexes) {
                pushToStart(indexes, index);
            }

            for (const index of lowPriorityIndexes) {
                pushToEnd(indexes, index);
            }
        }

        if (typeof lowPriorityIndex === 'number') {
            pushToEnd(indexes, lowPriorityIndex);
        }

        this.distributeDelta(indexes);
    }

    private rescaleViews(size: number): void {
        let contentSize = 0;
        for (const item of this.viewItems) {
            contentSize += item.size;
        }

        if (size <= 0 || contentSize <= 0) {
            return;
        }

        const factor = size / contentSize;
        let rescaledSize = 0;
        for (const item of this.viewItems) {
            item.scale(factor);
            rescaledSize += item.size;
        }
        this._contentSize = rescaledSize;
    }

    private saveProportions(): void {
        if (!this.proportionalLayout) {
            return;
        }

        // `_contentSize` is only refreshed by `layoutViews`, so it is stale
        // for views added with `skipLayout` that are not yet laid out
        let contentSize = 0;
        for (const item of this.viewItems) {
            contentSize += item.size;
        }

        if (contentSize > 0) {
            this._proportions = this.viewItems.map((i) =>
                i.visible ? i.size / contentSize : undefined
            );
            this._hiddenProportions = this.viewItems.map((i) =>
                i.visible || i.cachedVisibleSize === undefined
                    ? undefined
                    : i.cachedVisibleSize / contentSize
            );
        }
    }

    /**
     * Positions the views along the axis with a fixed gap of `margin`
     * between each pair of visible views, and lays out each view. A view's
     * stored size is its rendered size; the gaps belong to no view. A sash
     * sits centred in the gap that follows its view.
     *
     * With `previousSizes` (from {@link shownSize}, same views visible),
     * views whose size and position are unchanged are skipped, except those
     * with no previous size. A view that only moves is still laid out, so
     * content over it (`renderer: 'always'`) follows. `fromLayout` marks
     * the layout `layout` makes.
     */
    private layoutViews(
        previousSizes?: (number | undefined)[],
        fromLayout = false
    ): void {
        if (!fromLayout) {
            this._changes++;
        }
        // single pass to derive content size and the visible-view count
        let contentSize = 0;
        for (const item of this.viewItems) {
            contentSize += item.size;
        }
        this._contentSize = contentSize;

        this.updateSashEnablement();

        if (this.viewItems.length === 0) {
            return;
        }

        const sashWidth = 4; // hardcoded in css

        // where the previous view ended; the next visible view starts a gap
        // after it
        let end = 0;
        let visibleViewsBefore = 0;
        // how far the start of the current view has moved since
        // `previousSizes` (the gaps are unchanged, so only sizes count)
        let shift = 0;

        this.viewItems.forEach((view, i) => {
            const size = view.visible ? view.size : 0;
            const offset =
                view.visible && visibleViewsBefore > 0
                    ? end + this._margin
                    : end;

            if (i < this.viewItems.length - 1) {
                const sashPosition = view.visible
                    ? offset + size - sashWidth / 2 + this._margin / 2
                    : offset;

                const sash = this.sashes[i];

                if (this._orientation === Orientation.HORIZONTAL) {
                    setSashPosition(sash, `${sashPosition}px`, `0px`);
                }
                if (this._orientation === Orientation.VERTICAL) {
                    setSashPosition(sash, `0px`, `${sashPosition}px`);
                }
            }

            this.positionContainer(view, size, offset);

            const previousSize = previousSizes?.[i];
            if (previousSize !== size || shift !== 0) {
                view.view.layout(size, this._orthogonalSize);
            }
            if (previousSize !== undefined) {
                shift += size - previousSize;
            }

            end = offset + size;
            if (view.visible) {
                visibleViewsBefore++;
            }
        });
    }

    /**
     * Places a view's container (diffed against the last write: most views
     * don't move on a given frame). A maximised view covers the splitview
     * whatever its size, unless it is hidden.
     */
    private positionContainer(
        view: ViewItem,
        size: number,
        offset: number
    ): void {
        const maximized = view === this._maximizedItem && view.visible;
        const extent = maximized ? '100%' : `${size}px`;
        const start = maximized ? '0px' : `${offset}px`;
        if (this._orientation === Orientation.HORIZONTAL) {
            view.setContainerGeometry('width', extent);
            view.setContainerGeometry('left', start);
            view.setContainerGeometry('top', '');
            view.setContainerGeometry('height', '');
        } else {
            view.setContainerGeometry('height', extent);
            view.setContainerGeometry('top', start);
            view.setContainerGeometry('width', '');
            view.setContainerGeometry('left', '');
        }
    }

    private findFirstSnapIndex(indexes: number[]): number | undefined {
        for (const index of indexes) {
            const viewItem = this.viewItems[index];

            if (!viewItem.visible) {
                continue;
            }

            if (viewItem.snap) {
                return index;
            }
        }

        for (const index of indexes) {
            const viewItem = this.viewItems[index];

            if (
                viewItem.visible &&
                viewItem.maximumSize - viewItem.minimumSize > 0
            ) {
                return undefined;
            }

            if (!viewItem.visible && viewItem.snap) {
                return index;
            }
        }

        return undefined;
    }

    private updateSashEnablement(): void {
        // nothing to enable/disable when there are no sashes (e.g. a splitview
        // holding a single view — very common for single-tab groups). Bailing
        // here avoids building the collapses/expands arrays every layout frame.
        if (this.sashes.length === 0) {
            return;
        }

        let previous = false;
        const collapsesDown = this.viewItems.map(
            (i) => (previous = i.size - i.minimumSize > 0 || previous)
        );

        previous = false;
        const expandsDown = this.viewItems.map(
            (i) => (previous = i.maximumSize - i.size > 0 || previous)
        );

        const reverseViews = [...this.viewItems].reverse();
        previous = false;
        const collapsesUp = reverseViews
            .map((i) => (previous = i.size - i.minimumSize > 0 || previous))
            .reverse();

        previous = false;
        const expandsUp = reverseViews
            .map((i) => (previous = i.maximumSize - i.size > 0 || previous))
            .reverse();

        let position = 0;
        for (let index = 0; index < this.sashes.length; index++) {
            const sash = this.sashes[index];
            const viewItem = this.viewItems[index];
            position += viewItem.size;

            const min = !(collapsesDown[index] && expandsUp[index + 1]);
            const max = !(expandsDown[index] && collapsesUp[index + 1]);

            if (min && max) {
                const upIndexes = range(index, -1);
                const downIndexes = range(index + 1, this.viewItems.length);
                const snapBeforeIndex = this.findFirstSnapIndex(upIndexes);
                const snapAfterIndex = this.findFirstSnapIndex(downIndexes);

                const snappedBefore =
                    typeof snapBeforeIndex === 'number' &&
                    !this.viewItems[snapBeforeIndex].visible;
                const snappedAfter =
                    typeof snapAfterIndex === 'number' &&
                    !this.viewItems[snapAfterIndex].visible;

                if (
                    snappedBefore &&
                    collapsesUp[index] &&
                    (position > 0 || this.startSnappingEnabled)
                ) {
                    this.updateSash(sash, SashState.MINIMUM);
                } else if (
                    snappedAfter &&
                    collapsesDown[index] &&
                    (position < this._contentSize || this.endSnappingEnabled)
                ) {
                    this.updateSash(sash, SashState.MAXIMUM);
                } else {
                    this.updateSash(sash, SashState.DISABLED);
                }
            } else if (min && !max) {
                this.updateSash(sash, SashState.MINIMUM);
            } else if (!min && max) {
                this.updateSash(sash, SashState.MAXIMUM);
            } else {
                this.updateSash(sash, SashState.ENABLED);
            }
        }
    }

    private updateSash(sash: ISashItem, state: SashState): void {
        toggleClass(
            sash.container,
            'dv-disabled',
            state === SashState.DISABLED
        );
        toggleClass(sash.container, 'dv-enabled', state === SashState.ENABLED);
        toggleClass(sash.container, 'dv-maximum', state === SashState.MAXIMUM);
        toggleClass(sash.container, 'dv-minimum', state === SashState.MINIMUM);
    }

    private readonly resize = (
        index: number,
        delta: number,
        sizes: number[] = this.viewItems.map((x) => x.size),
        lowPriorityIndexes?: number[],
        highPriorityIndexes?: number[],
        overloadMinDelta: number = Number.NEGATIVE_INFINITY,
        overloadMaxDelta: number = Number.POSITIVE_INFINITY,
        snapBefore?: ISashDragSnapState,
        snapAfter?: ISashDragSnapState
    ): number => {
        if (index < 0 || index > this.viewItems.length) {
            return 0;
        }

        const upIndexes = range(index, -1);
        const downIndexes = range(index + 1, this.viewItems.length);
        //
        if (highPriorityIndexes) {
            for (const i of highPriorityIndexes) {
                pushToStart(upIndexes, i);
                pushToStart(downIndexes, i);
            }
        }

        if (lowPriorityIndexes) {
            for (const i of lowPriorityIndexes) {
                pushToEnd(upIndexes, i);
                pushToEnd(downIndexes, i);
            }
        }
        // The delta loops below index `viewItems`/`sizes` through
        // `upIndexes`/`downIndexes` inline rather than materialising
        // `upItems`/`upSizes`/`downItems`/`downSizes` as four parallel arrays —
        // this runs on every sash-drag pointermove and resize frame, so it avoids
        // four allocations per call.
        const minDeltaUp = upIndexes.reduce(
            (_, i) => _ + this.viewItems[i].minimumSize - sizes[i],
            0
        );
        const maxDeltaUp = upIndexes.reduce(
            (_, i) => _ + this.viewItems[i].maximumSize - sizes[i],
            0
        );
        //
        const maxDeltaDown =
            downIndexes.length === 0
                ? Number.POSITIVE_INFINITY
                : downIndexes.reduce(
                      (_, i) => _ + sizes[i] - this.viewItems[i].minimumSize,

                      0
                  );
        const minDeltaDown =
            downIndexes.length === 0
                ? Number.NEGATIVE_INFINITY
                : downIndexes.reduce(
                      (_, i) => _ + sizes[i] - this.viewItems[i].maximumSize,
                      0
                  );
        //
        const minDelta = Math.max(minDeltaUp, minDeltaDown);
        const maxDelta = Math.min(maxDeltaDown, maxDeltaUp);
        //
        let snapped = false;
        if (snapBefore) {
            const snapView = this.viewItems[snapBefore.index];
            const visible = delta >= snapBefore.limitDelta;
            snapped = visible !== snapView.visible;
            snapView.setVisible(visible, snapBefore.size);
        }

        if (!snapped && snapAfter) {
            const snapView = this.viewItems[snapAfter.index];
            const visible = delta < snapAfter.limitDelta;
            snapped = visible !== snapView.visible;
            snapView.setVisible(visible, snapAfter.size);
        }

        if (snapped) {
            return this.resize(
                index,
                delta,
                sizes,
                lowPriorityIndexes,
                highPriorityIndexes,
                overloadMinDelta,
                overloadMaxDelta
            );
        }
        //
        const tentativeDelta = clamp(delta, minDelta, maxDelta);
        let actualDelta = 0;
        //
        let deltaUp = tentativeDelta;

        for (const upIndex of upIndexes) {
            const item = this.viewItems[upIndex];
            const priorSize = sizes[upIndex];
            const size = clamp(
                priorSize + deltaUp,
                item.minimumSize,
                item.maximumSize
            );
            const viewDelta = size - priorSize;

            actualDelta += viewDelta;
            deltaUp -= viewDelta;
            item.size = size;
        }
        //
        let deltaDown = actualDelta;
        for (const downIndex of downIndexes) {
            const item = this.viewItems[downIndex];
            const priorSize = sizes[downIndex];
            const size = clamp(
                priorSize - deltaDown,
                item.minimumSize,
                item.maximumSize
            );
            const viewDelta = size - priorSize;

            deltaDown += viewDelta;
            item.size = size;
        }
        //
        return delta;
    };

    private createViewContainer(): HTMLElement {
        const element = document.createElement('div');
        element.className = 'dv-view-container';
        return element;
    }

    private createSashContainer(): HTMLElement {
        const element = document.createElement('div');
        element.className = 'dv-sash-container';
        return element;
    }

    private createContainer(): HTMLElement {
        const element = document.createElement('div');
        const orientationClassname =
            this._orientation === Orientation.HORIZONTAL
                ? 'dv-horizontal'
                : 'dv-vertical';
        element.className = `dv-split-view-container ${orientationClassname}`;
        return element;
    }

    public dispose(): void {
        this._sashDrag?.stop();

        this._onDidSashEnd.dispose();
        this._onDidAddView.dispose();
        this._onDidRemoveView.dispose();

        for (let i = 0; i < this.element.children.length; i++) {
            if (this.element.children.item(i) === this.element) {
                this.element.remove();
                break;
            }
        }

        for (const viewItem of this.viewItems) {
            viewItem.dispose();
        }

        this.element.remove();
    }
}
