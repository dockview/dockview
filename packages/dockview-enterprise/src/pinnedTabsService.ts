import {
    DockviewCompositeDisposable as CompositeDisposable,
    DockviewMutableDisposable as MutableDisposable,
    DockviewGroupPanel,
    IDockviewPanel,
    createPinButton,
    defineModule,
    getPanelData,
    IPinnedTabsHost,
    IPinnedTabsService,
    LocalSelectionTransfer,
    PanelTransfer,
    TabDropResolution,
    type DockviewModule,
} from 'dockview';

/**
 * The pinned second row's window into its owner (the `PinnedTabsService`): the
 * component id a within-component drag payload carries, a way to flag a drag
 * as originating in the row so the pin-boundary resolver unpins a drag-out
 * regardless of the clamp/flip option, and the middle-click close rule.
 */
interface IPinnedRowHost {
    readonly viewId: string;
    beginRowDrag(panelId: string): void;
    endRowDrag(): void;
    /** Whether a middle-click closes a row tab in `group`, as it would the
     *  same tab in the main strip. */
    middleClickCloses(group: DockviewGroupPanel): boolean;
}

/** How far `start` to `end` lies outside `from` to `to`, negative before it. */
function overshoot(
    start: number,
    end: number,
    from: number,
    to: number
): number {
    if (start < from) {
        return start - from;
    }
    return Math.max(0, end - to);
}

/**
 * The pinned second row (`mode: 'separate-row'`). Renders each pinned panel as
 * a lightweight tab in a strip mounted above the main tab bar via the core
 * `setPinnedRow` seam; the main strip hides its (still-present) pinned tabs via
 * CSS. Click a row tab to activate its panel; click its pin glyph to unpin
 * (which returns it to the main strip). The row collapses (unmounts) when the
 * group has no pinned panels.
 *
 * A row tab is draggable: dragging it left/right reorders the pinned block (the
 * within-row index is the strip index, since pinned tabs are the first N of the
 * strip). The row is also a drop target for the main strip's drag system:
 * dragging an unpinned tab of this group into the row pins it at the drop slot,
 * and dragging a row tab out into the main strip's unpinned region unpins it
 * (the row originates the same `PanelTransfer` the main tab does, so the main
 * strip's existing drop targets accept it). Cross-container pin/unpin reads the
 * shared drag payload via `getPanelData`, so it rides the HTML5 drag backend.
 * Custom tab renderers in the row are not yet supported; the row shows the
 * panel title only.
 */
class SecondRowController extends CompositeDisposable {
    private readonly _row: HTMLElement;
    private readonly _titleSubs = new MutableDisposable();
    /** panelId → its row tab element, for surgical active/title updates. */
    private readonly _tabEls = new Map<string, HTMLElement>();
    /** Signature of the currently-rendered pinned ids, in order. */
    private _renderedKey = '';
    private _mounted = false;
    /** Id of the row tab currently being dragged, or `undefined` when idle. */
    private _dragPanelId: string | undefined;
    /** The panel whose tab was last shown as active, if it has one here. */
    private _shownId: string | undefined;
    /** A rebuild requested while a drag was in flight, replayed on dragend. */
    private _pendingRender = false;
    /** Row tab currently carrying a drop indicator, so it can be cleared. */
    private _indicatorEl: HTMLElement | undefined;

