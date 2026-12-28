import { themeSettingsOf } from '../../themeSettings';
import { addDisposableListener, Emitter, Event } from '../../../events';
import { CompositeDisposable } from '../../../lifecycle';
import {
    getPanelData,
    LocalSelectionTransfer,
    PanelTransfer,
} from '../../../dnd/dataTransfer';
import { toggleClass } from '../../../dom';
import { createPinButton } from '../../../svg';
import { DockviewComponent } from '../../dockviewComponent';
import { ITabRenderer } from '../../types';
import { DockviewGroupPanel } from '../../dockviewGroupPanel';
import {
    DroptargetEvent,
    DroptargetOverlayModel,
    IDropTarget,
    Position,
    WillShowOverlayEvent,
} from '../../../dnd/droptarget';
import {
    DragSourceOptions,
    html5Backend,
    IDragSource,
    pointerBackend,
} from '../../../dnd/backend';
import { LongPressDetector } from '../../../dnd/pointer/longPress';
import { IDockviewPanel } from '../../dockviewPanel';
import { DockviewHeaderDirection } from '../../options';
import { resolveDndCapabilities } from '../../dndCapabilities';
import { canMiddleClickCloseTab } from './tabCloseGestures';

let _tabId = 0;
/** Stable DOM id referenced by the tabpanel's `aria-labelledby`. */
const nextTabId = (): string => `dv-tab-${_tabId++}`;

export class Tab extends CompositeDisposable {
    private readonly _element: HTMLElement;
    private readonly dropTarget: IDropTarget;
    private readonly pointerDropTarget: IDropTarget;
    private content: ITabRenderer | undefined = undefined;
    private readonly html5DragSource: IDragSource;
    private readonly pointerDragSource: IDragSource;
    private readonly panelTransfer =
        LocalSelectionTransfer.getInstance<PanelTransfer>();
    private _direction: DockviewHeaderDirection = 'horizontal';
    private _pinIndicator: HTMLElement | undefined = undefined;
    private _rowElement: HTMLElement | undefined;
    private _isActive = false;
    private _isTabStop = false;

    private readonly _onPointDown = new Emitter<MouseEvent>();
    readonly onPointerDown: Event<MouseEvent> = this._onPointDown.event;

    private readonly _onTabClick = new Emitter<MouseEvent>();
    readonly onTabClick: Event<MouseEvent> = this._onTabClick.event;

    private readonly _onDropped = new Emitter<DroptargetEvent>();
    readonly onDrop: Event<DroptargetEvent> = this._onDropped.event;

    private readonly _onDragStart = new Emitter<DragEvent | PointerEvent>();
    readonly onDragStart = this._onDragStart.event;

    private readonly _onDragEnd = new Emitter<DragEvent | PointerEvent>();
    readonly onDragEnd = this._onDragEnd.event;

    readonly onWillShowOverlay: Event<WillShowOverlayEvent>;

    public get element(): HTMLElement {
        return this._element;
    }

    /** The element on screen that takes focus and keys: the tab's own, or the
     *  one standing in for it in the pinned row. */
    public get control(): HTMLElement {
        return this._rowElement ?? this._element;
    }

