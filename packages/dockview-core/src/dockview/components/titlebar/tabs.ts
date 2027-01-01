import { type DockviewKeyBinding, matchesBinding } from '../../../keybinding';
import {
    canGestureCloseTab,
    DEFAULT_TAB_CLOSE_KEYS,
} from '../tab/tabCloseGestures';
import { themeSettingsOf } from '../../themeSettings';
import { getPanelData, PanelTransfer } from '../../../dnd/dataTransfer';
import {
    addClasses,
    forceReflow,
    isChildEntirelyVisibleWithinParent,
    OverflowObserver,
    removeClasses,
    toggleClass,
    watchElementResize,
    isNestedControl,
} from '../../../dom';
import { addDisposableListener, Emitter, Event } from '../../../events';
import {
    CompositeDisposable,
    Disposable,
    IDisposable,
    IValueDisposable,
    MutableDisposable,
} from '../../../lifecycle';
import { RunOnceScheduler } from '../../../runOnceScheduler';
import { Scrollbar } from '../../../scrollbar';
import { longestIncreasingRun } from '../../../array';
import { PointerDragController } from '../../../dnd/pointer/pointerDragController';
import { DockviewComponent } from '../../dockviewComponent';
import { DockviewGroupPanel } from '../../dockviewGroupPanel';
import { DockviewWillShowOverlayLocationEvent } from '../../events';
import { DockviewPanel, IDockviewPanel } from '../../dockviewPanel';
import {
    DockviewHeaderDirection,
    OVERFLOW_WRAP_TABS_CLASS,
} from '../../options';
import { Tab } from '../tab/tab';
import { resolveDndCapabilities } from '../../dndCapabilities';
import { TabDragEvent, TabDropIndexEvent } from './tabsContainer';
import { ITabGroup } from '../../tabGroup';
import { TabGroupManager } from './tabGroups';
import { ITabGroupChipRenderer } from '../../framework';
import { DroptargetEvent, Position } from '../../../dnd/droptarget';
import { html5Backend, pointerBackend } from '../../../dnd/backend';
import {
    ITabReorderHost,
    mainAxisCursor,
    mainAxisSize,
    mainAxisStart,
    TabAnimationState,
    TabDrop,
    TabReorderController,
} from './tabReorderController';

/** A tab either side of a point, by its distance from the point. */
interface GapCandidate {
    tab: Tab;
    distance: number;
}

/** A box along a strip's axis (`start`, `end`) and across it. */
function spanOf(box: DOMRect, vertical: boolean) {
    return vertical
        ? {
              start: box.top,
              end: box.bottom,
              crossStart: box.left,
              crossEnd: box.right,
          }
        : {
              start: box.left,
              end: box.right,
              crossStart: box.top,
              crossEnd: box.bottom,
          };
}

export class Tabs extends CompositeDisposable implements ITabReorderHost {
    private _element: HTMLElement;
    private readonly _tabsList: HTMLElement;
    private readonly _observerDisposable = new MutableDisposable();
    private readonly _pointerActivation = new MutableDisposable();
    private readonly _activeTabResize = new MutableDisposable();
    private _activeTab: Tab | undefined;
    private readonly _scrollbar = new MutableDisposable<Scrollbar>();

    private _tabs: IValueDisposable<Tab>[] = [];
    /** Re-evaluates overflow after the tabs or tab groups changed, the way
     *  the `OverflowObserver` does, which only fires when the strip itself
     *  resizes. */
    private readonly _overflowRefresh = new RunOnceScheduler(
        () => this._measureOverflow(),
        'microtask'
    );
    private readonly _tabMap = new Map<string, IValueDisposable<Tab>>();
    private selectedIndex = -1;
    private _showTabsOverflowControl = false;
    /**
     * Predicate that forces a panel's tab into the overflow dropdown regardless
     * of horizontal fit; pinned tabs, which never overflow, win. Wired by
     * the MultiRowTabs module: in wrap mode tabs never clip horizontally (they
     * wrap), so the `OverflowObserver` detects nothing; this routes the surplus
     * rows beyond `overflow.maxRows` into the dropdown. Defaults to a no-op so
     * behaviour is unchanged when the module is absent. Must stay a pure lookup
     * (no DOM reads) because it runs inside the overflow filter.
     */
    private _forcedOverflow: (panelId: string) => boolean = () => false;
    /**
     * When true, pinned (overflow-excluded) tabs stick to the left edge as the
     * strip scrolls horizontally (Chrome-style frozen columns), wired by the
     * PinnedTabs module in inline mode. Each pinned tab is given a cumulative
     * `--dv-pinned-sticky-left` offset. Defaults to off so behaviour is
     * unchanged when the module is absent.
     */
    private _pinnedSticky = false;
    /** Whether any tab currently carries the sticky styling; lets
     *  {@link _applyPinnedSticky} bail early when there is nothing to do (the
     *  common case for components that never enable the feature). */
    private _hasPinnedStickyStyling = false;
    /** How far the pinned block reaches into the strip. */
    private _pinnedWidth = 0;
    private readonly _stickyScroll = new MutableDisposable<IDisposable>();
    /** The tabs and tab group chips whose sizes are watched. */
    private _watchedItems: HTMLElement[] = [];
    private readonly _itemResize = new MutableDisposable<IDisposable>();
    private _direction: DockviewHeaderDirection = 'horizontal';
    private _voidContainerListeners: IDisposable | null = null;

    private readonly _tabGroupManager: TabGroupManager;
    private readonly _reorder: TabReorderController;

    /** The drag in progress, which the reorder controller owns. */
    private get _animState(): TabAnimationState | null {
        return this._reorder.animState;
    }

    // --- ITabReorderHost ---
    get tabItems(): IValueDisposable<Tab>[] {
        return this._tabs;
    }
    get tabMap(): Map<string, IValueDisposable<Tab>> {
        return this._tabMap;
    }
    get tabsList(): HTMLElement {
        return this._tabsList;
    }
    get groupPanel(): DockviewGroupPanel {
        return this.group;
    }
    get component(): DockviewComponent {
        return this.accessor;
    }
    get tabGroupManager(): TabGroupManager {
        return this._tabGroupManager;
    }
    fireDrop(event: TabDropIndexEvent): void {
        this._onDrop.fire(event);
    }

    private readonly _onTabDragStart = new Emitter<TabDragEvent>();
    readonly onTabDragStart: Event<TabDragEvent> = this._onTabDragStart.event;

    private readonly _onDrop = new Emitter<TabDropIndexEvent>();
    readonly onDrop: Event<TabDropIndexEvent> = this._onDrop.event;

    private readonly _onWillShowOverlay =
        new Emitter<DockviewWillShowOverlayLocationEvent>();
    readonly onWillShowOverlay: Event<DockviewWillShowOverlayLocationEvent> =
        this._onWillShowOverlay.event;

    private readonly _onOverflowTabsChange = new Emitter<{
        tabs: string[];
        tabGroups: string[];
        /**
         * Pinned tabs that have themselves clipped out of the strip. Rendered
         * in a dedicated "Pinned" section at the top of the dropdown so an
         * overflowing pinned block stays reachable. Empty unless pinning is on
         * (PinnedTabs module).
         */
        pinnedTabs: string[];
        reset: boolean;
    }>();
    readonly onOverflowTabsChange = this._onOverflowTabsChange.event;

    /** Whether a tab stays out of the overflow dropdown: it is pinned. */
    private _isExcludedFromOverflow(tab: Tab): boolean {
        return !!tab.panel.api?.isPinned;
    }

    /**
     * Register a predicate that forces matching panels into the overflow
     * dropdown regardless of horizontal fit (the MultiRowTabs surplus set, the
     * rows beyond `overflow.maxRows`). Re-evaluates the dropdown immediately.
     * Passing `() => false` restores default behaviour.
     */
    setForcedOverflow(fn: (panelId: string) => boolean): void {
        this._forcedOverflow = fn;
        this.refreshOverflow();
    }