    constructor(
        private readonly group: DockviewGroupPanel,
        private readonly _host: IPinnedRowHost
    ) {
        super();

        this._row = document.createElement('div');
        this._row.className = 'dv-pinned-row';

        const onClick = (event: MouseEvent) => {
            if (event.defaultPrevented) {
                return;
            }
            const panel = this._tabPanel(event);
            if (!panel) {
                return;
            }
            if ((event.target as HTMLElement).closest('.dv-pinned-tab-unpin')) {
                panel.api.setPinned(false);
            } else {
                panel.api.setActive();
            }
        };
        this._row.addEventListener('click', onClick);

        // Middle-click closes a row tab, as `Tab` does in the main strip. The
        // mousedown is prevented to stop the browser's autoscroll cursor.
        const onMouseDown = (event: MouseEvent) => {
            if (
                event.button === 1 &&
                this._tabPanel(event) &&
                this._host.middleClickCloses(this.group)
            ) {
                event.preventDefault();
            }
        };
        const onAuxClick = (event: MouseEvent) => {
            if (
                event.button !== 1 ||
                event.defaultPrevented ||
                !this._host.middleClickCloses(this.group)
            ) {
                return;
            }
            const panel = this._tabPanel(event);
            if (!panel) {
                return;
            }
            event.preventDefault();
            panel.api.close();
        };
        this._row.addEventListener('mousedown', onMouseDown);
        this._row.addEventListener('auxclick', onAuxClick);

        const onDragStart = (event: DragEvent) => this._onDragStart(event);
        const onDragOver = (event: DragEvent) => this._onDragOver(event);
        const onDragLeave = (event: DragEvent) => this._onDragLeave(event);
        const onDrop = (event: DragEvent) => this._onDrop(event);
        const onDragEnd = () => this._endDrag();
        this._row.addEventListener('dragstart', onDragStart);
        this._row.addEventListener('dragover', onDragOver);
        this._row.addEventListener('dragleave', onDragLeave);
        this._row.addEventListener('drop', onDrop);
        this._row.addEventListener('dragend', onDragEnd);

        this.addDisposables(
            this._titleSubs,
            {
                dispose: () => {
                    this._row.removeEventListener('click', onClick);
                    this._row.removeEventListener('mousedown', onMouseDown);
                    this._row.removeEventListener('auxclick', onAuxClick);
                    this._row.removeEventListener('dragstart', onDragStart);
                    this._row.removeEventListener('dragover', onDragOver);
                    this._row.removeEventListener('dragleave', onDragLeave);
                    this._row.removeEventListener('drop', onDrop);
                    this._row.removeEventListener('dragend', onDragEnd);
                },
            },
            // A pinned panel can arrive by a cross-group move (no pin-change
            // event fires), so re-render on add as well as remove.
            this.group.model.onDidAddPanel(() => this.render()),
            this.group.model.onDidRemovePanel(() => this.render()),
            this.group.model.onDidChangeTabOrder(() => this.render()),
            // Active changes are frequent (every tab click) but don't change the
            // pinned set, so flip the active class without rebuilding the row.
            this.group.model.onDidActivePanelChange(() => this._syncActive()),
            // the row now runs the other way, so what is in view has changed
            this.group.api.onDidHeaderDirectionChange(() => {
                this._shownId = undefined;
                this._syncActive();
            }),
            { dispose: () => this._unmount() }
        );

        this.render();
    }

    render(): void {
        // A rebuild mid-drag would destroy the element being dragged; defer it
        // and replay once the drag settles (see `_endDrag`).
        if (this._dragPanelId !== undefined) {
            this._pendingRender = true;
            return;
        }

        const pinned = this.group.model.panels.filter((p) => p.api.isPinned);
        // Join on the ASCII unit separator: a delimiter that cannot occur
        // in a panel id, so ids like 'a,b' can't collide with the
        // pair 'a','b' and silently skip a rebuild.
        const key = pinned.map((p) => p.id).join('\x1f');

        // Rebuild the DOM + title subscriptions only when the pinned set/order
        // actually changes; otherwise just re-sync the active class.
        if (key !== this._renderedKey) {
            this._renderedKey = key;
            this._tabEls.clear();
            this._row.replaceChildren(
                ...pinned.map((p) => {
                    const el = this._buildTab(p);
                    this._tabEls.set(p.id, el);
                    return el;
                })
            );
            this._titleSubs.value = new CompositeDisposable(
                ...pinned.map((p) =>
                    p.api.onDidTitleChange((e) =>
                        this._updateTitle(p.id, e.title)
                    )
                )
            );
        }

        if (pinned.length > 0) {
            this._mount();
        } else {
            this._unmount();
        }

        this._syncActive();
    }