    constructor(
        public readonly panel: IDockviewPanel,
        private readonly accessor: DockviewComponent,
        private readonly group: DockviewGroupPanel
    ) {
        super();

        const caps = resolveDndCapabilities(this.accessor.options);

        this._element = document.createElement('div');
        this._element.className = 'dv-tab';
        this._element.draggable = caps.html5;
        this._element.id = nextTabId();
        this._updateSemantics();
        // Panel identity on the tab element so the multi-row wrap controller can
        // map a wrapped tab (read for its `offsetTop` row) back to its panel id
        // when computing the surplus set that spills to the overflow dropdown.
        // Tab-specific attribute name so it doesn't collide with generic
        // `[data-panel-id]` lookups elsewhere (e.g. the overlay render container).
        // `dataset.tabPanelId` maps to the `data-tab-panel-id` attribute.
        this._element.dataset.tabPanelId = this.panel.id;
        toggleClass(this.element, 'dv-inactive-tab', true);

        // Pinned tabs get a marker class (and, unless disabled, a compact
        // icon-only class). Driven off the panel's pinned state, and inert when
        // nothing is pinned (i.e. when the PinnedTabs module is absent).
        // Re-applied here because a reorder recreates the Tab.
        this._updatePinnedClasses();

        const canDisplayOverlay = (
            event: DragEvent | PointerEvent,
            position: Position
        ): boolean => {
            if (this.group.locked) {
                return false;
            }

            const data = getPanelData();

            if (this.accessor.id === data?.viewId) {
                // Smooth-reorder takes over the in-flight visual when active,
                // so individual tab overlays are suppressed for internal drags.
                if (
                    themeSettingsOf(this.accessor.options.theme)
                        .tabAnimation === 'smooth'
                ) {
                    return false;
                }

                // Reordering a group within its own strip never lands inside
                // another tab group: the reorder controller snaps the
                // insertion index out of any group range it falls in.
                // Offering a grouped tab's slot would advertise a landing the
                // drop won't take, so the boundary is left to the chip.
                // Ungrouped tabs keep their slots.
                //
                // Scoped to the source group: dropping a group onto another
                // group's tab is a move, not a reorder, and the reorder
                // controller has no part in it. Refusing it there leaves the
                // pointer backend with nothing to commit against.
                if (
                    data.tabGroupId &&
                    data.groupId === this.group.id &&
                    this.group.model.getTabGroupForPanel(this.panel.id)
                ) {
                    return false;
                }

                return true;
            }

            return this.group.model.canDisplayOverlay(event, position, 'tab');
        };

        this.dropTarget = html5Backend.createDropTarget(this._element, {
            acceptedTargetZones: ['left', 'right'],
            overlayModel: this._buildOverlayModel(),
            canDisplayOverlay,
            getOverrideTarget: () => group.model.dropTargetContainer?.model,
        });

        this.pointerDropTarget = pointerBackend.createDropTarget(
            this._element,
            {
                acceptedTargetZones: ['left', 'right'],
                overlayModel: this._buildOverlayModel(),
                canDisplayOverlay,
                getOverrideTarget: () => group.model.dropTargetContainer?.model,
            }
        );

        const sharedDragOptions: DragSourceOptions = {
            getData: () => {
                this.panelTransfer.setData(
                    [
                        new PanelTransfer(
                            this.accessor.id,
                            this.group.id,
                            this.panel.id
                        ),
                    ],
                    PanelTransfer.prototype
                );
                return {
                    dispose: () => {
                        this.panelTransfer.clearData(PanelTransfer.prototype);
                    },
                };
            },
            // 30/-10 matches the HTML5 setDragImage offset that has been
            // shipped for years; pointer backend wraps in PointerGhost,
            // HTML5 backend feeds into setDragImage.
            createGhost: () => ({
                element: this._buildGhostElement(),
                offsetX: 30,
                offsetY: -10,
            }),
            onDragStart: (event) => {
                this._onDragStart.fire(event);
                // A vetoed drag (`onWillDragPanel` called `preventDefault()`)
                // gets no `dragend` to strip the class again.
                if (
                    !event.defaultPrevented &&
                    !(event instanceof PointerEvent) &&
                    themeSettingsOf(this.accessor.options.theme)
                        .tabAnimation === 'smooth'
                ) {
                    // Delay collapse to next frame so the browser
                    // captures the full drag image first.
                    requestAnimationFrame(() => {
                        toggleClass(this.element, 'dv-tab--dragging', true);
                    });
                }
            },
            onDragEnd: (event) => {
                this._onDragEnd.fire(event);
            },
        };

        this.html5DragSource = html5Backend.createDragSource(this._element, {
            ...sharedDragOptions,
            disabled: !caps.html5,
        });

        this.pointerDragSource = pointerBackend.createDragSource(
            this._element,
            {
                ...sharedDragOptions,
                disabled: !caps.pointer,
                touchOnly: !caps.pointerHandlesMouse,
                isCancelled: () =>
                    !resolveDndCapabilities(this.accessor.options).pointer,
            }
        );

        // Both droptargets feed the same downstream stream; consumers don't
        // need to know which path produced the overlay.
        this.onWillShowOverlay = Event.any(
            this.dropTarget.onWillShowOverlay,
            this.pointerDropTarget.onWillShowOverlay
        );

        this.addDisposables(
            this._onPointDown,
            this._onTabClick,
            this._onDropped,
            this._onDragStart,
            this._onDragEnd,
            this.accessor.onDidOptionsChange(() => {
                const model = this._buildOverlayModel();
                this.dropTarget.setOverlayModel(model);
                this.pointerDropTarget.setOverlayModel(model);
                // `pinnedTabs.compact` may have changed.
                this._updatePinnedClasses();
            }),
            this.panel.api?.onDidChangePinned?.(() => {
                this._updatePinnedClasses();
            }) ?? { dispose: () => {} },
            this.panel.api?.onDidTitleChange?.(() => {
                this._updateSemantics();
            }) ?? { dispose: () => {} },
            addDisposableListener(this._element, 'dragend', () => {
                // The shared onDragEnd handler already fires _onDragEnd via
                // the HTML5 backend; just strip the dragging class here.
                toggleClass(this.element, 'dv-tab--dragging', false);
            }),
            this.html5DragSource,
            addDisposableListener(this._element, 'pointerdown', (event) => {
                this._onPointDown.fire(event);
            }),
            addDisposableListener(this._element, 'click', (event) => {
                this._onTabClick.fire(event);
            }),
            addDisposableListener(this._element, 'contextmenu', (event) => {
                // After a touch long-press, don't let a later finger move arm
                // a drag under the menu, whether ours or a host's.
                this.pointerDragSource.cancelPending();
                // A host listener that already called `preventDefault()`
                // (e.g. to show its own menu) vetoes the built-in one.
                if (event.defaultPrevented) {
                    return;
                }
                this.accessor.contextMenuService?.show(
                    this.panel,
                    this.group,
                    event
                );
            }),
            // Middle-button press: stop the browser's autoscroll cursor so the
            // matching `auxclick` reads as a close gesture.
            addDisposableListener(this._element, 'mousedown', (event) => {
                if (event.button === 1 && this._middleClickCloses()) {
                    event.preventDefault();
                }
            }),
            // Middle-click closes the tab (`tabCloseGestures.middleClick`).
            // `auxclick` only reaches this element when press and release both
            // land on this tab.
            addDisposableListener(this._element, 'auxclick', (event) => {
                if (
                    event.button !== 1 ||
                    event.defaultPrevented ||
                    !this._middleClickCloses()
                ) {
                    return;
                }
                event.preventDefault();
                this.panel.api.close();
            }),
            // A touch long-press arrives as the `contextmenu` above.
            new LongPressDetector(this._element),
            this.dropTarget.onDrop((event) => {
                this._onDropped.fire(event);
            }),
            this.pointerDropTarget.onDrop((event) => {
                this._onDropped.fire(event);
            }),
            this.dropTarget,
            this.pointerDropTarget,
            this.pointerDragSource
        );
    }