    /** Re-evaluate the overflow dropdown now (e.g. after the exclusion set
     *  changed) instead of waiting for the next resize/scroll observer fire. */
    refreshOverflow(): void {
        if (this._showTabsOverflowControl) {
            this.toggleDropdown({ reset: false });
        }
        // The pinned set may have changed alongside overflow (pin/unpin), so
        // recompute the sticky offsets too.
        this._applyPinnedSticky();
    }

    /**
     * Enable/disable sticky-on-scroll for pinned tabs (inline mode), wired by
     * the PinnedTabs module. When on, pinned (overflow-excluded) tabs are frozen
     * to the left edge as the strip scrolls, each at the cumulative width of the
     * pinned tabs before it; when off, the sticky styling is cleared. The
     * offsets are scroll-invariant, so they are recomputed only on resize,
     * horizontal scroll (a cheap self-heal after a reorder), and pinned-set
     * changes, not continuously.
     */
    setPinnedSticky(enabled: boolean): void {
        if (this._pinnedSticky === enabled) {
            return;
        }
        this._pinnedSticky = enabled;
        this._applyPinnedSticky();
    }

    /**
     * Freeze the pinned (overflow-excluded) tabs to the left edge: give each the
     * `dv-tab--pinned-sticky` class and a `--dv-pinned-sticky-left` offset so the
     * CSS `position: sticky` rule holds it in place as the strip scrolls,
     * and cut off the tabs that scroll under it. Clears the styling from any
     * tab that is no longer pinned, and from all tabs when the feature is off.
     */
    private _applyPinnedSticky(): void {
        const pinned = this._pinnedSticky
            ? this._tabs.filter((tab) =>
                  this._isExcludedFromOverflow(tab.value)
              )
            : [];

        // Nothing pinned and nothing was ever styled, so bail before touching
        // the DOM. Keeps the common (feature-off) refreshOverflow path free.
        if (pinned.length === 0 && !this._hasPinnedStickyStyling) {
            return;
        }

        // Strip every existing sticky styling before measuring. `offsetLeft` on
        // a tab that still carries `position: sticky` reports its *stuck*
        // (frozen/scrolled) position, not its natural in-flow left, so reading
        // it here and feeding it back into `--dv-pinned-sticky-left` makes the
        // offset compound on each recompute and the pinned block drifts to the
        // right edge (it ends up rendering last instead of first). Removing the
        // class first drops the tabs back to static flow so the reads below are
        // clean. This also clears stale styling from now-unpinned tabs.
        for (const tab of this._tabs) {
            const el = tab.value.element;
            if (el.classList.contains('dv-tab--pinned-sticky')) {
                el.classList.remove('dv-tab--pinned-sticky');
                el.style.removeProperty('--dv-pinned-sticky-left');
            }
        }

        if (pinned.length === 0) {
            this._hasPinnedStickyStyling = false;
            this._pinnedWidth = 0;
            this._clipUnderPinned();
            this._stickyScroll.value = Disposable.NONE;
            return;
        }

        // Read every natural position before writing. The first `offsetLeft`
        // read flushes the class removals above, so all reads are unstuck.
        // `offsetLeft` (relative to the positioned `.dv-tabs-container`) is each
        // tab's in-flow left *including* the preceding tabs' margins, so the
        // frozen block keeps the theme's tab spacing; a bare width sum would
        // collapse the gaps in spaced themes.
        const lefts = pinned.map((tab) => tab.value.element.offsetLeft);
        const last = pinned[pinned.length - 1].value.element;
        this._pinnedWidth = lefts[lefts.length - 1] + last.offsetWidth;
        // A sticky `left` counts from inside the strip's padding.
        const padding =
            Number.parseFloat(getComputedStyle(this._tabsList).paddingLeft) ||
            0;
        pinned.forEach((tab, index) => {
            const el = tab.value.element;
            el.classList.add('dv-tab--pinned-sticky');
            el.style.setProperty(
                '--dv-pinned-sticky-left',
                `${lefts[index] - padding}px`
            );
        });
        this._hasPinnedStickyStyling = true;
        this._clipUnderPinned();
        this._stickyScroll.value ??= addDisposableListener(
            this._tabsList,
            'scroll',
            () => this._clipUnderPinned()
        );
    }

    /** Cut off whatever is scrolled under the pinned block at its right edge,
     *  and just past it, as the offsets are rounded. */
    private _clipUnderPinned(): void {
        const { scrollLeft } = this._tabsList;
        const edge = scrollLeft + this._pinnedWidth;
        const children = Array.from(this._tabsList.children) as HTMLElement[];
        const hidden = children.map((child) =>
            scrollLeft > 0 && !child.classList.contains('dv-tab--pinned-sticky')
                ? edge - child.offsetLeft + 1
                : 0
        );
        children.forEach((child, index) => {
            const isClipped = this._pinnedWidth > 0 && hidden[index] > 0;
            toggleClass(child, 'dv-pinned-sticky-clipped', isClipped);
            if (isClipped) {
                child.style.setProperty(
                    '--dv-pinned-sticky-clip',
                    `${hidden[index]}px`
                );
            } else {
                child.style.removeProperty('--dv-pinned-sticky-clip');
            }
        });
    }

    /** Keep the overflow and the pinned tabs' offsets in step with tabs and
     *  chips that change size, as with their titles. */
    private _watchItemSizes(): void {
        const items = this._tabs.map((tab) => tab.value.element);
        for (const { chip } of this._tabGroupManager.chipRenderers.values()) {
            items.push(chip.element);
        }
        const watched = this._watchedItems;
        if (
            items.length === watched.length &&
            items.every((item, index) => item === watched[index])
        ) {
            return;
        }
        this._watchedItems = items;
        this._itemResize.value = watchElementResize(items, () =>
            this._measureOverflow()
        );
    }

    get showTabsOverflowControl(): boolean {
        return this._showTabsOverflowControl;
    }

    set showTabsOverflowControl(value: boolean) {
        if (this._showTabsOverflowControl == value) {
            return;
        }

        this._showTabsOverflowControl = value;

        if (value) {
            const observer = new OverflowObserver(this._tabsList);

            this._observerDisposable.value = new CompositeDisposable(
                observer,
                observer.onDidChange((event) => {
                    const hasOverflow = event.hasScrollX || event.hasScrollY;
                    this.toggleDropdown({ reset: !hasOverflow });
                    // A resize can change tab widths, so refresh sticky offsets.
                    this._applyPinnedSticky();
                    if (this._tabGroupManager.groupUnderlines.size > 0) {
                        this._tabGroupManager.positionUnderlines();
                    }
                }),
                addDisposableListener(this._tabsList, 'scroll', () => {
                    this.toggleDropdown({ reset: false });
                    // Cheap self-heal: re-assert sticky offsets on scroll (the
                    // only time they are visible) so any prior reorder settles.
                    this._applyPinnedSticky();
                    if (this._tabGroupManager.groupUnderlines.size > 0) {
                        this._tabGroupManager.positionUnderlines();
                    }
                })
            );
        } else {
            // Disabling the control at runtime must tear down the observer and
            // scroll listener, otherwise they keep firing toggleDropdown (which
            // bypasses the refreshOverflow flag guard) and leak until disposal.
            this._observerDisposable.value = Disposable.NONE;
            this._onOverflowTabsChange.fire({
                tabs: [],
                tabGroups: [],
                pinnedTabs: [],
                reset: true,
            });
        }
    }

    get element(): HTMLElement {
        return this._element;
    }

    /**
     * The scrollable tab list (`.dv-tabs-container`) holding the tab elements,
     * exposed (read-only) so the multi-row wrap controller can measure the
     * wrapped row count and toggle the wrap class. Not the outer header element.
     */
    get tabsListElement(): HTMLElement {
        return this._tabsList;
    }