    /** The panel of the row tab `event` landed on, if any. */
    private _tabPanel(event: Event): IDockviewPanel | undefined {
        const tabEl = (event.target as HTMLElement).closest<HTMLElement>(
            '.dv-pinned-tab'
        );
        if (!tabEl) {
            return undefined;
        }
        return this.group.model.panels.find(
            (p) => p.id === tabEl.dataset.panelId
        );
    }

    private _buildTab(panel: IDockviewPanel): HTMLElement {
        const el = document.createElement('div');
        el.className = 'dv-pinned-tab';
        el.draggable = true;
        el.dataset.panelId = panel.id;
        const title = panel.title ?? panel.id;
        el.title = title;

        const label = document.createElement('span');
        label.className = 'dv-pinned-tab-label';
        label.textContent = title;
        el.appendChild(label);

        const unpin = createPinButton();
        unpin.classList.add('dv-pinned-tab-unpin');
        el.appendChild(unpin);

        return el;
    }

    /**
     * Flip the `--active` class to the group's active panel, no rebuild, and
     * bring its tab into view when it was not the active one already.
     */
    private _syncActive(): void {
        const activeId = this.group.model.activePanel?.id;
        for (const [id, el] of this._tabEls) {
            el.classList.toggle('dv-pinned-tab--active', id === activeId);
        }
        const active =
            activeId === undefined ? undefined : this._tabEls.get(activeId);
        const shownId = active && activeId;
        if (active && shownId !== this._shownId) {
            this._reveal(active);
        }
        this._shownId = shownId;
    }

    /** Scroll the row no further than it takes to show all of `tab`. */
    private _reveal(tab: HTMLElement): void {
        const row = this._row.getBoundingClientRect();
        const rect = tab.getBoundingClientRect();
        this._row.scrollBy?.({
            left: overshoot(rect.left, rect.right, row.left, row.right),
            top: overshoot(rect.top, rect.bottom, row.top, row.bottom),
        });
    }

    /** Update one row tab's title in place, no rebuild. */
    private _updateTitle(panelId: string, title: string): void {
        const el = this._tabEls.get(panelId);
        if (!el) {
            return;
        }
        el.title = title;
        const label = el.querySelector('.dv-pinned-tab-label');
        if (label) {
            label.textContent = title;
        }
    }

    /** Row tab elements in their current (pinned) order. */
    private _rowTabs(): HTMLElement[] {
        return Array.from(
            this._row.querySelectorAll<HTMLElement>('.dv-pinned-tab')
        );
    }

    /** Whether the row runs down a left or right header. */
    private get _isVertical(): boolean {
        const position = this.group.model.headerPosition;
        return position === 'left' || position === 'right';
    }

    /** Midpoint of each row tab along the row (viewport coordinates), in order. */
    private _tabMidpoints(tabs: HTMLElement[]): number[] {
        const vertical = this._isVertical;
        return tabs.map((el) => {
            const rect = el.getBoundingClientRect();
            return vertical
                ? rect.top + rect.height / 2
                : rect.left + rect.width / 2;
        });
    }

    /** Where the pointer is along the row (viewport coordinates). */
    private _pointerAlong(event: DragEvent): number {
        return this._isVertical ? event.clientY : event.clientX;
    }

