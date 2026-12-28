/*---------------------------------------------------------------------------------------------
 * Accreditation: This file is largly based upon the MIT licenced VSCode sourcecode found at:
 * https://github.com/microsoft/vscode/tree/main/src/vs/base/browser/ui/grid
 *--------------------------------------------------------------------------------------------*/

import {
    IView,
    Splitview,
    Orientation,
    Sizing,
    LayoutPriority,
    ISplitviewStyles,
    type VisibilityDistribution,
    type SashSettings,
} from '../splitview/splitview';
import { Emitter, Event } from '../events';
import { INodeDescriptor } from './gridview';
import { Node } from './types';
import { CompositeDisposable, IDisposable, Disposable } from '../lifecycle';
import { range } from '../math';

/** A node to adopt into a branch: see {@link BranchNode.replaceChildWith}. */
export interface AdoptedChild {
    readonly node: Node;
    /** The room the node takes along the branch's axis when it is shown. */
    readonly shownSize: number;
    readonly visible: boolean;
    /** A size along the branch's axis held for the node, if any. */
    readonly pendingSize?: number;
}

/**
 * The sizing to add a node hidden with: `shownSize` kept for when it is
 * shown, at least a pixel to come back to.
 */
function keptSizing(shownSize: number): Sizing {
    return Sizing.Invisible(Math.max(1, shownSize));
}

export interface GridChangeEvent {
    size?: number;
    orthogonalSize?: number;
    /** A sash was dragged, rather than a size or limit set by the app. */
    isSashEnd?: boolean;
    /** The size limits of a view changed. */
    isLimitChange?: boolean;
}

export class BranchNode extends CompositeDisposable implements IView {
    readonly element: HTMLElement;
    private readonly splitview: Splitview;
    private _orthogonalSize: number;
    private _size: number;
    private _childrenDisposable: IDisposable = Disposable.NONE;

    public readonly children: Node[] = [];

    /**
     * `minimumSize`/`maximumSize`/`priority` are aggregates over all children,
     * read repeatedly per frame inside `Splitview.resize` / `layoutViews`.
     * Because a grid is splitviews-of-splitviews, recomputing them on every
     * getter access (with array allocations) would make a sash drag O(children²)
     * with per-read allocation. These values only change on a structural
     * mutation, a visibility toggle, or a child's own constraints changing (which
     * surfaces as the child's `onDidChange`) — none of which fire during a plain
     * sash drag — so we cache them and invalidate on exactly those signals.
     * `undefined` means "dirty; recompute on read".
     */
    private _cachedMinimumSize: number | undefined;
    private _cachedMaximumSize: number | undefined;
    private _cachedPriority: LayoutPriority | undefined;

    private readonly _onDidChange = new Emitter<GridChangeEvent>();
    readonly onDidChange: Event<GridChangeEvent> = this._onDidChange.event;

    private readonly _onDidVisibilityChange = new Emitter<{
        visible: boolean;
    }>();
    readonly onDidVisibilityChange: Event<{
        visible: boolean;
    }> = this._onDidVisibilityChange.event;

    /**
     * Fired whenever this branch's cached aggregates are invalidated. A parent's
     * aggregate is built from ours, so it goes stale with us; the parent chains
     * on this signal (it only uncaches, no relayout).
     */
    private readonly _onDidInvalidateSizes = new Emitter<void>();
    readonly onDidInvalidateSizes: Event<void> =
        this._onDidInvalidateSizes.event;

    get width(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.size
            : this.orthogonalSize;
    }

    get height(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.orthogonalSize
            : this.size;
    }

    get minimumSize(): number {
        if (this._cachedMinimumSize === undefined) {
            let value = 0;
            for (let index = 0; index < this.children.length; index++) {
                if (this.splitview.isViewVisible(index)) {
                    value = Math.max(
                        value,
                        this.children[index].minimumOrthogonalSize
                    );
                }
            }
            this._cachedMinimumSize = value;
        }
        return this._cachedMinimumSize;
    }

    get maximumSize(): number {
        if (this._cachedMaximumSize === undefined) {
            let value = Number.POSITIVE_INFINITY;
            for (let index = 0; index < this.children.length; index++) {
                if (this.splitview.isViewVisible(index)) {
                    value = Math.min(
                        value,
                        this.children[index].maximumOrthogonalSize
                    );
                }
            }
            this._cachedMaximumSize = value;
        }
        return this._cachedMaximumSize;
    }