    set voidContainer(el: HTMLElement | null) {
        this._voidContainerListeners?.dispose();
        this._voidContainerListeners = null;
        this._reorder.voidContainerElement = el;

        if (el) {
            this._voidContainerListeners = new CompositeDisposable(
                addDisposableListener(el, 'dragover', (event) => {
                    if (this._animState) {
                        event.preventDefault();
                    }
                }),
                addDisposableListener(el, 'drop', (event) => {
                    if (
                        this._animState?.sourceTabGroupId &&
                        this._animState.currentInsertionIndex !== null
                    ) {
                        event.preventDefault();
                        event.stopPropagation();
                        this.handleVoidDrop(event);
                    }
                })
            );
        }
    }

    /**
     * Handle a drop that occurred on the void container (empty header
     * space to the right of the tabs). Returns `true` if the drop was
     * consumed by an active group drag, `false` otherwise.
     */
    handleVoidDrop(event: DragEvent | PointerEvent): boolean {
        if (!this._animState?.sourceTabGroupId) {
            return false;
        }
        const sourceTabGroupId = this._animState.sourceTabGroupId;
        const insertionIndex =
            this._animState.currentInsertionIndex ?? this._tabs.length;
        this._reorder.take();
        this._commitGroupMove(sourceTabGroupId, insertionIndex, event);
        return true;
    }

    get panels(): string[] {
        return this._tabs.map((_) => _.value.panel.id);
    }

    get size(): number {
        return this._tabs.length;
    }

    get tabs(): Tab[] {
        return this._tabs.map((_) => _.value);
    }

    get direction(): DockviewHeaderDirection {
        return this._direction;
    }

    set direction(value: DockviewHeaderDirection) {
        if (this._direction === value) {
            return;
        }

        this._direction = value;
        this._tabsList.setAttribute(
            'aria-orientation',
            value === 'vertical' ? 'vertical' : 'horizontal'
        );
        if (this._scrollbar.value) {
            this._scrollbar.value.orientation = value;
        }
        removeClasses(this._tabsList, 'dv-horizontal', 'dv-vertical');
        if (value === 'vertical') {
            addClasses(
                this._tabsList,
                'dv-tabs-container-vertical',
                'dv-vertical'
            );
        } else {
            removeClasses(this._tabsList, 'dv-tabs-container-vertical');
            addClasses(this._tabsList, 'dv-horizontal');
        }

        for (const tab of this._tabs) {
            tab.value.setDirection(value);
        }
        this._tabGroupManager.updateDirection();
    }

    constructor(
        private readonly group: DockviewGroupPanel,
        private readonly accessor: DockviewComponent,
        options: {
            showTabsOverflowControl: boolean;
        }
    ) {
        super();

        this._tabsList = document.createElement('div');
        // Set here because the `direction` setter only runs on a change.
        this._tabsList.className = 'dv-tabs-container dv-horizontal';
        // WAI-ARIA Tabs pattern: the strip of tabs is the tablist.
        this._tabsList.setAttribute('role', 'tablist');
        this._tabsList.setAttribute(
            'aria-orientation',
            this._direction === 'vertical' ? 'vertical' : 'horizontal'
        );

        this.showTabsOverflowControl = options.showTabsOverflowControl;

        this._element = this._tabsList;
        this.updateScrollbars();

        this._tabGroupManager = new TabGroupManager(
            {
                group: this.group,
                accessor: this.accessor,
                tabsList: this._tabsList,
                getTabs: () => this._tabs,
                getTabMap: () => this._tabMap,
                getDirection: () => this._direction,
            },
            {
                onChipContextMenu: (tabGroup, event) => {
                    this.accessor.contextMenuService?.showForChip(
                        tabGroup,
                        this.group,
                        event
                    );
                },
                onChipDragStart: (tabGroup, chip, event) => {
                    this._handleChipDragStart(tabGroup, chip, event);
                },
                onChipDragEnd: () => {
                    // HTML5 chip dragend (incl. cancels). The Html5DragSource
                    // owns the listener on the chip element, so this fires
                    // even if the chip was detached cross-group; the
                    // element keeps its listeners until the source is
                    // disposed. resetDragAnimation is a no-op after a
                    // successful drop (anim state already null) thanks to
                    // the gating inside it.
                    this._reorder.resetDragAnimation();
                },
                onChipDrop: (tabGroup, event) => {
                    this._handleChipDrop(tabGroup, event);
                },
                onDidPosition: () => {
                    if (this._hasPinnedStickyStyling) {
                        this._clipUnderPinned();
                    }
                },
            }
        );

        this._reorder = new TabReorderController(this);

        // A drag that lands on the list itself, in the gap between two tabs,
        // goes to the nearer tab, so the gap where a line-mode insertion line
        // is drawn drops into the slot it shows.
        //
        // For the pointer backend the list is also a hit-test stop.
        // `_findTargetUnder` returns the innermost registered ancestor, so
        // without it a release over the strip's padding or the smooth-reorder
        // gap would reach the root edge target, which docks at the layout
        // edge while `handlePointerDragEnd` also commits the reorder. It is
        // transparent away from a gap for payloads the strip does not commit,
        // which would otherwise be stranded; `pointerReleaseOwner` decides
        // both this and the commit in `handlePointerDragEnd`, so they agree.
        const gapTarget =
            (backend: 'html5' | 'pointer') => (x: number, y: number) =>
                this._tabInGapAt(x, y)?.dropTargetFor(backend);
        const forwarders = [
            html5Backend.createDropForwarder(this._tabsList, {
                resolve: gapTarget('html5'),
            }),
            pointerBackend.createDropForwarder(this._tabsList, {
                resolve: gapTarget('pointer'),
                isHitTestTransparent: () =>
                    this._reorder.pointerReleaseOwner() === null,
            }),
        ];

        this.addDisposables(
            this._overflowRefresh,
            ...forwarders,
            this._scrollbar,
            this._onOverflowTabsChange,
            this._observerDisposable,
            this._pointerActivation,
            this._activeTabResize,
            this._stickyScroll,
            this._itemResize,
            watchElementResize(this._tabsList, () => this._revealActiveTab()),
            this._onWillShowOverlay,
            this._onDrop,
            this._onTabDragStart,
            this._reorder,
            // Pointer-side cleanup: when any pointer drag ends, tear
            // down smooth-reorder anim state the dragover bridge may
            // have installed. The chip's pointer drag source handles
            // its own transfer payload + iframe-shield cleanup.
            PointerDragController.getInstance().onDragEnd((e) => {
                this._reorder.handlePointerDragEnd(e);
            }),
            // Pointer-event mirror of the HTML5 dragover / dragleave handlers
            // below. Drives smooth-reorder for `dndStrategy: 'pointer'` and
            // for touch drags in `'auto'`.
            PointerDragController.getInstance().onDragMove((e) => {
                this._reorder.handlePointerDragMove(e.clientX, e.clientY);
            }),
            addDisposableListener(this._tabsList, 'pointerdown', (event) => {
                if (event.defaultPrevented) {
                    return;
                }

                const isLeftClick = event.button === 0;

                if (isLeftClick) {
                    this.accessor.doSetGroupActive(this.group);
                }
            }),
            // Trackpad / wheel forwarding. The strip scrolls along its own
            // axis (x for horizontal headers, y for vertical), so deltaY
            // from a plain mouse wheel maps onto the strip's axis too,
            // giving the VS Code-style "scroll over tab bar to page
            // through tabs" feel. We only consume the event when the strip
            // is actually overflowing in the direction the user wheeled in,
            // so a wheel at the edge of a non-overflowing strip still
            // bubbles up and scrolls the page. `{ passive: false }` is
            // required because we call preventDefault().
            addDisposableListener(
                this._tabsList,
                'wheel',
                (event) => {
                    const isVertical = this._direction === 'vertical';
                    const primary = isVertical
                        ? event.deltaY || event.deltaX
                        : event.deltaX || event.deltaY;
                    if (primary === 0) {
                        return;
                    }
                    const max = isVertical
                        ? this._tabsList.scrollHeight -
                          this._tabsList.clientHeight
                        : this._tabsList.scrollWidth -
                          this._tabsList.clientWidth;
                    if (max <= 0) {
                        return;
                    }
                    const current = isVertical
                        ? this._tabsList.scrollTop
                        : this._tabsList.scrollLeft;
                    // At the edge in the wheel direction: let the page
                    // scroll instead of trapping the gesture.
                    if (
                        (primary < 0 && current <= 0) ||
                        (primary > 0 && current >= max)
                    ) {
                        return;
                    }
                    event.preventDefault();
                    // Custom-scrollbar mode wraps the tabs list and installs
                    // its own wheel listener that rewrites scrollLeft from a
                    // deltaY-only tracker. Without stopPropagation that
                    // handler would clobber our deltaX-aware update.
                    event.stopPropagation();
                    if (isVertical) {
                        this._tabsList.scrollTop = current + primary;
                    } else {
                        this._tabsList.scrollLeft = current + primary;
                    }
                },
                { passive: false }
            ),
            // WAI-ARIA Tabs keyboard pattern: arrow keys move the roving
            // focus along the strip, Home/End jump to the ends, and
            // Enter/Space activate the focused tab (manual activation, so
            // arrowing through tabs doesn't switch panels until committed).
            addDisposableListener(this._tabsList, 'keydown', (event) => {
                this._onKeyDown(event);
            }),
            addDisposableListener(
                this._tabsList,
                'dragover',
                (event) => {
                    if (
                        this._reorder.processDragOver(
                            event.clientX,
                            event.clientY
                        )
                    ) {
                        // Allow `drop` to fire on the tabs list container.
                        event.preventDefault();
                    }
                },
                true
            ),
            addDisposableListener(
                this._tabsList,
                'dragleave',
                (event) => {
                    this._reorder.processDragLeave(
                        event.relatedTarget as Element | null
                    );
                },
                true
            ),
            addDisposableListener(this._tabsList, 'dragend', () => {
                this._reorder.resetDragAnimation();
            }),
            addDisposableListener(
                this._tabsList,
                'drop',
                (event) => {
                    if (this._animState?.currentInsertionIndex == null) {
                        return;
                    }

                    // In non-smooth mode only handle group drags here;
                    // individual tab drops are handled by tab Droptargets.
                    if (
                        themeSettingsOf(this.accessor.options.theme)
                            .tabAnimation !== 'smooth' &&
                        !this._animState.sourceTabGroupId
                    ) {
                        return;
                    }

                    event.stopPropagation();
                    event.preventDefault();

                    // The capturing stopPropagation above prevents the
                    // individual tab's Droptarget.onDrop from firing, so
                    // the anchor overlay won't be cleared by that path.
                    // Clear it explicitly here before processing the drop.
                    this.group.model.dropTargetContainer?.model?.clear();

                    const animState = this._reorder.take();
                    if (!animState) {
                        return;
                    }

                    // Handle group drag (entire group repositioned)
                    if (animState.sourceTabGroupId) {
                        this._commitGroupMove(
                            animState.sourceTabGroupId,
                            animState.currentInsertionIndex as number,
                            event
                        );
                        return;
                    }

                    // Shared with the pointer backend's commit so both
                    // resolve the slot and its tab group the same way.
                    const drop = this._reorder.resolveTabDrop(animState);
                    this._reorder.uncollapseSourceTab(animState.sourceTabId);
                    if (!drop) {
                        this.resetTabTransforms();
                        return;
                    }

                    const sourceIndex = animState.sourceIndex;
                    const firstPositions = this.snapshotTabPositions();
                    this.resetTabTransforms();
                    this._onDrop.fire({ event, ...drop });
                    this.runFlipAnimation(
                        firstPositions,
                        animState.sourceTabId,
                        sourceIndex === -1,
                        {
                            from: Math.min(sourceIndex, drop.index),
                            to: Math.max(sourceIndex, drop.index),
                        }
                    );
                },
                true
            ),
            Disposable.from(() => {
                this._voidContainerListeners?.dispose();
                this._reorder.resetDragAnimation();
                this._tabGroupManager.disposeAll();

                for (const { value, disposable } of this._tabs) {
                    disposable.dispose();
                    value.dispose();
                }

                this._tabs = [];
                this._tabMap.clear();
            })
        );
    }