    private _middleClickCloses(): boolean {
        return canMiddleClickCloseTab(this.accessor, this.group);
    }

    private _updatePinnedClasses(): void {
        const pinned = this.panel.api?.isPinned ?? false;
        // Compact (icon-only) is opt-in: dockview's default tab has no favicon,
        // so a pinned tab keeps its title by default and just gains a pin glyph.
        const compact =
            pinned && this.accessor.options.pinnedTabs?.compact === true;
        toggleClass(this.element, 'dv-tab--pinned', pinned);
        toggleClass(this.element, 'dv-tab--pinned-compact', compact);

        this._updateSemantics();

        // A real inline pin glyph (inherits `currentColor` via `.dv-svg`),
        // more robust and themeable than a CSS mask, and the only visual
        // identity a compact pinned tab has. Only injected for the default tab
        // renderer: a custom `tabComponent` owns its own markup, so we don't
        // prepend a glyph or force flex layout on it (it still gets the
        // `dv-tab--pinned` class to style itself).
        const wantGlyph = pinned && !this.panel.api?.tabComponent;
        if (wantGlyph && !this._pinIndicator) {
            const indicator = document.createElement('div');
            indicator.className = 'dv-tab-pin';
            indicator.appendChild(createPinButton());
            this._element.insertBefore(indicator, this._element.firstChild);
            this._pinIndicator = indicator;
        } else if (!wantGlyph && this._pinIndicator) {
            this._pinIndicator.remove();
            this._pinIndicator = undefined;
        }
    }