    private _onDragStart(event: DragEvent): void {
        const tabEl = (event.target as HTMLElement).closest(
            '.dv-pinned-tab'
        ) as HTMLElement | null;
        const panelId = tabEl?.dataset.panelId;
        if (!tabEl || panelId === undefined) {
            return;
        }
        this._dragPanelId = panelId;
        tabEl.classList.add('dv-pinned-tab--dragging');
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            // Some browsers (Firefox) require drag data for the drag to start.
            event.dataTransfer.setData('text/plain', panelId);
        }
        // Mirror the main tab's payload (same `viewId`/`groupId`/`panelId`) so
        // the main strip's drop targets accept a drag out of the row; a drop in
        // the unpinned region then unpins the panel via `resolveDrop`.
        LocalSelectionTransfer.getInstance<PanelTransfer>().setData(
            [new PanelTransfer(this._host.viewId, this.group.id, panelId)],
            PanelTransfer.prototype
        );
        this._host.beginRowDrag(panelId);
    }

    private _onDragOver(event: DragEvent): void {
        // A reorder originating in this row…
        if (this._dragPanelId !== undefined) {
            event.preventDefault();
            if (event.dataTransfer) {
                event.dataTransfer.dropEffect = 'move';
            }
            this._showIndicator(this._insertionSlot(this._pointerAlong(event)));
            return;
        }
        // …or a main-strip tab of this group dragged in to be pinned.
        if (this._incomingPinTarget()) {
            event.preventDefault();
            if (event.dataTransfer) {
                event.dataTransfer.dropEffect = 'move';
            }
            this._showIndicator(this._insertionSlot(this._pointerAlong(event)));
        }
    }

    private _onDragLeave(event: DragEvent): void {
        // Ignore moves between the row's own children.
        const related = event.relatedTarget as Node | null;
        if (related && this._row.contains(related)) {
            return;
        }
        // A within-row reorder keeps its state until drop/dragend; only clear
        // the transient indicator raised for an incoming (external) drag.
        if (this._dragPanelId === undefined) {
            this._clearIndicator();
        }
    }

    private _onDrop(event: DragEvent): void {
        // Within-row reorder.
        if (this._dragPanelId !== undefined) {
            event.preventDefault();
            const dragId = this._dragPanelId;
            const tabs = this._rowTabs();
            const fromIndex = tabs.findIndex(
                (el) => el.dataset.panelId === dragId
            );
            if (fromIndex !== -1) {
                const targetIndex = computePinnedRowDropIndex(
                    this._tabMidpoints(tabs),
                    this._pointerAlong(event),
                    fromIndex
                );
                if (targetIndex !== fromIndex) {
                    const panel = this.group.model.panels.find(
                        (p) => p.id === dragId
                    );
                    // The within-row index is the strip index (pinned tabs are
                    // the first N of the strip); `skipSetActive` keeps a reorder
                    // from stealing activation. The strip keeps this manual
                    // order, and `render()` reconciles the row on dragend.
                    panel?.api.moveTo({
                        index: targetIndex,
                        skipSetActive: true,
                    });
                }
            }
            this._endDrag();
            return;
        }

        // Pin-by-drag-in: a main-strip tab of this group dropped into the row.
        const incoming = this._incomingPinTarget();
        if (!incoming) {
            return;
        }
        event.preventDefault();
        // Slot in the pinned block the pointer landed on (0..pinnedCount),
        // computed against the pre-pin row before the block grows.
        const slot = this._insertionSlot(this._pointerAlong(event));
        this._clearIndicator();
        // Pinning appends the panel to the pinned block and re-renders the
        // row; move it to the drop slot within the block.
        incoming.api.setPinned(true);
        const pinnedCount = this.group.model.panels.filter(
            (p) => p.api.isPinned
        ).length;
        incoming.api.moveTo({
            index: Math.min(slot, pinnedCount - 1),
            skipSetActive: true,
        });
    }

    /**
     * The panel a pin-by-drag-in drop would act on: the current drag payload,
     * when it names an unpinned panel that belongs to this group. `undefined`
     * for a row-internal drag, a cross-group drag, or an already-pinned panel.
     */
    private _incomingPinTarget(): IDockviewPanel | undefined {
        const data = getPanelData();
        // Only a tab of this group in this dockview: one from another
        // dockview may share a local group and panel id.
        if (
            data?.panelId == null ||
            data.viewId !== this._host.viewId ||
            data.groupId !== this.group.id
        ) {
            return undefined;
        }
        const panel = this.group.model.panels.find(
            (p) => p.id === data.panelId
        );
        if (!panel || panel.api.isPinned) {
            return undefined;
        }
        return panel;
    }

    /** Insertion slot (0..count) for a pointer at `pointer` along the row, where the drop
     *  indicator is drawn. */
    private _insertionSlot(pointer: number): number {
        const midpoints = this._tabMidpoints(this._rowTabs());
        let slot = 0;
        for (const midpoint of midpoints) {
            if (pointer > midpoint) {
                slot++;
            }
        }
        return slot;
    }

    private _showIndicator(slot: number): void {
        this._clearIndicator();
        const tabs = this._rowTabs();
        if (tabs.length === 0) {
            return;
        }
        if (slot < tabs.length) {
            const el = tabs[slot];
            el.classList.add('dv-pinned-tab--drop-before');
            this._indicatorEl = el;
        } else {
            const el = tabs[tabs.length - 1];
            el.classList.add('dv-pinned-tab--drop-after');
            this._indicatorEl = el;
        }
    }

    private _clearIndicator(): void {
        this._indicatorEl?.classList.remove(
            'dv-pinned-tab--drop-before',
            'dv-pinned-tab--drop-after'
        );
        this._indicatorEl = undefined;
    }

    /** Tear down drag state (drop or cancel) and reconcile the row. */
    private _endDrag(): void {
        if (this._dragPanelId === undefined) {
            return;
        }
        this._clearIndicator();
        this._tabEls
            .get(this._dragPanelId)
            ?.classList.remove('dv-pinned-tab--dragging');
        // Release the shared payload + row-drag flag raised on dragstart. The
        // main strip's drop handler already read them synchronously during any
        // drop.
        LocalSelectionTransfer.getInstance<PanelTransfer>().clearData(
            PanelTransfer.prototype
        );
        this._host.endRowDrag();
        this._dragPanelId = undefined;
        // A move issued on drop reorders the strip (which may have requested a
        // render mid-drag); rebuild now so the row mirrors the new order.
        this._pendingRender = false;
        this.render();
    }

    private _mount(): void {
        if (this._mounted) {
            return;
        }
        this.group.model.header.setPinnedRow(this._row);
        this._mounted = true;
        // The header grew by a row, so reflow content for the new height.
        this.group.model.relayout();
    }

    private _unmount(): void {
        if (!this._mounted) {
            return;
        }
        this.group.model.header.setPinnedRow(undefined);
        this._mounted = false;
        this.group.model.relayout();
    }
}