    indexOf(id: string): number {
        return this._tabs.findIndex((tab) => tab.value.panel.id === id);
    }

    /** DOM id of the tab element for a panel, used for the tabpanel's `aria-labelledby`. */
    getTabId(panelId: string): string | undefined {
        return this._tabMap.get(panelId)?.value.element.id;
    }

    /** Inverse of {@link getTabId}: the panel whose tab owns `element` (the tab
     *  itself or any descendant of it), or `undefined` for non-tab targets. */
    getPanelForTab(element: Element): IDockviewPanel | undefined {
        for (const { value } of this._tabs) {
            if (value.element === element || value.element.contains(element)) {
                return value.panel;
            }
        }
        return undefined;
    }

    isActive(tab: Tab): boolean {
        return (
            this.selectedIndex > -1 &&
            this._tabs[this.selectedIndex].value === tab
        );
    }

    private _onKeyDown(event: KeyboardEvent): void {
        // A host listener that ran first (on the tab element, or in the capture
        // phase on an ancestor) vetoes dockview's handling of this key.
        if (event.defaultPrevented) {
            return;
        }
        // Only a key pressed on a tab element itself, never one typed in a
        // control inside a custom tab renderer.
        const index = this._tabs.findIndex(
            (tab) => tab.value.element === event.target
        );
        if (index === -1) {
            return;
        }

        const isVertical = this._direction === 'vertical';
        const nextKey = isVertical ? 'ArrowDown' : 'ArrowRight';
        const prevKey = isVertical ? 'ArrowUp' : 'ArrowLeft';
        const last = this._tabs.length - 1;

        switch (event.key) {
            case nextKey:
                event.preventDefault();
                this._focusShownTab(index + 1, 1);
                break;
            case prevKey:
                event.preventDefault();
                this._focusShownTab(index - 1, -1);
                break;
            case 'Home':
                event.preventDefault();
                this._focusShownTab(0, 1);
                break;
            case 'End':
                event.preventDefault();
                this._focusShownTab(last, -1);
                break;
            case 'Enter':
            case ' ':
                // Manual activation of the focused tab. Only Space is
                // default-prevented (it would scroll the page): Enter has no
                // default on a tab, and leaving it unprevented lets an open
                // popover, such as this tab's context menu, close on it.
                if (event.key === ' ') {
                    event.preventDefault();
                }
                this.accessor.withOrigin('user', () =>
                    this._tabs[index].value.panel.api.setActive()
                );
                break;
            default:
                if (
                    matchesBinding(event, this._closeKeys) &&
                    canGestureCloseTab(this.accessor, this.group)
                ) {
                    event.preventDefault();
                    this._closeTab(index);
                }
                break;
        }
    }

    private get _closeKeys(): DockviewKeyBinding {
        return (
            this.accessor.options.tabCloseGestures?.keys ??
            DEFAULT_TAB_CLOSE_KEYS
        );
    }

    /**
     * Close the tab at `index` and move roving focus to a neighbouring tab so
     * keyboard focus stays in the tablist.
     */
    private _closeTab(index: number): void {
        const tab = this._tabs[index]?.value;
        if (!tab) {
            return;
        }
        // Resolve the post-close focus target before closing mutates the list:
        // prefer the next tab, otherwise the previous.
        const neighbourId = (
            this._tabs[index + 1]?.value ?? this._tabs[index - 1]?.value
        )?.panel.id;

        tab.panel.api.close();

        if (neighbourId !== undefined) {
            const nextIndex = this._tabs.findIndex(
                (t) => t.value.panel.id === neighbourId
            );
            if (nextIndex > -1 && !this._focusShownTab(nextIndex, 1)) {
                this._focusShownTab(nextIndex, -1);
            }
        }
    }