    public setActive(isActive: boolean): void {
        toggleClass(this.element, 'dv-active-tab', isActive);
        toggleClass(this.element, 'dv-inactive-tab', !isActive);
        this._isActive = isActive;
        // The roving tab stop starts at the active tab; the arrow keys move it
        // from there.
        this._isTabStop = isActive;
        this._updateSemantics();
    }

    /** Make this the strip's one tab stop, or not. */
    public setTabStop(isTabStop: boolean): void {
        this._isTabStop = isTabStop;
        this._updateSemantics();
    }

    /** Show the tab as `element`, in the pinned row, in place of its own. */
    public setRowElement(element: HTMLElement | undefined): void {
        this._rowElement = element;
        if (element) {
            element.id = `${this._element.id}-pinned`;
            element.dataset.tabPanelId = this.panel.id;
            this._updateSemantics();
        }
    }

    /** WAI-ARIA Tabs pattern, on the tab's own element and in the pinned row. */
    private _updateSemantics(): void {
        const { panel } = this;
        const contentId = this.group?.model?.contentContainerId;
        for (const element of [this._element, this._rowElement]) {
            if (!element) {
                continue;
            }
            element.tabIndex = this._isTabStop ? 0 : -1;
            element.setAttribute('role', 'tab');
            element.setAttribute('aria-selected', String(this._isActive));
            // Named by its title, not by all that a custom tab holds. The
            // tabpanel takes its name from here too.
            element.setAttribute('aria-label', panel.title ?? panel.id);
            if (contentId) {
                element.setAttribute('aria-controls', contentId);
            }
            // The pin glyph is hidden from assistive technology, and a custom
            // tab may not show one, so the tab itself says it is pinned.
            if (panel.api?.isPinned) {
                element.setAttribute(
                    'aria-description',
                    this.accessor.api.messages.pinnedTab()
                );
            } else {
                element.removeAttribute('aria-description');
            }
        }
    }

    public setContent(part: ITabRenderer): void {
        if (this.content) {
            this.content.element.remove();
        }
        this.content = part;
        this._element.appendChild(this.content.element);
    }

    private _buildOverlayModel(): DroptargetOverlayModel {
        // An app-supplied model (the dropOverlayModel option) takes precedence
        // over the theme-derived default for this tab.
        const custom = this.accessor.resolveDropOverlayModel?.(
            'tab',
            this.group
        );
        if (custom) {
            return this._withEdgeLines(custom);
        }
        // 'line' themes render a 4px insertion strip at the tab edge via the
        // anchor container's small-boundary path.  'fill' themes render a
        // half-width highlighted area, so we disable the small-boundary path
        // entirely (boundary = 0 ⟹ isSmall always false).
        const smallBoundary =
            themeSettingsOf(this.accessor.options.theme).dndTabIndicator ===
            'line'
                ? Number.POSITIVE_INFINITY
                : 0;
        return this._withEdgeLines({
            activationSize: { value: 50, type: 'percentage' as const },
            smallWidthBoundary: smallBoundary,
            smallHeightBoundary: smallBoundary,
        });
    }

    /**
     * The right half of one tab and the left half of the next drop into the
     * same slot, so their insertion lines are centred in the gap between the
     * two and draw as one. A model that places its own lines keeps them.
     */
    private _withEdgeLines(
        model: DroptargetOverlayModel
    ): DroptargetOverlayModel {
        return {
            edgeLineOffset: (edge, size) => this._lineOffsetAt(edge, size),
            ...model,
        };
    }

    /**
     * How far outside `edge` the insertion line's centre sits: half the gap
     * to the neighbour, snapped to a device pixel. Both tabs either side of a
     * gap snap the same midpoint, so they draw the line on the same pixels.
     */
    private _lineOffsetAt(
        edge: Position,
        size: { width: number; height: number }
    ): number | undefined {
        const half = this._halfGapAt(edge);
        if (half === undefined) {
            return undefined;
        }
        const box = this._element.getBoundingClientRect();
        const leading = edge === 'left' || edge === 'top';
        // Trailing edges are measured from the box the overlay is laid out
        // over, not the exact rendered size, or the line lands a fraction off
        // its neighbour's.
        let edgeAt: number;
        switch (edge) {
            case 'left':
                edgeAt = box.left;
                break;
            case 'right':
                edgeAt = box.left + size.width;
                break;
            case 'top':
                edgeAt = box.top;
                break;
            default:
                edgeAt = box.top + size.height;
        }
        const outward = leading ? -1 : 1;
        const scale =
            this._element.ownerDocument.defaultView?.devicePixelRatio || 1;
        const centre = Math.round((edgeAt + outward * half) * scale) / scale;
        return (centre - edgeAt) * outward;
    }

