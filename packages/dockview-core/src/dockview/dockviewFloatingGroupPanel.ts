import { Overlay } from '../overlay/overlay';
import {
    CompositeDisposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import { Emitter, Event } from '../events';
import { Gridview } from '../gridview/gridview';
import { AnchoredBox } from '../types';
import { DockviewGroupPanel, IDockviewGroupPanel } from './dockviewGroupPanel';

export interface IDockviewFloatingGroupPanel {
    readonly group: IDockviewGroupPanel;
    position(bounds: Partial<AnchoredBox>): void;
}

/**
 * The subset of the dedicated floating title bar this panel needs to keep in
 * sync. Declared structurally to avoid a circular import on `FloatingTitleBar`.
 */
export interface IAnchorTrackingTitleBar extends IDisposable {
    readonly element: HTMLElement;
    setGroup(group: DockviewGroupPanel): void;
    updateDragAndDropState(): void;
}

export class DockviewFloatingGroupPanel
    extends CompositeDisposable
    implements IDockviewFloatingGroupPanel
{
    private _group: DockviewGroupPanel;
    private readonly _titleBar =
        new MutableDisposable<IAnchorTrackingTitleBar>();

    private readonly _onDidChangeAnchorGroup =
        new Emitter<DockviewGroupPanel>();
    /** Fires with the new anchor after `setAnchorGroup` reassigns it. */
    readonly onDidChangeAnchorGroup: Event<DockviewGroupPanel> =
        this._onDidChangeAnchorGroup.event;

    private readonly _onDidPosition = new Emitter<void>();
    /** Fires when the app moves or resizes the window with `position`. */
    readonly onDidPosition: Event<void> = this._onDidPosition.event;

    /**
     * The window's representative/anchor group. A floating window can host a
     * nested layout of several groups; the anchor is used for back-compat
     * single-group APIs and is reassigned when it leaves the window, or is
     * hidden while another group in the window is shown.
     */
    get group(): DockviewGroupPanel {
        return this._group;
    }

    get hasTitleBar(): boolean {
        return !!this._titleBar.value;
    }

    /** The element that moves the window: its title bar, or the empty space in
     *  the anchor group's tab bar when it has none. */
    get dragHandle(): HTMLElement {
        const element =
            this._titleBar.value?.element ??
            this._group.element.querySelector<HTMLElement>(
                '.dv-void-container'
            );
        if (!element) {
            throw new Error('dockview: failed to find drag handle');
        }
        return element;
    }

    /** Adds a title bar, which the window owns from then on, or removes it. */
    setTitleBar(titleBar: IAnchorTrackingTitleBar | undefined): void {
        this._titleBar.value = titleBar;
        this.overlay.setHeader(titleBar?.element);
        this.overlay.setDragHandle(this.dragHandle);
    }

    updateDragAndDropState(): void {
        this._titleBar.value?.updateDragAndDropState();
    }

    setAnchorGroup(group: DockviewGroupPanel): void {
        this._group = group;
        if (this._titleBar.value) {
            this._titleBar.value.setGroup(group);
        } else {
            this.overlay.setDragHandle(this.dragHandle);
        }
        this._onDidChangeAnchorGroup.fire(group);
    }

    constructor(
        group: DockviewGroupPanel,
        readonly overlay: Overlay,
        /**
         * The floating window hosts its own gridview so it can hold a nested
         * splitview layout of groups, not just a single group.
         */
        readonly gridview: Gridview,
        /** Set for this window alone, in place of `floatingGroupDragHandle`. */
        readonly dragHandleMode?: 'titlebar' | 'tabbar'
    ) {
        super();
        this._group = group;
        this.addDisposables(this._titleBar);
        this.addDisposables(this._onDidChangeAnchorGroup, overlay, {
            // The gridview owns the floating window's DOM subtree (mounted as
            // the overlay's content). Disposing it tears down the splitview;
            // it doesn't dispose the leaf views (groups), whose lifecycle is
            // owned by the component's `_groups` map.
            dispose: () => this.gridview.dispose(),
        });
        this.addDisposables(this._onDidPosition);
    }

    position(bounds: Partial<AnchoredBox>): void {
        this.overlay.setBounds(bounds);
        this._onDidPosition.fire();
    }
}