    get minimumOrthogonalSize(): number {
        return this.splitview.minimumSize;
    }

    get maximumOrthogonalSize(): number {
        return this.splitview.maximumSize;
    }

    get orthogonalSize(): number {
        return this._orthogonalSize;
    }

    get size(): number {
        return this._size;
    }

    get minimumWidth(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.minimumOrthogonalSize
            : this.minimumSize;
    }

    get minimumHeight(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.minimumSize
            : this.minimumOrthogonalSize;
    }

    get maximumWidth(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.maximumOrthogonalSize
            : this.maximumSize;
    }

    get maximumHeight(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.maximumSize
            : this.maximumOrthogonalSize;
    }

    get priority(): LayoutPriority {
        this._cachedPriority ??= this.computePriority();
        return this._cachedPriority;
    }

    private computePriority(): LayoutPriority {
        if (this.children.length === 0) {
            return LayoutPriority.Normal;
        }

        let hasHigh = false;
        let hasLow = false;
        for (const child of this.children) {
            const priority = child.priority ?? LayoutPriority.Normal;
            if (priority === LayoutPriority.High) {
                hasHigh = true;
            } else if (priority === LayoutPriority.Low) {
                hasLow = true;
            }
        }

        if (hasHigh) {
            return LayoutPriority.High;
        } else if (hasLow) {
            return LayoutPriority.Low;
        }

        return LayoutPriority.Normal;
    }

    private invalidateCachedSizes(): void {
        this._cachedMinimumSize = undefined;
        this._cachedMaximumSize = undefined;
        this._cachedPriority = undefined;
        this._onDidInvalidateSizes.fire();
    }

    get disabled(): boolean {
        return this.splitview.disabled;
    }

    set disabled(value: boolean) {
        this.splitview.disabled = value;
    }

    get styles(): ISplitviewStyles | undefined {
        return this._styles;
    }

    set styles(value: ISplitviewStyles | undefined) {
        this._styles = value;
        this.splitview.style(value);

        this.children.forEach((child) => {
            if (child instanceof BranchNode) {
                child.styles = value;
            }
        });
    }

    get margin(): number {
        return this.splitview.margin;
    }

    set margin(value: number) {
        this.splitview.margin = value;

        this.children.forEach((child) => {
            if (child instanceof BranchNode) {
                child.margin = value;
            }
        });
    }

    get visibilityDistribution(): VisibilityDistribution {
        return this.splitview.visibilityDistribution;
    }

    set visibilityDistribution(value: VisibilityDistribution) {
        this.splitview.visibilityDistribution = value;

        this.children.forEach((child) => {
            if (child instanceof BranchNode) {
                child.visibilityDistribution = value;
            }
        });
    }

    get proportionalLayout(): boolean {
        return this.splitview.proportionalLayout;
    }

    set proportionalLayout(value: boolean) {
        this.splitview.proportionalLayout = value;

        this.children.forEach((child) => {
            if (child instanceof BranchNode) {
                child.proportionalLayout = value;
            }
        });
    }

    constructor(
        readonly orientation: Orientation,
        proportionalLayout: boolean,
        private _styles: ISplitviewStyles | undefined,
        size: number,
        orthogonalSize: number,
        disabled: boolean,
        margin: number | undefined,
        visibilityDistribution: VisibilityDistribution | undefined,
        readonly sashSettings: SashSettings,
        childDescriptors?: INodeDescriptor[]
    ) {
        super();
        this._orthogonalSize = orthogonalSize;
        this._size = size;

        this.element = document.createElement('div');
        this.element.className = 'dv-branch-node';

        if (childDescriptors) {
            const descriptor = {
                views: childDescriptors.map((childDescriptor) => {
                    return {
                        view: childDescriptor.node,
                        size: childDescriptor.node.size,
                        // Honour an explicit `visible` flag for branch children
                        // too (not just leaves), so a hidden sub-grid restores
                        // hidden with its cached size rather than visible at 0.
                        visible: childDescriptor.visible ?? true,
                    };
                }),
                size: this.orthogonalSize,
            };

            this.children = childDescriptors.map((c) => c.node);
            this.splitview = new Splitview(
                this.element,
                {
                    orientation: this.orientation,
                    descriptor,
                    proportionalLayout,
                    styles: _styles,
                    margin,
                    visibilityDistribution,
                },
                sashSettings
            );
        } else {
            this.splitview = new Splitview(
                this.element,
                {
                    orientation: this.orientation,
                    proportionalLayout,
                    styles: _styles,
                    margin,
                    visibilityDistribution,
                },
                sashSettings
            );
            this.splitview.layout(this.size, this.orthogonalSize);
        }

        this.disabled = disabled;

        this.addDisposables(
            this._onDidChange,
            this._onDidVisibilityChange,
            this._onDidInvalidateSizes,
            this.splitview.onDidSashEnd(() => {
                this._onDidChange.fire({ isSashEnd: true });
            })
        );

        this.setupChildrenEvents();
    }