    /** Focus the first tab from `index` on, going by `step`, that is shown: not
     *  in a collapsed tab group nor in the separate row of pinned tabs. */
    private _focusShownTab(index: number, step: 1 | -1): boolean {
        for (let i = index; i >= 0 && i < this._tabs.length; i += step) {
            const { element } = this._tabs[i].value;
            if (
                !element.classList.contains('dv-tab--group-collapsed') &&
                element.checkVisibility?.() !== false
            ) {
                this._focusTab(i);
                return true;
            }
        }
        return false;
    }

    /** Move the roving focus to the tab at `index` (updates tabindex + DOM focus). */
    private _focusTab(index: number): void {
        for (let i = 0; i < this._tabs.length; i++) {
            this._tabs[i].value.element.tabIndex = i === index ? 0 : -1;
        }
        this._tabs[index].value.element.focus();
    }

    /** Move DOM focus to the active tab, the entry point into the tablist. */
    focusActiveTab(): void {
        if (this._tabs.length === 0) {
            return;
        }
        const activeId = this.group.activePanel?.id;
        const activeIndex = activeId
            ? this._tabs.findIndex((t) => t.value.panel.id === activeId)
            : -1;
        this._focusTab(activeIndex > -1 ? activeIndex : 0);
    }

    /**
     * The tab that owns a point in the gap between two tabs: the nearer of
     * the two either side of it in the same row (or column, on a rail).
     * Nothing for a point beside one tab only, before the first or after the
     * last, or between rows.
     */
    private _tabInGapAt(x: number, y: number): Tab | undefined {
        const vertical = this._direction === 'vertical';
        const along = vertical ? y : x;
        const across = vertical ? x : y;
        const nearest: Record<'before' | 'after', GapCandidate | undefined> = {
            before: undefined,
            after: undefined,
        };
        for (const { value: tab } of this._tabs) {
            const span = spanOf(tab.element.getBoundingClientRect(), vertical);
            if (
                span.start === span.end ||
                across < span.crossStart ||
                across > span.crossEnd
            ) {
                continue;
            }
            // Sides by the tab's centre, distances clamped at its edges: a
            // drag event's coordinates are whole pixels, so a point the browser
            // hit-tested just past a tab's edge can read as just inside it.
            const side =
                (span.start + span.end) / 2 < along ? 'before' : 'after';
            const distance = Math.max(
                0,
                side === 'before' ? along - span.end : span.start - along
            );
            const current = nearest[side];
            if (!current || distance < current.distance) {
                nearest[side] = { tab, distance };
            }
        }
        const { before, after } = nearest;
        if (!before || !after) {
            return undefined;
        }
        return before.distance <= after.distance ? before.tab : after.tab;
    }

    setActivePanel(panel: IDockviewPanel | undefined): void {
        this._activeTab = undefined;

        for (const tab of this._tabs) {
            const isActivePanel = panel?.id === tab.value.panel.id;
            tab.value.setActive(isActivePanel);

            if (isActivePanel) {
                this._activeTab = tab.value;
            }
        }

        // The tab is measured again whenever it or the strip changes size: a
        // framework tab mounts its content after activation, and the overflow
        // button narrows the strip a frame after it first overflows (#1798).
        this._activeTabResize.value = this._activeTab
            ? watchElementResize(this._activeTab.element, () =>
                  this._revealActiveTab()
              )
            : Disposable.NONE;
        this._revealActiveTab();

        // Reposition underlines so the wrap-around follows the new active tab
        if (this._tabGroupManager.groupUnderlines.size > 0) {
            this._tabGroupManager.positionUnderlines();
        }
    }

    private _revealActiveTab(): void {
        if (!this._activeTab) {
            return;
        }
        const isVertical = this._direction === 'vertical';
        const element = this._activeTab.element;
        // A tab without a size is not rendered (a pinned tab's hidden copy in
        // separate-row mode, a collapsing drag source): it measures as 0 and
        // would scroll the strip to its start.
        if ((isVertical ? element.offsetHeight : element.offsetWidth) === 0) {
            return;
        }
        this._scrollTabIntoView(element, isVertical);
    }

    /**
     * Scroll the active tab into view within its scroll container. Uses the
     * element's own offset (relative to the container) rather than accumulating
     * tab client sizes, which omits tab margins and any in-flow group chips
     * between tabs and so undershoots the active tab's real position.
     */
    private _scrollTabIntoView(
        element: HTMLElement,
        isVertical: boolean
    ): void {
        const parentElement = element.parentElement;
        if (!parentElement) {
            return;
        }

        const start = isVertical ? element.offsetTop : element.offsetLeft;
        const size = isVertical ? element.offsetHeight : element.offsetWidth;
        const scrollStart = isVertical
            ? parentElement.scrollTop
            : parentElement.scrollLeft;
        const clientSize = isVertical
            ? parentElement.clientHeight
            : parentElement.clientWidth;

        if (start < scrollStart || start + size > scrollStart + clientSize) {
            if (isVertical) {
                parentElement.scrollTop = start;
            } else {
                parentElement.scrollLeft = start;
            }
        }
    }

    /**
     * Activate a tab in response to a plain (non-shift) left pointerdown.
     *
     * With the HTML5 drag backend the tab is natively `draggable`, and a native
     * drag arms from the same pointerdown+move gesture. Firefox aborts that
     * pending drag if the pointerdown also moves focus / relayouts the tab strip
     * synchronously — which `openPanel` does — so a drag started on an inactive
     * tab never begins (issue #932). Defer the activation past the frame so
     * `dragstart` arms first; a plain click (no drag) still activates on the
     * next frame, which is imperceptible. The pointer backend has no native drag
     * to pre-empt, so it activates synchronously as before.
     */
    private _activateOnPointerDown(panel: IDockviewPanel): void {
        if (!resolveDndCapabilities(this.accessor.options).html5) {
            this.group.model.openPanel(panel);
            return;
        }

        const handle = requestAnimationFrame(() => {
            // The panel's tab may have been removed within the deferred frame;
            // only activate a panel this strip still owns.
            if (this._tabMap.has(panel.id)) {
                this.group.model.openPanel(panel);
            }
        });
        this._pointerActivation.value = {
            dispose: () => cancelAnimationFrame(handle),
        };
    }

