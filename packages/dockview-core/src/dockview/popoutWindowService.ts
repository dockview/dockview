import { IDisposable } from '../lifecycle';
import { Emitter, Event } from '../events';
import { remove } from '../array';
import { PopupService } from './components/popupService';
import { PopoutWindow } from '../popoutWindow';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { SerializedPopoutGroup } from './dockviewComponent';
import { GroupPanelViewState } from './dockviewGroupPanelModel';
import { Gridview, ISerializedLeafNode } from '../gridview/gridview';
import { OverlayRenderContainer } from '../overlay/overlayRenderContainer';
import { DropTargetAnchorContainer } from '../dnd/dropTargetAnchorContainer';
import { defineModule } from './modules';

export interface PopoutGroupEntry {
    window: PopoutWindow;
    popoutGroup: DockviewGroupPanel;
    referenceGroup?: string;
    /**
     * The popout window hosts its own gridview so it can hold a nested
     * splitview layout of groups. `popoutGroup` is the window's anchor group.
     */
    gridview: Gridview;
    /**
     * Render / drop-target containers and window accessor for this popout, so
     * groups relocated into the window can be wired to its own document.
     */
    overlayRenderContainer: OverlayRenderContainer;
    dropTargetContainer: DropTargetAnchorContainer;
    getWindow: () => Window;
    popoutUrl?: string;
    /**
     * The window-scoped popup service shared by every group in this popout
     * window (resolved per-member via {@link IPopoutWindowService.findByGroup}
     * so overflow/context menus render in the correct window regardless of
     * which group is the anchor).
     */
    popupService: PopupService;
    /**
     * Promote a new anchor group after the current one leaves the window,
     * rebinding anchor-relative state (focus routing) to it.
     */
    setAnchorGroup: (group: DockviewGroupPanel) => void;
    disposable: { dispose: () => DockviewGroupPanel | undefined };
}

/**
 * Narrow callback surface the PopoutWindowService needs from its host.
 */
export interface IPopoutWindowHost {
    readonly isDisposed: boolean;
    getPanel(id: string): DockviewGroupPanel | undefined;
}

export interface IPopoutWindowService extends IDisposable {
    readonly entries: readonly PopoutGroupEntry[];

    readonly onDidRemove: Event<PopoutGroupEntry>;

    add(entry: PopoutGroupEntry): void;
    remove(entry: PopoutGroupEntry): void;

    findByGroup(group: DockviewGroupPanel): PopoutGroupEntry | undefined;
    findReferenceGroupId(group: DockviewGroupPanel): string | undefined;

    observeGridviewSize(
        popoutWindow: PopoutWindow,
        gridview: Gridview,
        overlayRenderContainer: OverlayRenderContainer
    ): IDisposable | undefined;

    readonly restorationPromise: Promise<void>;
    scheduleRestoration(
        delayMs: number,
        work: () => void | Promise<unknown>,
        onCancel?: () => void
    ): Promise<void>;
    finishRestoration(promises: Promise<void>[]): void;
    cancelPendingRestorations(): void;

    serialize(): SerializedPopoutGroup[];
    disposeAll(): void;
}

export class PopoutWindowService implements IPopoutWindowService {
    private readonly _host: IPopoutWindowHost;
    private readonly _entries: PopoutGroupEntry[] = [];
    private readonly _restorationCleanups = new Set<() => void>();
    private _restorationPromise: Promise<void> = Promise.resolve();

    private readonly _onDidRemove = new Emitter<PopoutGroupEntry>();
    readonly onDidRemove = this._onDidRemove.event;

    constructor(host: IPopoutWindowHost) {
        this._host = host;
    }

    get entries(): readonly PopoutGroupEntry[] {
        return this._entries;
    }

    get restorationPromise(): Promise<void> {
        return this._restorationPromise;
    }

    add(entry: PopoutGroupEntry): void {
        this._entries.push(entry);
    }

    remove(entry: PopoutGroupEntry): void {
        // Fire only on a genuine removal, and not while the host component is
        // tearing down (consumers don't want popout-removed events during
        // dispose).
        if (remove(this._entries, entry) && !this._host.isDisposed) {
            this._onDidRemove.fire(entry);
        }
    }

    findByGroup(group: DockviewGroupPanel): PopoutGroupEntry | undefined {
        // A popout window may host several groups in a nested gridview, so
        // match by membership (DOM containment) rather than only the anchor.
        return this._entries.find(
            (entry) =>
                entry.popoutGroup === group ||
                entry.gridview.element.contains(group.element)
        );
    }

    findReferenceGroupId(group: DockviewGroupPanel): string | undefined {
        return this._entries.find((entry) => entry.popoutGroup === group)
            ?.referenceGroup;
    }