    setVisible(_visible: boolean): void {
        // noop
    }

    isChildVisible(index: number): boolean {
        if (index < 0 || index >= this.children.length) {
            throw new Error('Invalid index');
        }

        return this.splitview.isViewVisible(index);
    }

    setChildVisible(index: number, visible: boolean): void {
        if (index < 0 || index >= this.children.length) {
            throw new Error('Invalid index');
        }

        if (this.splitview.isViewVisible(index) === visible) {
            return;
        }

        const wereAllChildrenHidden = !this.hasVisibleChild();

        this.splitview.setViewVisible(index, visible);
        // a child's visibility changed, so our aggregate min/max are stale
        this.invalidateCachedSizes();
        const areAllChildrenHidden = !this.hasVisibleChild();

        // If all children are hidden then the parent should hide the entire splitview
        // If the entire splitview is hidden then the parent should show the splitview when a child is shown
        if (
            (visible && wereAllChildrenHidden) ||
            (!visible && areAllChildrenHidden)
        ) {
            this._onDidVisibilityChange.fire({ visible });
        }

        if (visible) {
            this.relayoutIfOverConstrained();
        }
    }

    /**
     * Shows the child at `index` over the whole branch, or with `undefined`
     * shows every child again. The children keep their sizes.
     */
    setMaximizedChild(index: number | undefined): void {
        this.splitview.setMaximizedView(index);
    }

    moveChild(from: number, to: number): void {
        if (from === to) {
            return;
        }

        if (from < 0 || from >= this.children.length) {
            throw new Error('Invalid from index');
        }

        if (from < to) {
            to--;
        }

        this.splitview.moveView(from, to);

        const child = this._removeChild(from);
        this._addChild(child, to);
    }

    getChildSize(index: number): number {
        if (index < 0 || index >= this.children.length) {
            throw new Error('Invalid index');
        }

        return this.splitview.getViewSize(index);
    }

    resizeChild(index: number, size: number): void {
        if (index < 0 || index >= this.children.length) {
            throw new Error('Invalid index');
        }

        this.splitview.resizeView(index, size);
    }

    public layout(size: number, orthogonalSize: number) {
        // A branch's internal splitview lays out along the axis orthogonal to
        // this branch's own grid axis, so size/orthogonalSize are deliberately
        // transposed here (mirrored by the width/height getters and flipNode).
        this._size = orthogonalSize;
        this._orthogonalSize = size;

        this.splitview.layout(orthogonalSize, size);
    }

    public addChild(
        node: Node,
        size: number | Sizing,
        index: number,
        skipLayout?: boolean
    ): void {
        if (index < 0 || index > this.children.length) {
            throw new Error('Invalid index');
        }

        const wereAllChildrenHidden =
            this.children.length > 0 && !this.hasVisibleChild();

        this.splitview.addView(node, size, index, skipLayout);
        this._addChild(node, index);

        // A visible child added to a branch whose children are all hidden
        // shows the branch, as showing one of those children would.
        if (wereAllChildrenHidden && this.hasVisibleChild()) {
            this._onDidVisibilityChange.fire({ visible: true });
        }

        if (!skipLayout) {
            this.relayoutIfOverConstrained();
        }
    }