    openPanel(panel: IDockviewPanel, index: number = this._tabs.length): void {
        if (this._tabMap.has(panel.id)) {
            return;
        }
        if (panel.isHidden) {
            // A hidden panel has no tab: it is absent from `_tabs`, so the
            // overflow dropdown, pinned ordering, wrap rows and DnD never see
            // it. The group model normally filters before reaching here; this
            // is the backstop for any path that re-creates tabs wholesale.
            return;
        }
        const tab = new Tab(panel, this.accessor, this.group);
        tab.setContent(panel.view.tab);
        if (this._direction !== 'horizontal') {
            tab.setDirection(this._direction);
        }

        const disposable = new CompositeDisposable(
            tab.onDragStart((event) => {
                const wasPrevented = event.defaultPrevented;
                this._onTabDragStart.fire({ nativeEvent: event, panel });

                // `onWillDragPanel` vetoed the drag (see `PointerDragSource`
                // for why only a flip during the hook counts). No drag end
                // will follow, so arm nothing.
                if (event.defaultPrevented && !wasPrevented) {
                    return;
                }

                // Both HTML5 and pointer drags initialize _animState. Cleanup
                // is wired in both paths: HTML5 via dragend/drop on _tabsList,
                // pointer via PointerDragController.onDragEnd subscriptions.
                if (
                    themeSettingsOf(this.accessor.options.theme)
                        .tabAnimation === 'smooth'
                ) {
                    const tabSize = mainAxisSize(
                        tab.element.getBoundingClientRect(),
                        this._direction
                    );
                    const sourceIndex = this._tabs.findIndex(
                        (x) => x.value === tab
                    );

                    this._reorder.beginDrag(
                        {
                            sourceTabId: panel.id,
                            sourceIndex,
                            tabPositions: this.snapshotTabPositions(),
                            chipSizes:
                                this._tabGroupManager.snapshotChipSizes(),
                            currentInsertionIndex: null,
                            targetTabGroupId: null,
                            sourceTabGroupId: null,
                            sourceGroupPanelIds: null,
                            sourceChipSize: 0,
                            cursorOffsetFromDragStart: tabSize / 2,
                            sourceGapSize: tabSize,
                            containerStart: mainAxisStart(
                                this._tabsList.getBoundingClientRect(),
                                this._direction
                            ),
                        },
                        true
                    );

                    // Collapse the source tab after the browser captures the
                    // drag image, then open the gap at the source position in
                    // the same paint frame, so there's no visual jump.
                    // Both collapse and gap must be instant (no transition).
                    // In wrap mode there is no gap (the 1-D transforms no-op),
                    // and collapsing the source would reflow the wrapped rows
                    // mid-drag under the 2-D hit-test, so skip the collapse and
                    // leave the source in place.
                    requestAnimationFrame(() => {
                        if (!this._reorder.settleCollapse(sourceIndex)) {
                            return;
                        }
                        const wrap = this._tabsList.classList.contains(
                            OVERFLOW_WRAP_TABS_CLASS
                        );
                        if (!wrap) {
                            tab.element.style.transition = 'none';
                            toggleClass(tab.element, 'dv-tab--dragging', true);
                            forceReflow(tab.element);
                        }

                        // Apply gap with transitions disabled on the target
                        // (no-op in wrap).
                        this.applyDragOverTransforms(true);

                        // Re-enable transitions for subsequent moves
                        tab.element.style.removeProperty('transition');
                    });
                }
            }),
            tab.onTabClick((event) => {
                if (event.defaultPrevented) {
                    return;
                }
                if (this.group.api.location.type !== 'edge') {
                    return;
                }
                // A control inside the tab handles its own click.
                if (isNestedControl(event.target, tab.element)) {
                    return;
                }
                if (this.group.activePanel === panel) {
                    // Clicking the active tab toggles expansion
                    if (this.group.api.isCollapsed()) {
                        this.group.api.expand();
                    } else {
                        this.group.api.collapse();
                    }
                } else {
                    // Clicking a non-active tab switches the active tab.
                    // If the group is collapsed, also expand it.
                    this.group.model.openPanel(panel);
                    if (this.group.api.isCollapsed()) {
                        this.group.api.expand();
                    }
                }
            }),
            tab.onPointerDown((event) => {
                if (event.defaultPrevented) {
                    return;
                }

                const isFloatingGroupsEnabled =
                    !this.accessor.options.disableFloatingGroups;

                const isFloatingWithOnePanel =
                    this.group.api.location.type === 'floating' &&
                    this.size === 1;

                if (
                    isFloatingGroupsEnabled &&
                    !isFloatingWithOnePanel &&
                    event.shiftKey
                ) {
                    event.preventDefault();

                    const panel = this.accessor.getGroupPanel(tab.panel.id);

                    const { top, left } = tab.element.getBoundingClientRect();
                    const { top: rootTop, left: rootLeft } =
                        this.accessor.element.getBoundingClientRect();

                    this.accessor.addFloatingGroup(panel as DockviewPanel, {
                        x: left - rootLeft,
                        y: top - rootTop,
                        inDragMode: true,
                    });
                    return;
                }

                // Edge groups are skipped here: all their tab interaction
                // is handled by onTabClick to avoid race conditions with
                // active panel state.
                if (
                    event.button === 0 &&
                    this.group.api.location.type !== 'edge' &&
                    this.group.activePanel !== panel
                ) {
                    this._activateOnPointerDown(panel);
                }
            }),
            tab.onDrop((event) => {
                const animState = this._reorder.take();

                const tabIndex = this._tabs.findIndex((x) => x.value === tab);
                if (!animState) {
                    const drop = this._resolveDropOnTab(
                        tabIndex,
                        event.position
                    );
                    this._onDrop.fire({ event: event.nativeEvent, ...drop });
                    return;
                }
                if (animState.sourceTabGroupId) {
                    this._commitGroupMove(
                        animState.sourceTabGroupId,
                        animState.currentInsertionIndex ??
                            this._slotOnTab(tabIndex, event.position),
                        event.nativeEvent
                    );
                    return;
                }

                // A drop that still holds drag state (a tab from another
                // dockview instance with the pointer backend): the slot and
                // the tab group both come from the strip's hit-test, or from
                // the tab when the hit-test has not placed it.
                const drop =
                    animState.currentInsertionIndex === null
                        ? this._resolveDropOnTab(tabIndex, event.position)
                        : this._reorder.resolveTabDrop(animState);
                this._reorder.uncollapseSourceTab(animState.sourceTabId);
                if (!drop) {
                    this.resetTabTransforms();
                    return;
                }

                const firstPositions = this.snapshotTabPositions();
                this.resetTabTransforms();
                this._onDrop.fire({ event: event.nativeEvent, ...drop });

                if (
                    themeSettingsOf(this.accessor.options.theme)
                        .tabAnimation === 'smooth'
                ) {
                    const { sourceIndex } = animState;
                    this.runFlipAnimation(
                        firstPositions,
                        animState.sourceTabId,
                        sourceIndex === -1,
                        sourceIndex === -1
                            ? undefined
                            : {
                                  from: Math.min(sourceIndex, drop.index),
                                  to: Math.max(sourceIndex, drop.index),
                              }
                    );
                }
            }),
            tab.onWillShowOverlay((event) => {
                this._onWillShowOverlay.fire(
                    new DockviewWillShowOverlayLocationEvent(event, {
                        kind: 'tab',
                        panel: this.group.activePanel,
                        api: this.accessor.api,
                        group: this.group,
                        getData: getPanelData,
                    })
                );
            })
        );

        const value: IValueDisposable<Tab> = { value: tab, disposable };

        this.addTab(value, index);
        this._overflowRefresh.schedule();

        // A new tab may sit between a chip and its tab group's first tab.
        this._tabGroupManager.render();

        this._reorder.remeasure();
    }

    /**
     * Put the existing tabs in `order` (panel ids). Only tabs outside the
     * longest run already in order are moved, and each keeps its element, id
     * and active state; focus inside a moved tab is restored.
     */
    reorder(order: readonly string[]): void {
        const next = order
            .map((id) => this._tabMap.get(id))
            .filter((tab): tab is IValueDisposable<Tab> => tab !== undefined);
        if (next.length !== this._tabs.length) {
            return;
        }
        const current = new Map(this._tabs.map((tab, index) => [tab, index]));
        const kept = longestIncreasingRun(next, (tab) => current.get(tab)!);
        if (kept.size === next.length) {
            return;
        }

        const end = this._endOfTabs;
        const active = this._tabsList.ownerDocument.activeElement;
        let refocus: HTMLElement | undefined;
        for (let i = next.length - 1; i >= 0; i--) {
            const tab = next[i];
            if (kept.has(tab)) {
                continue;
            }
            if (active && tab.value.element.contains(active)) {
                refocus = active as HTMLElement;
            }
            const refNode =
                i + 1 < next.length ? next[i + 1].value.element : end;
            this._tabsList.insertBefore(tab.value.element, refNode);
        }
        this._tabs = next;
        refocus?.focus();

        this._tabGroupManager.render();
        this._overflowRefresh.schedule();
        this._reorder.remeasure();
    }

    delete(id: string): void {
        // Unknown ids are a no-op: `splice(-1, 1)` would drop the last tab.
        const index = this.indexOf(id);
        if (index === -1) {
            return;
        }

        if (this._animState?.sourceTabId === id) {
            this.resetTabTransforms();
            this._reorder.take();
        }

        // Force-clean any pending transitionend listener
        this._tabGroupManager.cleanupTransition(id);

        const { value, disposable } = this._tabs.splice(index, 1)[0];
        this._tabMap.delete(id);

        if (this._activeTab === value) {
            this._activeTab = undefined;
            this._activeTabResize.value = Disposable.NONE;
        }

        disposable.dispose();
        value.dispose();
        value.element.remove();
        this._overflowRefresh.schedule();

        this._reorder.remeasure();
    }