/**
 * Compute the strip index a dragged pinned tab should move to when reordered
 * within the pinned row.
 *
 * `tabMidpoints` are the midpoints of the row tabs along the row, in their
 * current order; the insertion slot is the number of midpoints the pointer has passed.
 * Because `moveTo` pulls the dragged tab out before re-inserting it, a slot to
 * after its current position shifts left by one. Pure (no DOM), so the
 * geometry-free index math is unit testable (jsdom has no layout).
 *
 * @param tabMidpoints midpoint of each pinned row tab, in order
 * @param pointer      where the drop pointer is along the row
 * @param fromIndex    the dragged tab's current index in the row
 */
export function computePinnedRowDropIndex(
    tabMidpoints: number[],
    pointer: number,
    fromIndex: number
): number {
    let slot = 0;
    for (const midpoint of tabMidpoints) {
        if (pointer > midpoint) {
            slot++;
        }
    }
    const target = slot > fromIndex ? slot - 1 : slot;
    const lastIndex = Math.max(0, tabMidpoints.length - 1);
    return Math.min(Math.max(target, 0), lastIndex);
}

/**
 * Compute the pinned-first tab order for a group.
 *
 * The invariant is: `[ pinned tabs (in pinned order) ][ unpinned tabs (in
 * their current relative order) ]`. Pinned tabs are ordered by their position
 * in `pinnedOrder` (the order they were pinned); a pinned id missing from
 * `pinnedOrder` sorts after the known ones while preserving its relative
 * position. Pure (no DOM, no side effects), so the ordering math is unit
 * testable in isolation from a live component.
 *
 * @param currentOrder panel ids in their current strip order
 * @param isPinned     predicate: is this panel id pinned?
 * @param pinnedOrder  canonical order of pinned ids
 * @deprecated Unused by dockview: pinned tabs are kept first in the tab
 * strip, in tab order. Read `group.panels` and filter on `api.isPinned`.
 */