    /**
     * Asks the parent to lay this branch out again when its children now
     * need more room than it has on either axis, as a split inside a branch
     * squeezed to its minimum does: the parent clamps the branch to that
     * minimum and lays its siblings out around it, and each ancestor does
     * the same in turn. A branch without room on an axis is hidden, or not
     * laid out yet, and is left alone.
     */
    relayoutIfOverConstrained(): void {
        const overConstrained =
            (this.orthogonalSize > 0 &&
                this.minimumSize > this.orthogonalSize) ||
            (this.size > 0 && this.minimumOrthogonalSize > this.size);

        if (overConstrained) {
            this._onDidChange.fire({});
        }
    }

    private hasVisibleChild(): boolean {
        for (let index = 0; index < this.splitview.length; index++) {
            if (this.splitview.isViewVisible(index)) {
                return true;
            }
        }
        return false;
    }

    getChildCachedVisibleSize(index: number): number | undefined {
        if (index < 0 || index >= this.children.length) {
            throw new Error('Invalid index');
        }

        return this.splitview.getViewCachedVisibleSize(index);
    }

    /**
     * The room the child at `index` takes along this branch's axis when it
     * is shown: its size, or, while it is hidden, the size kept for when it
     * is shown again.
     */
    getChildShownSize(index: number): number {
        return (
            this.getChildCachedVisibleSize(index) ?? this.getChildSize(index)
        );
    }

    captureLayout(): () => void {
        return this.splitview.captureLayout();
    }

    /** The size along this branch's axis held for the child at `index`, if any. */
    getChildPendingSize(index: number): number | undefined {
        return this.splitview.getViewPendingSize(index);
    }

    /**
     * Adds `node` at `index` with `shownSize` along this branch's axis,
     * hidden unless `visible`. A node adopted hidden keeps `shownSize`, at
     * least a pixel, for when it is shown. With `skipLayout` nothing is laid
     * out: for building a branch that its parent lays out afterwards.
     */
    adoptChild(
        node: Node,
        index: number,
        shownSize: number,
        visible: boolean,
        skipLayout?: boolean
    ): void {
        this.addChild(
            node,
            visible ? shownSize : keptSizing(shownSize),
            index,
            skipLayout
        );
    }

    /**
     * Adds `node` at `index` hidden, keeping for when it is shown the room
     * that `size` would give it if it were added shown.
     */
    addHiddenChild(node: Node, size: number | Sizing, index: number): void {
        this.addChild(node, keptSizing(this.shownSizeFor(size)), index);
    }

    private shownSizeFor(size: number | Sizing): number {
        if (typeof size === 'number') {
            return size;
        }
        switch (size.type) {
            case 'invisible':
                return size.cachedVisibleSize;
            case 'exact':
                return size.size;
            case 'split':
                if (size.index < this.children.length) {
                    return (
                        Math.max(
                            0,
                            this.getChildShownSize(size.index) - this.margin
                        ) / 2
                    );
                }
                break;
        }
        let shown = 0;
        for (let index = 0; index < this.splitview.length; index++) {
            if (this.splitview.isViewVisible(index)) {
                shown++;
            }
        }
        return Math.max(
            0,
            (this.splitview.size - this.margin * shown) / (shown + 1)
        );
    }

    /**
     * Lays out the children adopted with `skipLayout`, holding
     * `pendingSizes` (one per child, in order) until the branch has room for
     * them. Does nothing when none is held.
     */
    layoutWithPendingSizes(pendingSizes: (number | undefined)[]): void {
        if (pendingSizes.every((size) => size === undefined)) {
            return;
        }
        this.splitview.layoutAdoptedViews(
            range(this.children.length),
            pendingSizes
        );
        this.invalidateCachedSizes();
    }

