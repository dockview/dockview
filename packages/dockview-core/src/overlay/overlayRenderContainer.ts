import { DragAndDropObserver } from '../dnd/dnd';
import { Droptarget } from '../dnd/droptarget';
import { getDomNodePagePosition, toggleClass } from '../dom';
import {
    CompositeDisposable,
    Disposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import { RunOnceScheduler } from '../runOnceScheduler';
import { IDockviewPanel } from '../dockview/dockviewPanel';
import { DockviewComponent } from '../dockview/dockviewComponent';
import { Event } from '../events';
import { Size } from '../types';

class PositionCache {
    /**
     * A WeakMap so an entry never extends the lifetime of its element: entries
     * are only ever read back within the frame they were written (`frameId`
     * guard below), so once an element is detached — `detatch()`, `fromJSON`,
     * group disposal — its entry is garbage. A strong `Map` here retained the
     * detached panel/group DOM (and, through parent pointers, the whole
     * previous layout tree) for the lifetime of the component (#1596).
     */
    private readonly cache = new WeakMap<
        Element,
        {
            rect: { left: number; top: number; width: number; height: number };
            frameId: number;
        }
    >();
    private currentFrameId = 0;
    private readonly _nextFrame = new RunOnceScheduler(
        () => this.invalidate(),
        'frame'
    );

    getPosition(element: Element): {
        left: number;
        top: number;
        width: number;
        height: number;
    } {
        const cached = this.cache.get(element);
        if (cached?.frameId === this.currentFrameId) {
            return cached.rect;
        }

        this._nextFrame.schedule();
        const rect = getDomNodePagePosition(element);
        this.cache.set(element, { rect, frameId: this.currentFrameId });
        return rect;
    }

    invalidate(): void {
        this.currentFrameId++;
    }

    dispose(): void {
        this._nextFrame.dispose();
    }
}

/**
 * - `'onlyWhenVisible'`: the content's element is in the DOM only while the
 *   panel is shown.
 * - `'always'`: the content's element stays in the DOM, in an overlay, while
 *   the panel is hidden.
 * - `'lazy'`: like `'always'`, but the content is created the first time the
 *   panel is shown. Needs dockview-enterprise; without it, the same as
 *   `'always'`.
 */
export type DockviewPanelRenderer = 'onlyWhenVisible' | 'always' | 'lazy';

export interface IRenderable {
    readonly element: HTMLElement;
    readonly dropTarget: Droptarget;
    /**
     * The container's content box as computed by the layout engine, or
     * `undefined` before its first layout. Overlays take their size from these
     * numbers (a style write, no DOM read); only their position is measured.
     */
    readonly dimensions: Size | undefined;
    readonly onDidDimensionsChange: Event<Size>;
}

/**
 * Placeholder handle marking "a reposition frame has been requested but the
 * real handle is not known yet". Never passed to `cancelAnimationFrame` in
 * practice — it is replaced within the same synchronous block — and harmless
 * if it were, since no frame carries this id.
 */
const SCHEDULED = -1;

/**
 * A collapsed edge group's content container is `display: none` (0x0) while
 * collapsed. `panel.api.isVisible` says whether the panel is shown; this tells
 * a real collapse apart from a container that is still awaiting layout.
 */
function isInCollapsedEdgeGroup(panel: IDockviewPanel): boolean {
    const api = panel.group.api;
    return api.location.type === 'edge' && api.isCollapsed();
}

function createFocusableElement(): HTMLDivElement {
    const element = document.createElement('div');
    element.tabIndex = -1;
    return element;
}

/**
 * Write an inline pixel length only when it differs from what is already set,
 * so a pass that re-derives geometry already in place leaves the element's
 * style clean and the next measurement does not relayout the overlay subtree.
 */
function setPixels(
    style: CSSStyleDeclaration,
    property: 'left' | 'top' | 'width' | 'height',
    value: number
): void {
    const next = `${value}px`;
    if (style[property] !== next) {
        style[property] = next;
    }
}

type Rect = { left: number; top: number; width: number; height: number };

/** Corner radii in px: top-left, top-right, bottom-right, bottom-left. */
export type CornerRadii = readonly [number, number, number, number];

/**
 * The `clip-path` that trims an overlay (`box`) to the rounded floating window
 * grid it sits over (`frame`, with that grid's computed corner radii). An
 * `always` overlay is mounted outside the floating window, so the grid's own
 * rounded `overflow: hidden` does not reach it. A corner takes the window's
 * radius only where it meets the window's corner, so a group stacked inside
 * the window stays square at the seam. Returns `''` when nothing is clipped.
 */
export function floatingWindowClip(
    box: Rect,
    frame: Rect,
    radii: CornerRadii
): string {
    const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
    const top = Math.max(0, frame.top - box.top);
    const left = Math.max(0, frame.left - box.left);
    const right = Math.max(
        0,
        box.left + box.width - (frame.left + frame.width)
    );
    const bottom = Math.max(
        0,
        box.top + box.height - (frame.top + frame.height)
    );
    const atTop = near(box.top + top, frame.top);
    const atLeft = near(box.left + left, frame.left);
    const atRight = near(
        box.left + box.width - right,
        frame.left + frame.width
    );
    const atBottom = near(
        box.top + box.height - bottom,
        frame.top + frame.height
    );
    const round = [
        atTop && atLeft ? radii[0] : 0,
        atTop && atRight ? radii[1] : 0,
        atBottom && atRight ? radii[2] : 0,
        atBottom && atLeft ? radii[3] : 0,
    ];
    if (top + left + right + bottom === 0 && round.every((r) => r === 0)) {
        return '';
    }
    const lengths = round.map((r) => r + 'px').join(' ');
    const corners = round.some((r) => r > 0) ? ` round ${lengths}` : '';
    return `inset(${top}px ${right}px ${bottom}px ${left}px${corners})`;
}

/** The rounded grid of the floating window `element` sits in, if any. */
function floatingWindowGrid(element: Element): HTMLElement | null {
    const resizeContainer = element.closest('.dv-resize-container');
    return (
        resizeContainer?.querySelector<HTMLElement>(':scope > .dv-grid-view') ??
        null
    );
}

function cornerRadii(element: HTMLElement): CornerRadii {
    const style = getComputedStyle(element);
    const px = (value: string) => Number.parseFloat(value) || 0;
    return [
        px(style.borderTopLeftRadius),
        px(style.borderTopRightRadius),
        px(style.borderBottomRightRadius),
        px(style.borderBottomLeftRadius),
    ];
}

// Container each panel is attached to, so a move between windows can release
// the source window's overlay (#1759).
const owners = new WeakMap<IDockviewPanel, OverlayRenderContainer>();

interface OverlayEntry {
    panel: IDockviewPanel;
    disposable: IDisposable;
    destroy: IDisposable;
    element: HTMLElement;
    resize?: () => void;
    /** Position the overlay now rather than in the next frame. */
    position?: () => void;
    /** Sticky peek state (set via `repositionPanelOverlay`): force the
     *  overlay visible despite the panel being collapsed, and clip it to
     *  the peek's reveal window. Preserved across internal resizes. */
    forceVisible?: boolean;
    clip?: DOMRect;
    /** Keep a positioned overlay stable while a replacement reference awaits layout. */
    retainPreviousGeometry: boolean;
    /** Set once real geometry has been written to the overlay element. */
    positioned: boolean;
    /**
     * The reference container the overlay currently tracks, used to
     * decide whether an `attach` is pointing the overlay somewhere new.
     */
    referenceContainer?: IRenderable;
    /**
     * Identifies the `attach` a `resize` closure belongs to. Container
     * identity is not enough on its own: after `detatch` deletes the
     * entry, re-attaching to the *same* container would leave a stale
     * closure's container matching the live one.
     */
    generation: number;
    /**
     * Handle of the queued reposition frame, so a burst of `resize()`
     * calls collapses into one frame and a superseded `attach` can
     * cancel work bound to the previous container.
     */
    pendingUpdate?: number;
}

export class OverlayRenderContainer extends CompositeDisposable {
    private readonly map: Record<string, OverlayEntry> = {};

    private _disposed = false;
    /**
     * Monotonic for the container's lifetime, never per-entry: `detatch()`
     * deletes the entry, so an entry-local counter would restart and let a
     * superseded closure collide with a later `attach`.
     */
    private _generation = 0;
    private readonly positionCache = new PositionCache();

    /**
     * Panels to position before the next paint, because they have just been
     * shown. A tab click activates its panel inside an animation frame, so the
     * frame `resize` asks for comes after that paint, which would show neither
     * the panel being hidden nor the one replacing it.
     */
    private readonly shown = new Set<string>();
    private readonly positionShown = new RunOnceScheduler(
        () => this.onPositionShown(),
        'microtask'
    );

    constructor(
        readonly element: HTMLElement,
        readonly accessor: DockviewComponent
    ) {
        super();

        this.addDisposables(
            Disposable.from(() => {
                for (const value of Object.values(this.map)) {
                    if (owners.get(value.panel) === this) {
                        owners.delete(value.panel);
                    }
                    value.disposable.dispose();
                    value.destroy.dispose();
                    this.cancelPendingUpdate(value);
                }
                this._disposed = true;
            }),
            this.positionCache,
            this.positionShown
        );
    }

    private onPositionShown(): void {
        const entries = [...this.shown].map((id) => this.map[id]);
        this.shown.clear();

        this.positionCache.invalidate();
        // measure them all before writing to any, to lay out only once
        for (const entry of entries) {
            if (entry?.referenceContainer) {
                this.positionCache.getPosition(
                    entry.referenceContainer.element
                );
            }
        }
        this.positionCache.getPosition(this.element);
        for (const entry of entries) {
            entry?.position?.();
        }
        // the frame each one also asked for measures again
        this.positionCache.invalidate();
    }

    updateAllPositions(): void {
        if (this._disposed) {
            return;
        }

        this.positionCache.invalidate();

        for (const entry of Object.values(this.map)) {
            if (entry.panel.api.isVisible && entry.resize) {
                entry.resize();
            }
        }
    }

    /**
     * Reposition a single panel's overlay over its reference container,
     * optionally forcing it visible even when the panel is not currently
     * "visible" (e.g. its group is collapsed). Used by the auto-hide peek to
     * slide an `always`-rendered panel out without reparenting it or mutating
     * the panel's visibility state. No-op if the panel isn't overlay-rendered.
     */
    repositionPanelOverlay(
        panelId: string,
        forceVisible = false,
        clip?: DOMRect
    ): void {
        if (this._disposed) {
            return;
        }
        const entry = this.map[panelId];
        if (!entry) {
            return;
        }
        // Set the sticky peek state, then reposition; `resize()` reads it back
        // so it survives any concurrent internal resize.
        entry.forceVisible = forceVisible;
        entry.clip = clip;
        this.positionCache.invalidate();
        entry.resize?.();
    }

    /**
     * Drop the reposition frame queued for a panel, if any. A queued frame is
     * bound to the reference container that was current when it was scheduled,
     * so it must be discarded whenever that container stops being the one the
     * overlay should track.
     */
    private cancelPendingUpdate(entry: { pendingUpdate?: number }): void {
        if (entry.pendingUpdate !== undefined) {
            cancelAnimationFrame(entry.pendingUpdate);
            entry.pendingUpdate = undefined;
        }
    }

    detatch(panel: IDockviewPanel): boolean {
        if (this.map[panel.api.id]) {
            const entry = this.map[panel.api.id];
            entry.disposable.dispose();
            entry.destroy.dispose();
            this.cancelPendingUpdate(entry);
            delete this.map[panel.api.id];
            if (owners.get(entry.panel) === this) {
                owners.delete(entry.panel);
            }
            return true;
        }
        return false;
    }

    attach(options: {
        panel: IDockviewPanel;
        referenceContainer: IRenderable;
    }): HTMLElement {
        const { panel, referenceContainer } = options;

        const previousOwner = owners.get(panel);
        if (previousOwner && previousOwner !== this) {
            previousOwner.detatch(panel);
        }
        if (this._disposed) {
            owners.delete(panel);
        } else {
            owners.set(panel, this);
        }

        if (!this.map[panel.api.id]) {
            const element = createFocusableElement();
            element.className = 'dv-render-overlay';
            // Hide until the first RAF-based position is applied to prevent a
            // one-frame flash at position 0,0 when the element is first attached.
            // The size is written synchronously (`applySize`), so while hidden
            // the content is still laid out at its real box.
            element.style.visibility = 'hidden';

            this.map[panel.api.id] = {
                panel,
                disposable: Disposable.NONE,
                destroy: Disposable.NONE,

                element,
                retainPreviousGeometry: false,
                positioned: false,
                generation: ++this._generation,
            };
        }

        const mapEntry = this.map[panel.api.id];

        /**
         * A *change* of reference container supersedes the previous `attach`:
         * take a fresh generation so its `resize` closure can no longer run,
         * and drop the frame it queued against the old container. During
         * `fromJSON({ reuseExistingPanels: true })` that old container is a
         * detached staging group measuring 0x0, so leaving its frame in flight
         * both wastes the update and delays the reposition against the real one.
         *
         * Re-attaching over the *same* container (re-open, active panel change)
         * deliberately leaves scheduled work alone: `repositionPanelOverlay`
         * (the auto-hide peek) schedules a frame carrying the sticky
         * `forceVisible`/`clip` state which `attach` does not re-apply, and a
         * peeked panel's group is collapsed — so discarding that frame leaves
         * the frame pass to hide the overlay and the peek renders nothing. A
         * newly created entry already holds a fresh generation, so the stale
         * closures a `detatch` left behind are fenced off either way.
         */
        if (mapEntry.referenceContainer !== referenceContainer) {
            mapEntry.generation = ++this._generation;
            this.cancelPendingUpdate(mapEntry);
            mapEntry.referenceContainer = referenceContainer;

            /**
             * Arm the retain flag only here: it means "a replacement reference
             * container is awaiting layout", so the 0x0 early-return below
             * holds the last good box rather than blanking the panel mid-move.
             * Arming it on every re-attach instead would make a container that
             * genuinely collapses to zero keep its stale geometry forever.
             *
             * Gated on `positioned` because an overlay that has never been
             * positioned has no left/top/width/height, and `.dv-render-overlay`
             * defaults to 100%/100% — retaining "previous" geometry there would
             * pin the content over the whole container.
             *
             * A collapsed edge group's 0x0 is a real collapse, not a pending
             * layout, so nothing is retained and the overlay hides at once
             * rather than staying painted at its old box until the next frame.
             */
            const collapsedEdge = isInCollapsedEdgeGroup(panel);
            mapEntry.retainPreviousGeometry =
                mapEntry.positioned && !collapsedEdge;

            if (collapsedEdge && !mapEntry.forceVisible) {
                mapEntry.element.style.visibility = 'hidden';
                mapEntry.element.style.pointerEvents = 'none';
            }
        }

        const generation = mapEntry.generation;

        const focusContainer = mapEntry.element;

        // Capture the content element now so the destroy disposable below
        // does not re-query the renderer's `element` getter during teardown.
        // Some framework adapters (e.g. dockview-angular) tear down their
        // backing renderer before this disposable fires; reading through the
        // getter at that point can throw.
        const contentElement = panel.view.content.element;

        /**
         * Size the overlay from the layout engine's numbers (the content box
         * the group model also hands to `panel.layout()`): a style write with
         * no forced layout, so the content has its real box before anything
         * can measure it, and `.dv-render-overlay`'s 100%/100% default is never
         * observed. Hidden panels are sized too: their content is laid out
         * (hidden by `visibility`) and must not keep the root's box.
         *
         * Only while the overlay is not on screen at a measured position,
         * i.e. hidden or not yet positioned. Once it is, the frame pass owns
         * the whole box: size and position must change together, and group
         * layouts driven from an animation frame would otherwise paint one
         * frame at the new size and the old position. Likewise not while the
         * peek force-shows the overlay, whose geometry belongs to
         * `repositionPanelOverlay`: the collapsed group's own layouts describe
         * the strip, not the peek. A zero box (a container awaiting layout) is
         * skipped too: whether 0x0 is a real collapse is the frame pass's call.
         */
        const applySize = (size: Size | undefined): void => {
            if (!size || size.width <= 0 || size.height <= 0) {
                return;
            }
            const entry = this.map[panel.api.id];
            if (
                !entry ||
                entry.forceVisible ||
                (entry.positioned && panel.api.isVisible)
            ) {
                return;
            }
            setPixels(focusContainer.style, 'width', size.width);
            setPixels(focusContainer.style, 'height', size.height);
        };

        // Before the content is (re)parented, so a consumer that measures
        // synchronously on insertion already sees the right box.
        applySize(referenceContainer.dimensions);

        if (contentElement.parentElement !== focusContainer) {
            focusContainer.appendChild(contentElement);
        }

        if (focusContainer.parentElement !== this.element) {
            this.element.appendChild(focusContainer);
        }

        const applyPosition = (entry: OverlayEntry): void => {
            // `forceVisible` / `clip` are sticky per-panel state owned by
            // the peek (set via `repositionPanelOverlay`). Read them at paint
            // time so an unrelated `resize()` (visibility / layout) can't
            // clobber a force-shown, clipped peek panel back to hidden. A
            // peeked panel's group is collapsed, so without the sticky
            // force it would render nothing.
            const forceVisible = entry.forceVisible ?? false;
            const clip = entry.clip;

            const collapsedEdge = isInCollapsedEdgeGroup(panel);
            const hidden = !forceVisible && !panel.api.isVisible;

            const box = this.positionCache.getPosition(
                referenceContainer.element
            );
            const box2 = this.positionCache.getPosition(this.element);

            const left = box.left - box2.left;
            const top = box.top - box2.top;
            const width = box.width;
            const height = box.height;

            if (width === 0 || height === 0) {
                // A collapsed edge's 0x0 is a real collapse, not a
                // container awaiting layout: hide and keep the last real
                // box (as a hidden grid panel does) until expand or peek.
                if (collapsedEdge && !forceVisible) {
                    entry.retainPreviousGeometry = false;
                    focusContainer.style.visibility = 'hidden';
                    focusContainer.style.pointerEvents = 'none';
                    // a closing peek leaves its clip and lift behind
                    focusContainer.style.clipPath = '';
                    focusContainer.style.zIndex = '';
                    return;
                }
                if (entry.retainPreviousGeometry) {
                    if (hidden) {
                        focusContainer.style.visibility = 'hidden';
                        focusContainer.style.pointerEvents = 'none';
                    }
                    return;
                }
            }

            entry.retainPreviousGeometry = false;
            entry.positioned = true;

            setPixels(focusContainer.style, 'left', left);
            setPixels(focusContainer.style, 'top', top);
            setPixels(focusContainer.style, 'width', width);
            setPixels(focusContainer.style, 'height', height);
            // Sync visibility/pointer-events with the panel's current
            // visibility at paint time. visibilityChanged() may have
            // flipped to hidden between scheduling this rAF and now;
            // unconditionally clearing `visibility:hidden` here would
            // leave a hidden panel visually visible at a stale position,
            // because onDidDimensionsChange skips non-visible panels and
            // never recomputes their box on subsequent resizes.
            if (!hidden) {
                focusContainer.style.visibility = '';
                focusContainer.style.pointerEvents = '';
            } else {
                focusContainer.style.visibility = 'hidden';
                focusContainer.style.pointerEvents = 'none';
            }
            // When force-shown for an auto-hide peek, lift the overlay above
            // the peek's own (opaque) backdrop so the content is visible.
            // For a floating panel the stacking is owned by
            // `correctLayerPosition()` (tracks the window's overlay level
            // and lifts the overlay above the floating window); leave it alone
            // here so we don't clobber it back to the default and drop the
            // content behind the window. Only reset to the default for a
            // plain grid-docked overlay.
            if (forceVisible) {
                focusContainer.style.zIndex = '1000';
            } else if (panel.api.location.type !== 'floating') {
                focusContainer.style.zIndex = '';
            }

            // Clip to the peek's reveal window so an `always` panel emerges
            // from the strip's inner edge as the container slides, rather
            // than appearing on the dock side of it. `box` is in page
            // coordinates (`getDomNodePagePosition`) but `clip` is a
            // viewport rect, so shift it by the scroll offset before taking
            // the inset (otherwise the clip is wrong in a scrolled document).
            if (clip) {
                const view = this.element.ownerDocument.defaultView;
                const sx = view?.scrollX ?? 0;
                const sy = view?.scrollY ?? 0;
                const top = clip.top + sy;
                const left = clip.left + sx;
                const insetTop = Math.max(0, top - box.top);
                const insetLeft = Math.max(0, left - box.left);
                const insetRight = Math.max(
                    0,
                    box.left + width - (clip.right + sx)
                );
                const insetBottom = Math.max(
                    0,
                    box.top + height - (clip.bottom + sy)
                );
                focusContainer.style.clipPath = `inset(${insetTop}px ${insetRight}px ${insetBottom}px ${insetLeft}px)`;
            } else {
                // In a floating window, take the window's rounded corners.
                const grid =
                    panel.group.api.location.type === 'floating'
                        ? floatingWindowGrid(referenceContainer.element)
                        : null;
                focusContainer.style.clipPath = grid
                    ? floatingWindowClip(
                          { left: box.left, top: box.top, width, height },
                          this.positionCache.getPosition(grid),
                          cornerRadii(grid)
                      )
                    : '';
            }

            toggleClass(
                focusContainer,
                'dv-render-overlay-float',
                panel.group.api.location.type === 'floating'
            );
            // Rounds the corners away from the group's header. A peek shows
            // the content under its own title bar, so it counts as on top.
            const header = forceVisible
                ? 'top'
                : (panel.group.api.getHeaderPosition?.() ?? 'top');
            for (const side of ['bottom', 'left', 'right'] as const) {
                toggleClass(
                    focusContainer,
                    `dv-render-overlay-header-${side}`,
                    header === side
                );
            }
        };

        const positionShown = () => {
            const entry = this.map[panel.api.id];
            if (entry?.generation !== generation || !panel.api.isVisible) {
                return;
            }
            const { width, height } = this.positionCache.getPosition(
                referenceContainer.element
            );
            // a container still awaiting layout is the frame pass's call
            if (width > 0 && height > 0) {
                applyPosition(entry);
            }
        };

        const resize = () => {
            const panelId = panel.api.id;
            const scheduling = this.map[panelId];

            if (scheduling?.generation !== generation) {
                return; // superseded by a later attach
            }

            if (scheduling.pendingUpdate !== undefined) {
                return; // Update already scheduled
            }

            /**
             * Claim the slot *before* scheduling. `requestAnimationFrame` is
             * shimmed to run inline by some hosts (and by several suites here),
             * in which case the callback below clears `pendingUpdate` while
             * this call is still on the stack — assigning the handle afterwards
             * would resurrect a slot that is already spent and block every
             * later reposition. The sentinel is replaced by the real handle
             * only if the frame has not already run.
             */
            scheduling.pendingUpdate = SCHEDULED;

            const handle = requestAnimationFrame(() => {
                const entry = this.map[panelId];
                if (entry) {
                    entry.pendingUpdate = undefined;
                }

                if (this.isDisposed || entry?.generation !== generation) {
                    return;
                }
                applyPosition(entry);
            });

            if (scheduling.pendingUpdate === SCHEDULED) {
                scheduling.pendingUpdate = handle;
            }
        };

        const visibilityChanged = () => {
            if (panel.api.isVisible) {
                this.positionCache.invalidate();
                resize();
                this.shown.add(panel.api.id);
                this.positionShown.schedule();
                /**
                 * Existing geometry is safe to show while its replacement lays
                 * out. `retainPreviousGeometry` is only set when geometry has
                 * actually been written (see `attach`), so this can never
                 * un-hide an overlay whose left/top/width/height are unset —
                 * `.dv-render-overlay` is 100%/100% by default and would
                 * otherwise cover the whole dock.
                 *
                 * The retained geometry is the panel's position in the previous
                 * layout, so restoring a layout that moves the panel does paint
                 * it at stale coordinates until the reposition lands. That is
                 * bounded to the next frame now that a superseded `attach` can
                 * no longer swallow the reposition (see `attach`); showing
                 * stale-but-real geometry for a frame is the deliberate
                 * trade-off against blanking the panel for the whole rebuild.
                 */
                if (this.map[panel.api.id]?.retainPreviousGeometry) {
                    focusContainer.style.visibility = '';
                }
                focusContainer.style.pointerEvents = '';
            } else {
                focusContainer.style.visibility = 'hidden';
                focusContainer.style.pointerEvents = 'none';
            }
        };

        const observerDisposable = new MutableDisposable();

        const correctLayerPosition = () => {
            if (panel.api.location.type === 'floating') {
                queueMicrotask(() => {
                    // skip if detached before the microtask ran
                    if (disposable.isDisposed) {
                        return;
                    }

                    // Resolve by membership, not anchor identity: a floating
                    // window can host a nested gridview, so a panel split into
                    // it lives in a non-anchor member group. Matching only the
                    // anchor (`f.group === panel.api.group`) left such panels
                    // without the lifted z-index, so an `always`-rendered
                    // panel's overlay (CSS `dv-render-overlay-float`, one below
                    // the window) rendered *behind* the floating window.
                    const floatingGroup =
                        this.accessor.getFloatingWindowForGroup(
                            panel.api.group
                        );

                    if (!floatingGroup) {
                        return;
                    }

                    const element = floatingGroup.overlay.element;

                    const update = () => {
                        const level = Number(element.dataset.dvOverlayLevel);
                        focusContainer.style.zIndex = `calc(var(--dv-overlay-z-index, 999) + ${
                            level * 2 + 1
                        })`;
                    };

                    const observer = new MutationObserver(() => {
                        update();
                    });

                    observerDisposable.value = Disposable.from(() =>
                        observer.disconnect()
                    );

                    observer.observe(element, {
                        attributeFilter: ['data-dv-overlay-level'],
                        attributes: true,
                    });

                    update();
                });
            } else {
                focusContainer.style.zIndex = ''; // reset the z-index, perhaps CSS will take over here
            }
        };

        const disposable = new CompositeDisposable(
            observerDisposable,
            /**
             * since container is positioned absoutely we must explicitly forward
             * the dnd events for the expect behaviours to continue to occur in terms of dnd
             *
             * the dnd observer does not need to be conditional on whether the panel is visible since
             * non-visible panels have 'pointer-events: none' and in such case the dnd observer will not fire.
             */
            new DragAndDropObserver(focusContainer, {
                onDragEnd: (e) => {
                    referenceContainer.dropTarget.dnd.onDragEnd(e);
                },
                onDragEnter: (e) => {
                    referenceContainer.dropTarget.dnd.onDragEnter(e);
                },
                onDragLeave: (e) => {
                    referenceContainer.dropTarget.dnd.onDragLeave(e);
                },
                onDrop: (e) => {
                    referenceContainer.dropTarget.dnd.onDrop(e);
                },
                onDragOver: (e) => {
                    referenceContainer.dropTarget.dnd.onDragOver(e);
                },
            }),

            panel.api.onDidVisibilityChange(() => {
                /**
                 * Control the visibility of the content, however even when not visible (display: none)
                 * the content is still maintained within the DOM hence DOM specific attributes
                 * such as scroll position are maintained when next made visible.
                 */
                visibilityChanged();
            }),
            panel.api.onDidDimensionsChange(() => {
                if (!panel.api.isVisible) {
                    return;
                }

                resize();
            }),
            // Keeps hidden panels sized across group layouts (the panel's
            // own dimension events above cover only the active panel): a style
            // write per layout, so nothing to save by skipping them.
            referenceContainer.onDidDimensionsChange((size) => {
                applySize(size);
            }),
            panel.api.onDidLocationChange(() => {
                correctLayerPosition();
            })
        );

        this.map[panel.api.id].destroy = Disposable.from(() => {
            if (contentElement.parentElement === focusContainer) {
                contentElement.remove();
            }

            focusContainer.remove();
        });

        correctLayerPosition();

        queueMicrotask(() => {
            if (this.isDisposed) {
                return;
            }

            /**
             * wait until everything has finished in the current stack-frame call before
             * calling the first resize as other size-altering events may still occur before
             * the end of the stack-frame.
             */
            visibilityChanged();
        });

        this.map[panel.api.id].disposable.dispose();
        this.map[panel.api.id].disposable = disposable;
        this.map[panel.api.id].resize = resize;
        this.map[panel.api.id].position = positionShown;

        return focusContainer;
    }
}