export function computePinnedFirstOrder(
    currentOrder: string[],
    isPinned: (panelId: string) => boolean,
    pinnedOrder: string[]
): string[] {
    const rank = (id: string): number => {
        const i = pinnedOrder.indexOf(id);
        return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };

    const pinned = currentOrder
        .filter((id) => isPinned(id))
        // stable sort by pinned rank; ties (both unknown) keep current order
        .map((id, index) => ({ id, index }))
        .sort((a, b) => rank(a.id) - rank(b.id) || a.index - b.index)
        .map((entry) => entry.id);

    const unpinned = currentOrder.filter((id) => !isPinned(id));

    return [...pinned, ...unpinned];
}

/**
 * The pinned-tabs UI and drop policy. Pin state lives on the panel, and core
 * keeps each tab strip in step with it (pinned tabs first, out of overflow).
 * This service owns the reorder guard (clamp, or flip pin state across the
 * boundary), the pinned second row in `separate-row` mode, and inline sticky
 * scrolling.
 */
export class PinnedTabsService implements IPinnedTabsService, IPinnedRowHost {
    private readonly _host: IPinnedTabsHost;
    private readonly _disposable: CompositeDisposable;

    /** Panel id of an in-flight drag that originated in a pinned second row, so
     *  the pin-boundary resolver treats a drop-out as an unpin (see
     *  `resolveDrop`). `undefined` when no row drag is active. */
    private _rowDragPanelId: string | undefined;

    /** Live groups, tracked to re-render their second rows. */
    private readonly _groups = new Set<DockviewGroupPanel>();

    /** Per-group pinned second row (only in `separate-row` mode). */
    private readonly _secondRows = new Map<
        DockviewGroupPanel,
        SecondRowController
    >();

    private get _separateRow(): boolean {
        return (
            !!this._host.options.pinnedTabs?.enabled &&
            this._host.options.pinnedTabs?.mode === 'separate-row'
        );
    }

    /**
     * Sticky-on-scroll is an inline-mode enhancement (the pinned second row is
     * always visible, so it needs no sticky). On by default; opt out with
     * `pinnedTabs.stickyScroll: false`.
     */
    private get _inlineSticky(): boolean {
        const pinnedTabs = this._host.options.pinnedTabs;
        return (
            !!pinnedTabs?.enabled &&
            pinnedTabs.mode !== 'separate-row' &&
            pinnedTabs.stickyScroll !== false
        );
    }

    /** The owning component's id: the `viewId` a row-originated `PanelTransfer`
     *  carries so the main strip's drop targets accept a drag out of the row. */
    get viewId(): string {
        return this._host.id;
    }

    middleClickCloses(group: DockviewGroupPanel): boolean {
        return this._host.middleClickClosesTab(group);
    }

    beginRowDrag(panelId: string): void {
        this._rowDragPanelId = panelId;
    }

    endRowDrag(): void {
        this._rowDragPanelId = undefined;
    }

    constructor(host: IPinnedTabsHost) {
        this._host = host;

        this._disposable = new CompositeDisposable(
            this._host.onDidPanelPinnedChange((event) => {
                // Move the tab in/out of the pinned second row.
                this._secondRows.get(event.panel.api.group)?.render();
            }),
            // Every group's tab strip consults the pin-boundary resolver
            // (reorder guard).
            this._host.onDidAddGroup((group) => {
                this._groups.add(group);
                group.model.header.setDropIndexResolver((panelId, index) =>
                    this.resolveDrop(group, panelId, index)
                );
                if (this._separateRow) {
                    this._secondRows.set(
                        group,
                        new SecondRowController(group, this)
                    );
                } else if (this._inlineSticky) {
                    group.model.header.setPinnedSticky(true);
                }
            }),
            // Drop bookkeeping for groups that go away.
            this._host.onDidRemoveGroup((group) => {
                this._groups.delete(group);
                this._secondRows.get(group)?.dispose();
                this._secondRows.delete(group);
            }),
            // A restore sets pin flags directly: render the second rows once
            // the layout is built.
            this._host.onDidLayoutFromJSON(() => {
                for (const group of this._groups) {
                    this._secondRows.get(group)?.render();
                }
            }),
            // A runtime `updateOptions` can flip the mode (inline <-> separate
            // row) or toggle sticky. `onDidAddGroup` only reads the mode for
            // groups added afterwards, so retrofit the existing ones here.
            this._host.onDidOptionsChange(() => {
                for (const group of this._groups) {
                    this._reapplyMode(group);
                }
            })
        );
    }