    /**
     * Replaces the child at `index` with `nodes`, each with the room it
     * takes along this branch's axis when shown, and returns the child. The
     * room the child had goes to the nodes that are shown; when none is, it
     * is shared out as hiding the child would share it, and the branch hides
     * when no shown child is left, or shows when one arrives. Nothing is
     * laid out until the replacement is complete, so a node adopted hidden
     * is never laid out at a shown size.
     *
     * Nodes that are all hidden keep, together, the room the child had, less
     * the gaps between them, each in proportion to the room it kept: the
     * rooms kept by the hidden children of one branch overlap, as each took
     * the room of those hidden before it, so left as they are they would
     * claim more than the child's room when shown.
     */
    replaceChildWith(index: number, nodes: AdoptedChild[]): Node {
        if (nodes.length === 0) {
            throw new Error('Nothing to replace the child with');
        }

        const hadVisibleChild = this.hasVisibleChild();
        const allHidden = nodes.every(({ visible }) => !visible);

        let scale = 1;
        if (allHidden) {
            const room =
                this.getChildShownSize(index) -
                this.margin * (nodes.length - 1);
            const kept = nodes.reduce((total, n) => total + n.shownSize, 0);
            if (room > 0 && kept > 0) {
                scale = room / kept;
            }
        }

        const removed = this.removeChild(index, undefined, true);

        const indexes: number[] = [];
        nodes.forEach(({ node, shownSize, visible }, i) => {
            const at = index + i;
            this.splitview.addView(
                node,
                visible ? shownSize * scale : keptSizing(shownSize * scale),
                at,
                true
            );
            this._addChild(node, at);
            indexes.push(at);
        });

        this.splitview.layoutAdoptedViews(
            indexes,
            nodes.map(({ pendingSize }) => pendingSize)
        );
        this.invalidateCachedSizes();

        const hasVisibleChild = this.hasVisibleChild();
        if (hadVisibleChild !== hasVisibleChild) {
            this._onDidVisibilityChange.fire({ visible: hasVisibleChild });
        }

        this.relayoutIfOverConstrained();

        return removed;
    }

    public removeChild(
        index: number,
        sizing?: Sizing,
        skipLayout?: boolean
    ): Node {
        if (index < 0 || index >= this.children.length) {
            throw new Error('Invalid index');
        }

        const hadVisibleChild = this.hasVisibleChild();

        this.splitview.removeView(index, sizing, skipLayout);
        const child = this._removeChild(index);

        // Removing the last visible child of a branch that keeps two or more
        // children hides the branch, as hiding that child would. A branch
        // left with one child is flattened away by the gridview, which
        // re-parents that child itself, and a removal that skips the layout
        // is one step of a move that the caller completes; neither hides
        // the branch here.
        if (
            !skipLayout &&
            hadVisibleChild &&
            this.children.length > 1 &&
            !this.hasVisibleChild()
        ) {
            this._onDidVisibilityChange.fire({ visible: false });
        }

        return child;
    }

    private _addChild(node: Node, index: number): void {
        this.children.splice(index, 0, node);
        this.setupChildrenEvents();
    }

    private _removeChild(index: number): Node {
        const [child] = this.children.splice(index, 1);
        this.setupChildrenEvents();

        return child;
    }

    private setupChildrenEvents(): void {
        // the children set has just changed (add/remove/move), so any cached
        // aggregate min/max/priority is stale
        this.invalidateCachedSizes();

        this._childrenDisposable.dispose();

        this._childrenDisposable = new CompositeDisposable(
            Event.any<GridChangeEvent>(
                ...this.children.map((c) => c.onDidChange)
            )((e) => {
                /**
                 * indicate a change has occured to allows any re-rendering but don't bubble
                 * event because that was specific to this branch
                 */
                // a child's size or constraints changed; our cached aggregate
                // min/max/priority may no longer be valid
                this.invalidateCachedSizes();
                this._onDidChange.fire({
                    size: e.orthogonalSize,
                    isSashEnd: e.isSashEnd,
                    isLimitChange: e.isLimitChange,
                });
            }),
            ...this.children.map((c, i) => {
                if (c instanceof BranchNode) {
                    return new CompositeDisposable(
                        c.onDidVisibilityChange(({ visible }) => {
                            this.setChildVisible(i, visible);
                        }),
                        // a child branch's min/max went stale (a nested
                        // visibility toggle or add/remove fires no
                        // onDidChange), so our aggregate over it is stale too
                        c.onDidInvalidateSizes(() => {
                            this.invalidateCachedSizes();
                        })
                    );
                }
                return Disposable.NONE;
            })
        );
    }

    public dispose(): void {
        this._childrenDisposable.dispose();
        this.splitview.dispose();
        this.children.forEach((child) => child.dispose());

        super.dispose();
    }
}