    /**
     * What follows the last tab in the list: the tab group underlines, which
     * stay after the tabs so that tabs next to each other are siblings, as the
     * dividers between them need.
     */
    private get _endOfTabs(): Node | null {
        return (
            this._tabs[this._tabs.length - 1]?.value.element.nextSibling ?? null
        );
    }

    private addTab(
        tab: IValueDisposable<Tab>,
        index: number = this._tabs.length
    ): void {
        if (index < 0 || index > this._tabs.length) {
            throw new Error('invalid location');
        }

        // Use the tab element at `index` as the reference node rather than
        // `children[index]`, because `_tabsList` may contain non-tab children
        // (e.g. group chips, underlines) that shift the DOM indices.
        const refNode =
            index < this._tabs.length
                ? this._tabs[index].value.element
                : this._endOfTabs;
        this._tabsList.insertBefore(tab.value.element, refNode);

        this._tabs = [
            ...this._tabs.slice(0, index),
            tab,
            ...this._tabs.slice(index),
        ];
        this._tabMap.set(tab.value.panel.id, tab);

        if (this.selectedIndex < 0) {
            this.selectedIndex = index;
        }
    }

    private _measureOverflow(): void {
        this._watchItemSizes();
        // an added tab may be pinned
        this._applyPinnedSticky();
        if (!this._showTabsOverflowControl) {
            return;
        }
        const el = this._tabsList;
        const hasOverflow =
            el.scrollWidth > el.clientWidth ||
            el.scrollHeight > el.clientHeight;
        this.toggleDropdown({ reset: !hasOverflow });
    }

    private toggleDropdown(options: { reset: boolean }): void {
        // Surplus tabs forced past the wrap row cap must land in the dropdown
        // even on a reset: in wrap mode nothing clips horizontally, so the
        // `OverflowObserver` reports no overflow and asks for a reset every time.
        const hasForced = this._tabs.some(
            (tab) =>
                !this._isExcludedFromOverflow(tab.value) &&
                this._forcedOverflow(tab.value.panel.id)
        );

        if (options.reset && !hasForced) {
            this._onOverflowTabsChange.fire({
                tabs: [],
                tabGroups: [],
                pinnedTabs: [],
                reset: true,
            });
            return;
        }

        const tabs = this._tabs
            .filter(
                (tab) =>
                    !this._isExcludedFromOverflow(tab.value) &&
                    (this._forcedOverflow(tab.value.panel.id) ||
                        (!options.reset &&
                            !isChildEntirelyVisibleWithinParent(
                                tab.value.element,
                                this._tabsList
                            )))
            )
            .map((x) => x.value.panel.id);

        // Pinned (overflow-excluded) tabs are normally kept out of the dropdown
        // entirely. The exception is when the pinned block *itself* overflows:
        // a pinned tab that is laid out (has width) yet clipped is unreachable
        // in the strip, so it is surfaced in a "Pinned" section at the top of
        // the dropdown. A zero-width tab is not clipped-but-hidden; it is a
        // pinned tab whose main-strip copy is display:none (separate-row mode,
        // where the row already provides access), so it is skipped.
        const pinnedTabs = options.reset
            ? []
            : this._tabs
                  .filter(
                      (tab) =>
                          this._isExcludedFromOverflow(tab.value) &&
                          tab.value.element.getBoundingClientRect().width > 0 &&
                          !isChildEntirelyVisibleWithinParent(
                              tab.value.element,
                              this._tabsList
                          )
                  )
                  .map((x) => x.value.panel.id);

        // Detect tab groups whose chip is clipped or whose tabs are all
        // in the overflow set (e.g. collapsed groups scrolled out of view).
        const overflowTabSet = new Set(tabs);
        const tabGroups: string[] = [];

        for (const tg of this.group.model.getTabGroups()) {
            const chipEntry = this._tabGroupManager.chipRenderers.get(tg.id);
            const chipClipped =
                chipEntry &&
                !isChildEntirelyVisibleWithinParent(
                    chipEntry.chip.element,
                    this._tabsList
                );

            // A group is in overflow if its chip is clipped OR all its
            // visible tabs are in the overflow set.
            const allTabsOverflow =
                tg.panelIds.length > 0 &&
                tg.panelIds.every((pid) => overflowTabSet.has(pid));

            if (chipClipped || allTabsOverflow) {
                tabGroups.push(tg.id);

                // For collapsed groups whose chip is clipped, ensure all
                // member tabs are included in the overflow list so they appear
                // in the dropdown. Pinned members are not excluded here: a
                // collapsed group's members aren't rendered as visible tabs, so
                // the dropdown is their only reachable path, and excluding a
                // pinned one would make it unreachable.
                if (tg.collapsed) {
                    for (const pid of tg.panelIds) {
                        if (!overflowTabSet.has(pid)) {
                            overflowTabSet.add(pid);
                            tabs.push(pid);
                        }
                    }
                }
            }
        }

        this._onOverflowTabsChange.fire({
            tabs,
            tabGroups,
            pinnedTabs,
            reset: false,
        });
    }

    updateDragAndDropState(): void {
        for (const tab of this._tabs) {
            tab.value.updateDragAndDropState();
        }
        this._tabGroupManager.updateDragAndDropState();
    }

    /**
     * Synchronize chip elements and CSS classes for all tab groups
     * in the parent group model. Call after any tab group mutation.
     */
    updateTabGroups(): void {
        this._tabGroupManager.update();
        this._overflowRefresh.schedule();
    }

    /** Puts the tab list in the custom scrollbar's element, or takes it out
     *  when `scrollbars` is `'native'`. */
    updateScrollbars(): void {
        const isNative = this.accessor.options.scrollbars === 'native';
        if (isNative === !this._scrollbar.value) {
            return;
        }

        const { parentNode, nextSibling } = this._element;
        const { scrollLeft, scrollTop } = this._tabsList;

        if (isNative) {
            this._element.remove();
            this._scrollbar.value = undefined;
            this._element = this._tabsList;
        } else {
            const scrollbar = new Scrollbar(this._tabsList);
            scrollbar.orientation = this._direction;
            this._scrollbar.value = scrollbar;
            this._element = scrollbar.element;
        }

        if (parentNode) {
            parentNode.insertBefore(this._element, nextSibling);
            // moving an element resets its scroll position
            this._tabsList.scrollLeft = scrollLeft;
            this._tabsList.scrollTop = scrollTop;
        }
    }

    recreateTabGroupChips(): void {
        this._tabGroupManager.disposeAll();
        this.updateTabGroups();
    }

    refreshTabGroupAccent(): void {
        this._tabGroupManager.refreshAccents();
    }