    /** Re-apply the current pinned-tabs mode to an already-tracked group after
     *  a runtime option change: create or tear down its separate row and set
     *  inline sticky. Core has already re-sorted the strip. Idempotent, so a
     *  no-op change costs nothing visible. */
    private _reapplyMode(group: DockviewGroupPanel): void {
        if (this._separateRow) {
            let row = this._secondRows.get(group);
            if (!row) {
                row = new SecondRowController(group, this);
                this._secondRows.set(group, row);
            }
            group.model.header.setPinnedSticky(false);
            row.render();
        } else {
            const row = this._secondRows.get(group);
            if (row) {
                row.dispose();
                this._secondRows.delete(group);
            }
            group.model.header.setPinnedSticky(this._inlineSticky);
        }
        group.model.header.refreshOverflow();
    }

    /**
     * Keep a header drop on the correct side of the pin boundary. By default a
     * cross-boundary drop is **clamped** back (Chrome-style). Opt in to
     * flipping the dragged panel's pinned state with
     * `togglePinOnCrossBoundaryDrag: true` (VS-Code-style). Nothing changes
     * here: the drop applies a flip before the move, once `onWillDrop` lets
     * it go ahead, so the strip places the tab in its new section.
     *
     * The boundary is the pinned count *excluding the dragged panel*: the
     * index is counted without it.
     */
    resolveDrop(
        group: DockviewGroupPanel,
        panelId: string,
        index: number
    ): TabDropResolution {
        if (!this._host.options.pinnedTabs?.enabled) {
            return { index };
        }

        const dragged = group.model.panels.find((p) => p.id === panelId);
        if (!dragged) {
            // Cross-group drop: the boundary is enforced within a group only.
            return { index };
        }

        let boundary = 0;
        for (const panel of group.model.panels) {
            if (panel.id !== panelId && panel.api.isPinned) {
                boundary++;
            }
        }

        // Default: clamp (Chrome-style, dragging across the boundary is
        // refused). Opt in to flipping the pinned state with
        // `togglePinOnCrossBoundaryDrag: true` (VS-Code-style). A drag that
        // originated in the pinned second row always flips: the row is the only
        // handle on a pinned tab in `separate-row` mode (its main-strip copy is
        // hidden), so dragging it out is a deliberate unpin regardless of the
        // clamp option.
        const flip =
            this._host.options.pinnedTabs?.togglePinOnCrossBoundaryDrag ===
                true || panelId === this._rowDragPanelId;

        if (dragged.api.isPinned) {
            // A pinned tab may land anywhere in [0, boundary].
            if (index <= boundary) {
                return { index };
            }
            return flip ? { index, pinned: false } : { index: boundary };
        }

        // An unpinned tab may land anywhere in [boundary, end].
        if (index >= boundary) {
            return { index };
        }
        return flip ? { index, pinned: true } : { index: boundary };
    }

    dispose(): void {
        this._disposable.dispose();
        for (const controller of this._secondRows.values()) {
            controller.dispose();
        }
        this._secondRows.clear();
        this._groups.clear();
    }
}

export const PinnedTabsModule: DockviewModule<IPinnedTabsHost> = defineModule<
    'pinnedTabsService',
    IPinnedTabsHost
>({
    name: 'PinnedTabs',
    options: ['pinnedTabs'],
    serviceKey: 'pinnedTabsService',
    // ContextMenuModule is an optional enhancer (it adds the Pin/Unpin menu
    // item only when present), not a hard dependency, so it is intentionally
    // not listed here.
    dependsOn: [],
    create: (host) => new PinnedTabsService(host),
});