    /**
     * This tab's drop target in a backend, for the strip to pass on the drags
     * that land in the gap beside it.
     */
    dropTargetFor(backend: 'html5' | 'pointer'): IDropTarget {
        return backend === 'html5' ? this.dropTarget : this.pointerDropTarget;
    }

    /**
     * Half the gap between this tab's `edge` and the tab (or chip) next to it
     * on that side, or `undefined` when nothing is next to that edge in the
     * same row or column. Measured, so it follows the theme's tab gap and
     * margins, either writing direction and vertical strips.
     */
    private _halfGapAt(edge: Position): number | undefined {
        const box = this._element.getBoundingClientRect();
        const acrossX = edge === 'left' || edge === 'right';
        for (const sibling of [
            this._element.previousElementSibling,
            this._element.nextElementSibling,
        ]) {
            if (!(sibling instanceof HTMLElement)) {
                continue;
            }
            const other = sibling.getBoundingClientRect();
            const sameLine = acrossX
                ? other.top < box.bottom && other.bottom > box.top
                : other.left < box.right && other.right > box.left;
            if (!sameLine) {
                continue;
            }
            let gap: number;
            switch (edge) {
                case 'right':
                    gap = other.left - box.right;
                    break;
                case 'left':
                    gap = box.left - other.right;
                    break;
                case 'bottom':
                    gap = other.top - box.bottom;
                    break;
                default:
                    gap = box.top - other.bottom;
            }
            // A neighbour on the other side has a negative gap; allow a
            // sub-pixel overlap from rounding.
            if (gap > -1) {
                return Math.max(0, gap) / 2;
            }
        }
        return undefined;
    }

    public setDirection(direction: DockviewHeaderDirection): void {
        this._direction = direction;
        const zones =
            direction === 'vertical' ? ['top', 'bottom'] : ['left', 'right'];
        this.dropTarget.setTargetZones(zones as any);
        this.pointerDropTarget.setTargetZones(zones as any);
    }

    public updateDragAndDropState(): void {
        const caps = resolveDndCapabilities(this.accessor.options);
        this._element.draggable = caps.html5;
        this.html5DragSource.setDisabled(!caps.html5);
        this.pointerDragSource.setDisabled(!caps.pointer);
        this.pointerDragSource.setTouchOnly(!caps.pointerHandlesMouse);
    }

    /**
     * Vertical tabs are flipped to horizontal so the ghost stays readable
     * during the drag rather than appearing sideways-rotated.
     */
    private _buildGhostElement(): HTMLElement {
        const style = getComputedStyle(this.element);
        const newNode = this.element.cloneNode(true) as HTMLElement;
        const isVertical = this._direction === 'vertical';

        const verticalSkip = new Set([
            'writing-mode',
            'inline-size',
            'block-size',
            'min-inline-size',
            'min-block-size',
            'max-inline-size',
            'max-block-size',
            'margin-inline',
            'margin-inline-start',
            'margin-inline-end',
            'margin-block',
            'margin-block-start',
            'margin-block-end',
            'padding-inline',
            'padding-inline-start',
            'padding-inline-end',
            'padding-block',
            'padding-block-start',
            'padding-block-end',
        ]);

        Array.from(style).forEach((key) => {
            if (isVertical && verticalSkip.has(key)) {
                return;
            }
            newNode.style.setProperty(
                key,
                style.getPropertyValue(key),
                style.getPropertyPriority(key)
            );
        });

        if (isVertical) {
            newNode.style.setProperty('writing-mode', 'horizontal-tb');
            newNode.style.setProperty('width', style.height);
            newNode.style.setProperty('height', style.width);
        }

        newNode.style.position = 'absolute';
        newNode.classList.add('dv-tab-ghost-drag');

        return newNode;
    }
}