    /**
     * Tabs-list-specific side effects of a chip drag start. The chip's
     * drag sources (constructed by `TabGroupManager`) own the transfer
     * payload, iframe shielding, dataTransfer setup, and the HTML5 drag
     * image. This method just sets up the smooth-reorder anim state and
     * collapses the source-group tabs in the tabs list.
     */
    private _handleChipDragStart(
        tabGroup: ITabGroup,
        chip: ITabGroupChipRenderer,
        event: DragEvent | PointerEvent
    ): void {
        const firstPanelId = tabGroup.panelIds[0];
        const firstIdx = firstPanelId
            ? this._tabs.findIndex((t) => t.value.panel.id === firstPanelId)
            : -1;
        const chipRect = chip.element.getBoundingClientRect();

        // Compute the group's total main-axis span (chip + all tabs)
        let groupGapSize = mainAxisSize(chipRect, this._direction);
        for (const pid of tabGroup.panelIds) {
            const tabEntry = this._tabMap.get(pid);
            if (tabEntry) {
                groupGapSize += mainAxisSize(
                    tabEntry.value.element.getBoundingClientRect(),
                    this._direction
                );
            }
        }

        const smooth =
            themeSettingsOf(this.accessor.options.theme).tabAnimation ===
            'smooth';
        this._reorder.beginDrag(
            {
                sourceTabId: '',
                sourceIndex: firstIdx,
                tabPositions: this.snapshotTabPositions(),
                chipSizes: this._tabGroupManager.snapshotChipSizes(),
                currentInsertionIndex: null,
                targetTabGroupId: null,
                sourceTabGroupId: tabGroup.id,
                sourceGroupPanelIds: new Set(tabGroup.panelIds),
                sourceChipSize: mainAxisSize(chipRect, this._direction),
                cursorOffsetFromDragStart:
                    mainAxisCursor(event, this._direction) -
                    mainAxisStart(chipRect, this._direction),
                sourceGapSize: groupGapSize,
                containerStart: mainAxisStart(
                    this._tabsList.getBoundingClientRect(),
                    this._direction
                ),
            },
            // only the smooth animation collapses the tab group first
            smooth
        );

        if (!smooth) {
            return;
        }

        // Collapse group tabs + chip after the browser captures the drag
        // image, then open the gap at the source position, all instant
        // (no transitions).
        const groupPanelIds = new Set(tabGroup.panelIds);
        requestAnimationFrame(() => {
            if (!this._reorder.settleCollapse(firstIdx)) {
                return;
            }
            for (const t of this._tabs) {
                if (groupPanelIds.has(t.value.panel.id)) {
                    t.value.element.style.transition = 'none';
                    toggleClass(t.value.element, 'dv-tab--dragging', true);
                }
            }
            const chipEntry = this._tabGroupManager.chipRenderers.get(
                tabGroup.id
            );
            if (chipEntry) {
                chipEntry.chip.element.style.transition = 'none';
                toggleClass(
                    chipEntry.chip.element,
                    'dv-tab-group-chip--dragging',
                    true
                );
            }
            forceReflow(this._tabsList); // one reflow for the batch

            const underline = this._tabGroupManager.groupUnderlines.get(
                tabGroup.id
            );
            if (underline) {
                underline.style.display = 'none';
            }

            this.applyDragOverTransforms(true);

            for (const t of this._tabs) {
                if (groupPanelIds.has(t.value.panel.id)) {
                    t.value.element.style.removeProperty('transition');
                }
            }
            if (chipEntry) {
                chipEntry.chip.element.style.removeProperty('transition');
            }
        });
    }

    /** The live-list slot for a drop on half `position` of the tab at
     *  `tabIndex`. */
    private _slotOnTab(tabIndex: number, position: Position): number {
        const after = this._direction === 'vertical' ? 'bottom' : 'right';
        return position === after ? tabIndex + 1 : tabIndex;
    }

    /** A drop on half `position` of the tab at `tabIndex`, by the tab group
     *  rule. The pointer is over that tab, so it is past the chip only of a
     *  tab group that tab leads. */
    private _resolveDropOnTab(tabIndex: number, position: Position): TabDrop {
        const slot = this._slotOnTab(tabIndex, position);
        const source = this._source(this._localSourceIndex(getPanelData()));
        return this._reorder.dropAt(
            slot,
            source,
            this._reorder.tabGroupAtSlot(
                slot,
                source,
                (_tabGroup, tabIndexAfterChip) => tabIndexAfterChip === tabIndex
            )
        );
    }

    /** The index of the dragged tab when it is one of this strip's own,
     *  else -1. A tab from another view or group may share a local id. */
    private _localSourceIndex(data: PanelTransfer | undefined): number {
        if (
            !data?.panelId ||
            data.viewId !== this.accessor.id ||
            data.groupId !== this.group.id
        ) {
            return -1;
        }
        return this._tabs.findIndex((x) => x.value.panel.id === data.panelId);
    }

    /** The dragged tab for `tabGroupAtSlot`: none unless it is local. */
    private _source(sourceIndex: number): { id: string | null; index: number } {
        return {
            id:
                sourceIndex === -1
                    ? null
                    : this._tabs[sourceIndex].value.panel.id,
            index: sourceIndex,
        };
    }

    /**
     * A drop on a tab group chip means "insert before this group". Resolve to
     * the index of the group's first tab, adjusting for same-group removal
     * (when the source tab is currently to the left of the target slot, its
     * removal shifts the insertion index down by one). The pointer is over
     * the chip, so the drop lands outside this tab group, though a tab
     * released at its own slot keeps its own.
     *
     * A chip dropped on a chip is a group move: the panel path would route it
     * through the cross-group machinery, which rebuilds the tab group under a
     * new id.
     */
    private _handleChipDrop(tabGroup: ITabGroup, event: DroptargetEvent): void {
        const firstPanelId = tabGroup.panelIds[0];
        if (!firstPanelId) {
            return;
        }
        const insertionIndex = this._tabs.findIndex(
            (x) => x.value.panel.id === firstPanelId
        );
        if (insertionIndex === -1) {
            return;
        }
        const data = getPanelData();

        if (data?.tabGroupId) {
            // Spend the anim state, as `tab.onDrop` does, so the pointer
            // backend's later `onDragEnd` commit skips this release.
            const animState = this._reorder.take();
            this._commitGroupMove(
                data.tabGroupId,
                animState?.currentInsertionIndex ?? insertionIndex,
                event.nativeEvent
            );
            return;
        }

        const source = this._source(this._localSourceIndex(data));
        const drop = this._reorder.dropAt(
            insertionIndex,
            source,
            this._reorder.tabGroupAtSlot(
                insertionIndex,
                source,
                // the pointer is past every chip but this one
                (candidate) => candidate.id !== tabGroup.id
            )
        );
        if (
            this._reorder.isNoOpDrop(drop.index, source, drop.targetTabGroupId)
        ) {
            return;
        }
        this._onDrop.fire({ event: event.nativeEvent, ...drop });
    }

    /**
     * Sets the broader container that is part of the same logical drop surface
     * as this tab list (e.g. the full header element).  When a dragleave from
     * the tabs list lands inside this container, `_animState` is preserved so
     * that external dragover listeners can continue the animation.
     */
    setExtendedDropZone(el: HTMLElement): void {
        this._reorder.setExtendedDropZone(el);
    }

    /**
     * Allows external elements (e.g. void container, left actions) to push an
     * insertion index into the animation while the cursor is outside the tabs
     * list itself.  Pass `null` to clear the indicator.
     */
    setExternalInsertionIndex(index: number | null): void {
        this._reorder.setExternalInsertionIndex(index);
    }

    /**
     * Called when the drag cursor leaves the entire header area (not just the
     * tabs list).  Clears animation state for cross-group drags, which never
     * receive a `dragend` event on this tab list.
     */
    clearExternalAnimState(): void {
        this._reorder.clearExternalAnimState();
    }

    private snapshotTabPositions(): Map<string, DOMRect> {
        return this._reorder.snapshotTabPositions();
    }

    private handleDragOver(event: { clientX: number; clientY?: number }): void {
        this._reorder.handleDragOver(event);
    }

    private applyDragOverTransforms(skipTransition = false): void {
        this._reorder.applyDragOverTransforms(skipTransition);
    }

    private resetTabTransforms(): void {
        this._reorder.resetTabTransforms();
    }

    private _commitGroupMove(
        sourceTabGroupId: string,
        insertionIndex: number,
        event: DragEvent | PointerEvent
    ): void {
        this._reorder.commitGroupMove(sourceTabGroupId, insertionIndex, event);
    }

    private runFlipAnimation(
        firstPositions: Map<string, DOMRect>,
        sourceTabId: string,
        isCrossGroup: boolean = false,
        animRange?: { from: number; to: number }
    ): void {
        this._reorder.runFlipAnimation(
            firstPositions,
            sourceTabId,
            isCrossGroup,
            animRange
        );
    }
}