    /**
     * The popout window's innerWidth/innerHeight are often 0/stale until it has
     * painted, and the nested gridview lays its children out to the size passed
     * to layout() (a plain group fills via CSS instead). To stop content
     * rendering into a zero box until a manual resize, and to avoid the race a
     * fixed number of animation frames had, observe the gridview element with
     * a ResizeObserver created in the popout window's own realm. A parent-realm
     * observer fires unreliably across the window boundary; a same-realm one
     * fires reliably, including the initial observation once the window is
     * sized.
     *
     * @returns a disposable that disconnects the observer, or `undefined` when
     * the popout realm has no ResizeObserver (e.g. jsdom).
     */
    observeGridviewSize(
        popoutWindow: PopoutWindow,
        gridview: Gridview,
        overlayRenderContainer: OverlayRenderContainer
    ): IDisposable | undefined {
        const PopoutResizeObserver = (
            popoutWindow.window as (Window & typeof globalThis) | undefined
        )?.ResizeObserver;
        if (!PopoutResizeObserver) {
            return undefined;
        }

        let lastWidth = -1;
        let lastHeight = -1;
        const relayout = () => {
            const win = popoutWindow.window;
            if (this._host.isDisposed || !win || win.closed) {
                return;
            }
            const width = Math.round(gridview.element.clientWidth);
            const height = Math.round(gridview.element.clientHeight);
            if (width === lastWidth && height === lastHeight) {
                return;
            }
            lastWidth = width;
            lastHeight = height;
            if (width > 0 && height > 0) {
                gridview.layout(width, height);
            }
            overlayRenderContainer.updateAllPositions();
        };
        const observer = new PopoutResizeObserver(() => {
            // Defer out of the observer callback into the popout's own frame to
            // size against the settled layout and to avoid resize-loop warnings.
            const raf = popoutWindow.window?.requestAnimationFrame;
            if (raf) {
                raf.call(popoutWindow.window, relayout);
            } else {
                relayout();
            }
        });
        observer.observe(gridview.element);
        return { dispose: () => observer.disconnect() };
    }

    /**
     * Runs `work` after `delayMs`, resolving once it has finished. Work that
     * returns a promise is awaited, so a caller holding
     * `restorationPromise` waits for the popout window itself rather than
     * only for the timer that starts it.
     */
    scheduleRestoration(
        delayMs: number,
        work: () => void | Promise<unknown>,
        onCancel?: () => void
    ): Promise<void> {
        return new Promise<void>((resolve) => {
            const cleanup = () => {
                this._restorationCleanups.delete(cleanup);
                clearTimeout(handle);
                onCancel?.();
                resolve();
            };
            const handle = setTimeout(() => {
                this._restorationCleanups.delete(cleanup);
                // Guard against the component being disposed before this
                // timer fires. Under React StrictMode the component is
                // mounted -> disposed -> remounted, and without this guard
                // the first instance's queued restoration would open a
                // second popout window. See issue #851.
                if (this._host.isDisposed) {
                    resolve();
                    return;
                }
                // Restoration failures are already reported by the work
                // itself; awaiters only need to know it has settled.
                Promise.resolve(work()).then(
                    () => resolve(),
                    () => resolve()
                );
            }, delayMs);
            this._restorationCleanups.add(cleanup);
        });
    }

    finishRestoration(promises: Promise<void>[]): void {
        this._restorationPromise = Promise.all(promises).then(() => void 0);
    }

    cancelPendingRestorations(): void {
        // Iterate a copy: cleanup() removes itself from _restorationCleanups as it goes.
        for (const cleanup of [...this._restorationCleanups]) {
            cleanup();
        }
        this._restorationCleanups.clear();
    }

    /** Whether a restored window could return its panels to this group: it is
     *  not when the group was closed, or moved into a popout itself. */
    private isInMainWindow(groupId: string | undefined): boolean {
        const group = groupId ? this._host.getPanel(groupId) : undefined;
        return !!group && group.api.location.type !== 'popout';
    }

    serialize(): SerializedPopoutGroup[] {
        return this._entries.map((entry) => {
            const grid = entry.gridview.serialize();
            const root = grid.root;
            const url =
                entry.popoutGroup.api.location.type === 'popout'
                    ? entry.popoutGroup.api.location.popoutUrl
                    : undefined;

            const base = {
                gridReferenceGroup: this.isInMainWindow(entry.referenceGroup)
                    ? entry.referenceGroup
                    : undefined,
                position: entry.window.dimensions(),
                url,
            };

            // A window of one shown group keeps the legacy `data` shape so
            // layouts round-trip byte-stably and older readers keep working;
            // other windows emit the nested `grid` form, which keeps each
            // group's visibility.
            if (
                root.type === 'branch' &&
                root.data.length === 1 &&
                root.data[0].type === 'leaf' &&
                root.data[0].visible !== false
            ) {
                return {
                    ...base,
                    data: (
                        root.data[0] as ISerializedLeafNode<GroupPanelViewState>
                    ).data,
                };
            }

            return { ...base, grid };
        });
    }

    disposeAll(): void {
        // Iterate a copy: dispose removes entries from _entries as it goes.
        for (const entry of [...this._entries]) {
            entry.disposable.dispose();
        }
    }

    dispose(): void {
        this.cancelPendingRestorations();
        this.disposeAll();
        this._onDidRemove.dispose();
    }
}

export const PopoutWindowModule = defineModule<
    'popoutWindowService',
    IPopoutWindowHost
>({
    name: 'PopoutWindow',
    serviceKey: 'popoutWindowService',
    create: (host) => new PopoutWindowService(host),
});
