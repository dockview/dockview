/*---------------------------------------------------------------------------------------------
 * Accreditation: This file is largly based upon the MIT licenced VSCode sourcecode found at:
 * https://github.com/microsoft/vscode/tree/main/src/vs/base/browser/ui/grid
 *--------------------------------------------------------------------------------------------*/

import {
    ISplitviewStyles,
    LayoutPriority,
    Orientation,
    Sizing,
    type VisibilityDistribution,
    type SashSettings,
} from '../splitview/splitview';
import { tail } from '../array';
import { LeafNode } from './leafNode';
import { type AdoptedChild, BranchNode } from './branchNode';
import { Node } from './types';
import { Emitter, Event } from '../events';
import { IDisposable, MutableDisposable } from '../lifecycle';
import { Position } from '../dnd/droptarget';
import { fromExtent, toExtent } from '../splitview/gapShare';

function findLeaf(candiateNode: Node, last: boolean): LeafNode {
    if (candiateNode instanceof LeafNode) {
        return candiateNode;
    }
    if (candiateNode instanceof BranchNode) {
        return findLeaf(
            candiateNode.children[last ? candiateNode.children.length - 1 : 0],
            last
        );
    }
    throw new Error('invalid node');
}

/** Every leaf under `node`, with whether it is shown in its branch. */
function leavesOf(node: Node): { leaf: LeafNode; visible: boolean }[] {
    if (node instanceof LeafNode) {
        return [{ leaf: node, visible: true }];
    }
    return node.children.flatMap((child, index) =>
        child instanceof LeafNode
            ? [{ leaf: child, visible: node.isChildVisible(index) }]
            : leavesOf(child)
    );
}

/**
 * Copies of the nodes of `root` to adopt into a branch of `orientation`,
 * taking `room` along its axis between them: `root` itself if it splits the
 * other way, or else its children, each keeping its share of the room.
 */
function adoptedTree(
    root: BranchNode,
    orientation: Orientation,
    room: number
): AdoptedChild[] {
    if (root.orientation !== orientation) {
        return [
            {
                node: cloneNode(root, root.size, root.orthogonalSize),
                shownSize: room,
                visible: root.children.some((_, i) => root.isChildVisible(i)),
            },
        ];
    }
    const scale = root.size > 0 ? room / root.size : 1;
    return root.children.map((child, i) => ({
        node: cloneNode(child, child.size, child.orthogonalSize),
        shownSize: root.getChildShownSize(i) * scale,
        visible: root.isChildVisible(i),
    }));
}

function cloneNode<T extends Node>(
    node: T,
    size: number,
    orthogonalSize: number
): T {
    if (node instanceof BranchNode) {
        const result = new BranchNode(
            node.orientation,
            node.proportionalLayout,
            node.styles,
            size,
            orthogonalSize,
            node.disabled,
            node.margin,
            node.visibilityDistribution,
            node.sashSettings
        );

        for (let i = node.children.length - 1; i >= 0; i--) {
            const child = node.children[i];
            const visible = node.isChildVisible(i);

            // a shown child keeps its size, fractional under a gap; a hidden
            // one keeps whole pixels
            result.adoptChild(
                cloneNode(child, child.size, child.orthogonalSize),
                0,
                visible
                    ? node.getChildSize(i)
                    : Math.round(node.getChildShownSize(i)),
                visible,
                true
            );
        }

        // sizes held for the children carry over, in pixels
        result.layoutWithPendingSizes(
            node.children.map((_, i) => node.getChildPendingSize(i))
        );

        return result as T;
    } else {
        return new LeafNode(node.view, node.orientation, orthogonalSize) as T;
    }
}

function flipNode<T extends Node>(
    node: T,
    size: number,
    orthogonalSize: number
): T {
    if (node instanceof BranchNode) {
        const result = new BranchNode(
            orthogonal(node.orientation),
            node.proportionalLayout,
            node.styles,
            size,
            orthogonalSize,
            node.disabled,
            node.margin,
            node.visibilityDistribution,
            node.sashSettings
        );

        let totalSize = 0;

        // A hidden branch is laid out at size 0, so its children have nothing
        // to scale against. Keep their cached sizes as they are rather than
        // collapsing them to 0.
        const cachedSizeScale = node.size === 0 ? 1 : size / node.size;

        for (let i = node.children.length - 1; i >= 0; i--) {
            const child = node.children[i];
            const visible = node.isChildVisible(i);
            const childSize = node.getChildSize(i);

            let newSize =
                node.size === 0
                    ? 0
                    : Math.round((size * childSize) / node.size);
            totalSize += newSize;

            // The last view to add should adjust to rounding errors
            if (i === 0) {
                newSize += size - totalSize;
            }

            result.adoptChild(
                flipNode(child, orthogonalSize, newSize),
                0,
                visible
                    ? newSize
                    : Math.round(node.getChildShownSize(i) * cachedSizeScale),
                visible,
                true
            );
        }

        // sizes held for the children carry over, in pixels
        result.layoutWithPendingSizes(
            node.children.map((_, i) => node.getChildPendingSize(i))
        );

        return result as T;
    } else {
        return new LeafNode(
            node.view,
            orthogonal(node.orientation),
            orthogonalSize
        ) as T;
    }
}

export function indexInParent(element: HTMLElement): number {
    const parentElement = element.parentElement;

    if (!parentElement) {
        throw new Error('Invalid grid element');
    }

    let el = parentElement.firstElementChild;
    let index = 0;

    while (el !== element && el !== parentElement.lastElementChild && el) {
        el = el.nextElementSibling;
        index++;
    }

    return index;
}

/**
 * Find the grid location of a specific DOM element by traversing the parent
 * chain and finding each child index on the way.
 *
 * This will break as soon as DOM structures of the Splitview or Gridview change.
 */
export function getGridLocation(element: HTMLElement): number[] {
    const parentElement = element.parentElement;

    if (!parentElement) {
        throw new Error('Invalid grid element');
    }

    if (/\bdv-grid-view\b/.test(parentElement.className)) {
        return [];
    }

    const index = indexInParent(parentElement);
    const ancestor = parentElement.parentElement!.parentElement!.parentElement!;
    return [...getGridLocation(ancestor), index];
}

/**
 * A split or exact sizing for a view added beside a leaf that is wrapped in a
 * new branch: the wrapped leaf is the new view's only sibling, at index 0.
 */
function toWrappedSiblingIndex(size: number | Sizing): number | Sizing {
    if (typeof size === 'number') {
        return size;
    }
    if (size.type === 'split') {
        return { type: 'split', index: 0 };
    }
    if (size.type === 'exact') {
        return { type: 'exact', size: size.size, index: 0 };
    }
    return size;
}

export function getRelativeLocation(
    rootOrientation: Orientation,
    location: number[],
    direction: Position
): number[] {
    const orientation = getLocationOrientation(rootOrientation, location);
    const directionOrientation = getDirectionOrientation(direction);

    if (orientation === directionOrientation) {
        const [rest, _index] = tail(location);
        let index = _index;

        if (direction === 'right' || direction === 'bottom') {
            index += 1;
        }

        return [...rest, index];
    } else {
        const index = direction === 'right' || direction === 'bottom' ? 1 : 0;
        return [...location, index];
    }
}

export function getDirectionOrientation(direction: Position): Orientation {
    return direction === 'top' || direction === 'bottom'
        ? Orientation.VERTICAL
        : Orientation.HORIZONTAL;
}

export function getLocationOrientation(
    rootOrientation: Orientation,
    location: number[]
): Orientation {
    return location.length % 2 === 0
        ? orthogonal(rootOrientation)
        : rootOrientation;
}

export interface IViewSize {
    width?: number;
    height?: number;
}

export interface IGridView {
    readonly onDidChange: Event<IViewSize | undefined>;
    readonly element: HTMLElement;
    readonly minimumWidth: number;
    readonly maximumWidth: number;
    readonly minimumHeight: number;
    readonly maximumHeight: number;
    readonly isVisible: boolean;
    priority?: LayoutPriority;
    layout(width: number, height: number): void;
    toJSON(): object;
    fromJSON?(json: object): void;
    snap?: boolean;
    setVisible?(visible: boolean): void;
}

export const orthogonal = (orientation: Orientation) =>
    orientation === Orientation.HORIZONTAL
        ? Orientation.VERTICAL
        : Orientation.HORIZONTAL;

export interface GridLeafNode<T extends IGridView> {
    readonly view: T;
    readonly cachedVisibleSize: number | undefined;
    /** The rendered size. */
    readonly box: { width: number; height: number };
    /**
     * The space the node occupies in its parent along the parent's axis:
     * the rendered size plus the node's share of the gaps between the
     * parent's children. Undefined for the root.
     */
    readonly extent: number | undefined;
}

export interface GridBranchNode<T extends IGridView> {
    readonly children: GridNode<T>[];
    /** The rendered size. */
    readonly box: { width: number; height: number };
    readonly cachedVisibleSize: number | undefined;
    /** See {@link GridLeafNode.extent}. */
    readonly extent: number | undefined;
}

export type GridNode<T extends IGridView> = GridLeafNode<T> | GridBranchNode<T>;

export function isGridBranchNode<T extends IGridView>(
    node: GridNode<T>
): node is GridBranchNode<T> {
    return !!(node as any).children;
}

export interface SerializedGridObject<T> {
    type: 'leaf' | 'branch';
    data: T | SerializedGridObject<T>[];
    size?: number;
    visible?: boolean;
}

const serializeBranchNode = <T extends IGridView>(
    node: GridNode<T>,
    orientation: Orientation
): SerializedGridObject<any> => {
    // A visible node persists its extent in its parent, not its rendered
    // size: the extent sums to the parent's size and does not depend on the
    // theme's gap, so a layout saved under one theme loads the same under
    // another. The root has no parent and persists its rendered size.
    const size =
        node.extent ??
        (orientation === Orientation.VERTICAL
            ? node.box.width
            : node.box.height);

    if (!isGridBranchNode(node)) {
        if (typeof node.cachedVisibleSize === 'number') {
            return {
                type: 'leaf',
                data: node.view.toJSON(),
                size: node.extent ?? node.cachedVisibleSize,
                visible: false,
            };
        }

        return { type: 'leaf', data: node.view.toJSON(), size };
    }

    const data = node.children.map((c) =>
        serializeBranchNode(c, orthogonal(orientation))
    );

    // A branch that is hidden in its parent (all its children collapsed) has a
    // cached visible size; carry it through symmetrically with leaf nodes so
    // the branch round-trips hidden instead of loading visible at size 0.
    if (typeof node.cachedVisibleSize === 'number') {
        return {
            type: 'branch',
            data,
            size: node.extent ?? node.cachedVisibleSize,
            visible: false,
        };
    }

    return {
        type: 'branch',
        data,
        size,
    };
};

export interface ISerializedLeafNode<T = any> {
    type: 'leaf';
    data: T;
    /**
     * The space the node occupies in its parent along the parent's axis,
     * including its share of the gaps between the parent's children. The
     * sizes of a parent's children sum to the parent's own size along that
     * axis. For a hidden node, the size it had when last visible.
     */
    size: number;
    visible?: boolean;
}

export interface ISerializedBranchNode {
    type: 'branch';
    data: ISerializedNode[];
    /** See {@link ISerializedLeafNode.size}. */
    size: number;
    visible?: boolean;
}

export type ISerializedNode = ISerializedLeafNode | ISerializedBranchNode;

export interface INodeDescriptor {
    node: Node;
    visible?: boolean;
}

export interface IViewDeserializer {
    fromJSON: (data: ISerializedLeafNode) => IGridView;
}

export interface SerializedNodeDescriptor {
    location: number[];
}

export interface SerializedGridview<T> {
    root: SerializedGridObject<T>;
    width: number;
    height: number;
    orientation: Orientation;
    maximizedNode?: SerializedNodeDescriptor;
}

export interface MaximizedViewChanged {
    view: IGridView;
    isMaximized: boolean;
}

export class Gridview implements IDisposable {
    readonly element: HTMLElement;

    private _root: BranchNode | undefined;
    private _locked = false;
    private _margin = 0;
    private _visibilityDistribution: VisibilityDistribution = 'last';
    /**
     * Read by reference by every branch's splitview, so a change reaches
     * every row and column at once. Dockview passes its main gridview's
     * object to its floating and popout gridviews, so they follow too.
     */
    readonly sashSettings: SashSettings;
    /**
     * The maximised leaf, whether it is shown in the layout behind the
     * maximise, and the branches from the root down to it. Every change to
     * the tree ends the maximise first, except adding a leaf to an existing
     * branch behind it, showing a leaf behind it in the layout, and moving a
     * tree into the room of a leaf behind it (`addViewBehindMaximizedView`,
     * `showViewBehindMaximizedView`, `moveTreeTo`), which leave the path as
     * it is, so these hold until it ends.
     */
    private _maximizedNode:
        | { leaf: LeafNode; visible: boolean; path: BranchNode[] }
        | undefined = undefined;
    private readonly disposable: MutableDisposable = new MutableDisposable();

    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();
    readonly onDidChange: Event<{ size?: number; orthogonalSize?: number }> =
        this._onDidChange.event;

    private readonly _onDidViewVisibilityChange = new Emitter<void>();
    readonly onDidViewVisibilityChange = this._onDidViewVisibilityChange.event;

    private readonly _onDidMaximizedNodeChange =
        new Emitter<MaximizedViewChanged>();
    readonly onDidMaximizedNodeChange = this._onDidMaximizedNodeChange.event;

    public get length(): number {
        return this._root ? this._root.children.length : 0;
    }

    public get orientation(): Orientation {
        return this.root.orientation;
    }

    public set orientation(orientation: Orientation) {
        if (this.root.orientation === orientation) {
            return;
        }

        this.exitMaximizedView();
        const { size, orthogonalSize } = this.root;
        // Flipping orientation transposes the axes, so the swapped argument
        // order into flipNode is intentional.
        this.root = flipNode(this.root, orthogonalSize, size);
        this.root.layout(size, orthogonalSize);
    }

    get width(): number {
        return this.root.width;
    }

    get height(): number {
        return this.root.height;
    }

    get minimumWidth(): number {
        return this.root.minimumWidth;
    }

    get minimumHeight(): number {
        return this.root.minimumHeight;
    }

    get maximumWidth(): number {
        return this.root.maximumWidth;
    }

    get maximumHeight(): number {
        return this.root.maximumHeight;
    }

    get locked(): boolean {
        return this._locked;
    }

    set locked(value: boolean) {
        this._locked = value;

        const branch: Node[] = [this.root];

        /**
         * simple depth-first-search to cover all nodes
         *
         * @see https://en.wikipedia.org/wiki/Depth-first_search
         */
        while (branch.length > 0) {
            const node = branch.pop();

            if (node instanceof BranchNode) {
                node.disabled = value;
                branch.push(...node.children);
            }
        }
    }

    get margin(): number {
        return this._margin;
    }

    set margin(value: number) {
        this._margin = value;
        this.root.margin = value;
    }

    get visibilityDistribution(): VisibilityDistribution {
        return this._visibilityDistribution;
    }

    set visibilityDistribution(value: VisibilityDistribution) {
        this._visibilityDistribution = value;
        this.root.visibilityDistribution = value;
    }

    get disableSashDoubleClick(): boolean {
        return this.sashSettings.disableSashDoubleClick;
    }

    set disableSashDoubleClick(value: boolean) {
        this.sashSettings.disableSashDoubleClick = value;
    }

    maximizedView(): IGridView | undefined {
        return this._maximizedNode?.leaf.view;
    }

    hasMaximizedView(): boolean {
        return this._maximizedNode !== undefined;
    }

    /**
     * Shows `view` over the whole grid and hides the others from their views.
     * The layout is left as it is: every view keeps its place and size, and
     * resizes go on changing them as they would without the maximise.
     */
    maximizeView(view: IGridView): void {
        const location = getGridLocation(view.element);
        const [path, node] = this.getNode(location);

        if (!(node instanceof LeafNode)) {
            return;
        }

        if (this._maximizedNode?.leaf === node) {
            return;
        }

        if (this.hasMaximizedView()) {
            this.exitMaximizedView();
        }

        // the views first, so the layouts below tell them nothing; a view
        // hidden in the layout stays hidden while it is maximised
        let maximizedVisible = false;
        for (const { leaf, visible } of this.leaves()) {
            if (leaf === node && visible) {
                maximizedVisible = true;
                leaf.setDisplay(
                    { width: this.width, height: this.height },
                    visible
                );
            } else {
                leaf.setDisplay('hidden', visible);
            }
        }
        path.forEach((branch, depth) =>
            branch.setMaximizedChild(location[depth])
        );

        this._maximizedNode = { leaf: node, visible: maximizedVisible, path };
        this._onDidMaximizedNodeChange.fire({
            view: node.view,
            isMaximized: true,
        });
    }

    exitMaximizedView(): void {
        if (!this._maximizedNode) {
            return;
        }

        const ending = this._maximizedNode;
        const { leaf: maximized, path } = ending;

        // the layouts first, so each view is told once, of where it is; the
        // views are told last to first while the maximise still holds, so
        // their listeners see it end only with the event below
        for (const branch of path) {
            branch.setMaximizedChild(undefined);
        }
        for (const { leaf, visible } of this.leaves().reverse()) {
            leaf.setDisplay(undefined, visible);
            if (this._maximizedNode !== ending) {
                // a listener ended this maximise or maximised another view,
                // which has told every view where it is
                return;
            }
        }

        this._maximizedNode = undefined;
        this._onDidMaximizedNodeChange.fire({
            view: maximized.view,
            isMaximized: false,
        });
    }

    /**
     * Adds `view` hidden in the layout behind the maximised view, keeping
     * the maximise. It stays hidden when the maximise ends unless
     * `showViewBehindMaximizedView` is called for it. Without a maximised
     * view, or where `location` would split a leaf, this is `addView`.
     */
    addViewBehindMaximizedView(
        view: IGridView,
        size: number | Sizing,
        location: number[]
    ): void {
        const [rest, index] = tail(location);
        const [, parent] = this.getNode(rest);

        if (!this._maximizedNode || !(parent instanceof BranchNode)) {
            this.addView(view, size, location);
            return;
        }

        const node = new LeafNode(
            view,
            orthogonal(parent.orientation),
            parent.orthogonalSize
        );
        // hidden from its view first, so the layout below tells it nothing
        node.setDisplay('hidden', false);
        parent.addHiddenChild(node, size, index);
    }

    /**
     * Moves the views of `tree` into the room of the leaf at `location`,
     * laid out as they are in `tree`, and disposes `tree`. The leaf's view
     * is removed, or with `keepView` stays first and keeps half the room.
     * Behind a maximised view the maximise holds: the views are told where
     * they are when it ends.
     */
    moveTreeTo(location: number[], tree: Gridview, keepView = false): void {
        const [rest, index] = tail(location);
        const [, parent] = this.getNode(rest);
        const leaf =
            parent instanceof BranchNode ? parent.children[index] : undefined;

        if (!(parent instanceof BranchNode) || !(leaf instanceof LeafNode)) {
            throw new TypeError('Invalid location');
        }
        if (leaf === this._maximizedNode?.leaf) {
            this.exitMaximizedView();
        }

        const room = parent.getChildShownSize(index);
        const treeRoom = keepView ? (room - this.margin) / 2 : room;
        const nodes = adoptedTree(tree.root, parent.orientation, treeRoom);
        if (keepView) {
            nodes.unshift({
                node: new LeafNode(
                    leaf.view,
                    leaf.orientation,
                    parent.orthogonalSize
                ),
                shownSize: room - this.margin - treeRoom,
                visible: parent.isChildVisible(index),
            });
        }
        if (this._maximizedNode) {
            // hidden from their views first, so the layout below tells them
            // nothing
            for (const { node } of nodes) {
                for (const { leaf: moved } of leavesOf(node)) {
                    moved.setDisplay('hidden', false);
                }
            }
        }

        parent.replaceChildWith(index, nodes).dispose();
        tree.dispose();
    }

    /**
     * Shows the view at `location` in the layout behind the maximised view,
     * keeping the maximise: the view is told when the maximise ends. Without
     * a maximised view, or for the maximised view itself, this is
     * `setViewVisible`.
     */
    showViewBehindMaximizedView(location: number[]): void {
        const [rest, index] = tail(location);
        const [, parent] = this.getNode(rest);

        if (
            !this._maximizedNode ||
            !(parent instanceof BranchNode) ||
            parent.children[index] === this._maximizedNode.leaf
        ) {
            this.setViewVisible(location, true);
            return;
        }

        if (parent.isChildVisible(index)) {
            return;
        }

        this._onDidViewVisibilityChange.fire();
        parent.setChildVisible(index, true);
    }

    public serialize(): SerializedGridview<any> {
        const result: SerializedGridview<any> = {
            root: serializeBranchNode(this.getView(), this.orientation),
            width: this.width,
            height: this.height,
            orientation: this.orientation,
        };
        if (this._maximizedNode) {
            result.maximizedNode = {
                location: getGridLocation(this._maximizedNode.leaf.element),
            };
        }
        return result;
    }

    /** Every leaf under `branch`, with whether it is shown in its branch. */
    private leaves(
        branch: BranchNode = this.root
    ): { leaf: LeafNode; visible: boolean }[] {
        return leavesOf(branch);
    }

    public dispose(): void {
        this.disposable.dispose();
        this._onDidChange.dispose();
        this._onDidMaximizedNodeChange.dispose();
        this._onDidViewVisibilityChange.dispose();

        this.root.dispose();
        this._maximizedNode = undefined;
        this.element.remove();
    }

    public clear(): void {
        const orientation = this.root.orientation;
        this.root = new BranchNode(
            orientation,
            this.proportionalLayout,
            this.styles,
            this.root.size,
            this.root.orthogonalSize,
            this.locked,
            this.margin,
            this.visibilityDistribution,
            this.sashSettings
        );
    }

    public deserialize<T>(
        json: SerializedGridview<T>,
        deserializer: IViewDeserializer
    ): void {
        const orientation = json.orientation;
        const height =
            orientation === Orientation.VERTICAL ? json.height : json.width;

        this._deserialize(
            json.root as ISerializedBranchNode,
            orientation,
            deserializer,
            height
        );

        /**
         * The deserialied layout must be positioned through this.layout(...)
         * before any maximizedNode can be positioned
         */
        this.layout(json.width, json.height);

        if (json.maximizedNode) {
            const location = json.maximizedNode.location;

            const [_, node] = this.getNode(location);

            if (!(node instanceof LeafNode)) {
                return;
            }

            this.maximizeView(node.view);
        }
    }

    private _deserialize(
        root: ISerializedBranchNode,
        orientation: Orientation,
        deserializer: IViewDeserializer,
        orthogonalSize: number
    ): void {
        this.root = this._deserializeNode(
            root,
            orientation,
            deserializer,
            orthogonalSize
        ) as BranchNode;
    }

    private _deserializeNode(
        node: ISerializedNode,
        orientation: Orientation,
        deserializer: IViewDeserializer,
        orthogonalSize: number,
        size: number = node.size
    ): Node {
        let result: Node;
        if (node.type === 'branch') {
            const serializedChildren = node.data;

            // A child's persisted `size` is its extent: its rendered size plus
            // an even share of the gaps between the visible children. Take
            // the share back out to get the size to lay the child out at.
            const visibleCount = serializedChildren.filter(
                (child) => child.visible !== false
            ).length;

            const children = serializedChildren.map((serializedChild) => {
                const hidden = serializedChild.visible === false;
                return {
                    node: this._deserializeNode(
                        serializedChild,
                        orthogonal(orientation),
                        deserializer,
                        size,
                        fromExtent(
                            serializedChild.size,
                            this.margin,
                            hidden ? visibleCount + 1 : visibleCount
                        )
                    ),
                    visible: (serializedChild as { visible: boolean }).visible,
                } as INodeDescriptor;
            });

            result = new BranchNode(
                orientation,
                this.proportionalLayout,
                this.styles,
                size, // <- orthogonal size - flips at each depth
                orthogonalSize, // <- size - flips at each depth,
                this.locked,
                this.margin,
                this.visibilityDistribution,
                this.sashSettings,
                children
            );
        } else {
            const view = deserializer.fromJSON(node);
            if (typeof node.visible === 'boolean') {
                view.setVisible?.(node.visible);
            }

            result = new LeafNode(view, orientation, orthogonalSize, size);
        }

        return result;
    }

    private get root(): BranchNode {
        return this._root!;
    }

    private set root(root: BranchNode) {
        const oldRoot = this._root;
        // a new tree ends the maximise with the old one
        const maximized = this._maximizedNode;
        this._maximizedNode = undefined;

        if (oldRoot) {
            oldRoot.dispose();
            oldRoot.element.remove();
        }

        this._root = root;
        this.element.appendChild(this._root.element);
        this.disposable.value = this._root.onDidChange((e) => {
            this._onDidChange.fire(e);
        });

        if (maximized) {
            this._onDidMaximizedNodeChange.fire({
                view: maximized.leaf.view,
                isMaximized: false,
            });
        }
    }

    normalize(): void {
        if (!this._root) {
            return;
        }

        if (this._root.children.length !== 1) {
            return;
        }

        const oldRoot = this.root;

        // can remove one level of redundant branching if there is only a single child
        const childReference = oldRoot.children[0];

        if (childReference instanceof LeafNode) {
            return;
        }

        this.exitMaximizedView();
        oldRoot.element.remove();

        const child = oldRoot.removeChild(0); // Remove child to prevent double disposal
        oldRoot.dispose(); // won't dispose the removed child
        child.dispose();

        this._root = cloneNode(
            childReference,
            childReference.size,
            childReference.orthogonalSize
        );

        this.element.appendChild(this._root.element);

        this.disposable.value = this._root.onDidChange((e) => {
            this._onDidChange.fire(e);
        });
    }

    /**
     * If the root is orientated as a VERTICAL node then nest the existing root within a new HORIZIONTAL root node
     * If the root is orientated as a HORIZONTAL node then nest the existing root within a new VERITCAL root node
     */
    public insertOrthogonalSplitviewAtRoot(): void {
        if (!this._root) {
            return;
        }

        this.exitMaximizedView();
        const oldRoot = this.root;
        oldRoot.element.remove();

        this._root = new BranchNode(
            orthogonal(oldRoot.orientation),
            this.proportionalLayout,
            this.styles,
            this.root.orthogonalSize,
            this.root.size,
            this.locked,
            this.margin,
            this.visibilityDistribution,
            this.sashSettings
        );

        if (oldRoot.children.length === 0) {
            // no data so no need to add anything back in
        } else if (oldRoot.children.length === 1) {
            // can remove one level of redundant branching if there is only a single child
            const childReference = oldRoot.children[0];
            const child = oldRoot.removeChild(0); // remove to prevent disposal when disposing of unwanted root
            child.dispose();
            oldRoot.dispose();

            this._root.addChild(
                /**
                 * the child node will have the same orientation as the new root since
                 * we are removing the inbetween node.
                 * the entire 'tree' must be flipped recursively to ensure that the orientation
                 * flips at each level
                 */
                flipNode(
                    childReference,
                    childReference.orthogonalSize,
                    childReference.size
                ),
                Sizing.Distribute,
                0
            );
        } else {
            this._root.addChild(oldRoot, Sizing.Distribute, 0);
        }

        this.element.appendChild(this._root.element);

        this.disposable.value = this._root.onDidChange((e) => {
            this._onDidChange.fire(e);
        });
    }

    public next(location: number[]): LeafNode {
        return this.progmaticSelect(location);
    }

    public previous(location: number[]): LeafNode {
        return this.progmaticSelect(location, true);
    }

    getView(): GridBranchNode<IGridView>;
    getView(location?: number[]): GridNode<IGridView>;
    getView(location?: number[]): GridNode<IGridView> {
        const node = location ? this.getNode(location)[1] : this.root;
        return this._getViews(node, this.orientation);
    }

    private _getViews(
        node: Node,
        orientation: Orientation,
        cachedVisibleSize?: number,
        extent?: number
    ): GridNode<IGridView> {
        const box = { height: node.height, width: node.width };

        if (node instanceof LeafNode) {
            return { box, view: node.view, cachedVisibleSize, extent };
        }

        const children: GridNode<IGridView>[] = [];

        // The persisted extent of a child is its rendered size plus an even
        // share of the gaps between its parent's visible children; a hidden
        // child persists the extent it would take among them if shown.
        let visibleCount = 0;
        for (let i = 0; i < node.children.length; i++) {
            if (node.isChildVisible(i)) {
                visibleCount++;
            }
        }

        for (let i = 0; i < node.children.length; i++) {
            const child = node.children[i];
            const nodeCachedVisibleSize = node.getChildCachedVisibleSize(i);
            const extent =
                nodeCachedVisibleSize === undefined
                    ? toExtent(node.getChildSize(i), node.margin, visibleCount)
                    : toExtent(
                          nodeCachedVisibleSize,
                          node.margin,
                          visibleCount + 1
                      );

            children.push(
                this._getViews(
                    child,
                    orthogonal(orientation),
                    nodeCachedVisibleSize,
                    extent
                )
            );
        }

        return { box, children, cachedVisibleSize, extent };
    }

    private progmaticSelect(location: number[], reverse = false): LeafNode {
        const [path, node] = this.getNode(location);

        if (!(node instanceof LeafNode)) {
            throw new TypeError('invalid location');
        }

        for (let i = path.length - 1; i > -1; i--) {
            const n = path[i];
            const l = location[i] || 0;
            const canProgressInCurrentLevel = reverse
                ? l - 1 > -1
                : l + 1 < n.children.length;
            if (canProgressInCurrentLevel) {
                return findLeaf(n.children[reverse ? l - 1 : l + 1], reverse);
            }
        }

        return findLeaf(this.root, reverse);
    }

    get proportionalLayout(): boolean {
        return this.root.proportionalLayout;
    }

    set proportionalLayout(value: boolean) {
        this.root.proportionalLayout = value;
    }

    constructor(
        proportionalLayout: boolean,
        readonly styles: ISplitviewStyles | undefined,
        orientation: Orientation,
        locked?: boolean,
        margin?: number,
        visibilityDistribution?: VisibilityDistribution,
        sashSettings?: SashSettings
    ) {
        this.element = document.createElement('div');
        this.element.className = 'dv-grid-view';

        this.sashSettings = sashSettings ?? { disableSashDoubleClick: false };

        this._locked = locked ?? false;
        this._margin = margin ?? 0;
        this._visibilityDistribution = visibilityDistribution ?? 'last';

        this.root = new BranchNode(
            orientation,
            proportionalLayout,
            styles,
            0,
            0,
            this.locked,
            this.margin,
            this.visibilityDistribution,
            this.sashSettings
        );
    }

    isViewVisible(location: number[]): boolean {
        const [rest, index] = tail(location);
        const [, parent] = this.getNode(rest);

        if (!(parent instanceof BranchNode)) {
            throw new TypeError('Invalid from location');
        }

        return parent.isChildVisible(index);
    }

    setViewVisible(location: number[], visible: boolean): void {
        if (this.hasMaximizedView()) {
            this.exitMaximizedView();
        }

        const [rest, index] = tail(location);
        const [, parent] = this.getNode(rest);

        if (!(parent instanceof BranchNode)) {
            throw new TypeError('Invalid from location');
        }

        this._onDidViewVisibilityChange.fire();

        parent.setChildVisible(index, visible);
    }

    public moveView(parentLocation: number[], from: number, to: number): void {
        if (this.hasMaximizedView()) {
            this.exitMaximizedView();
        }

        const [, parent] = this.getNode(parentLocation);

        if (!(parent instanceof BranchNode)) {
            throw new TypeError('Invalid location');
        }

        parent.moveChild(from, to);
    }

    public addView(
        view: IGridView,
        size: number | Sizing,
        location: number[]
    ): void {
        if (this.hasMaximizedView()) {
            this.exitMaximizedView();
        }

        const [rest, index] = tail(location);

        const [pathToParent, parent] = this.getNode(rest);

        // A view that reports itself hidden, such as a hidden group moved to
        // a new place, is added hidden with no room.
        const hidden = view.isVisible === false;

        if (parent instanceof BranchNode) {
            const node = new LeafNode(
                view,
                orthogonal(parent.orientation),
                parent.orthogonalSize
            );
            if (hidden) {
                parent.addHiddenChild(node, size, index);
            } else {
                parent.addChild(node, size, index);
            }
        } else {
            const [grandParent, ..._] = [...pathToParent].reverse();
            const [parentIndex, ...__] = [...rest].reverse();

            let newSiblingSize = 0;

            // A hidden leaf keeps its size for when it is shown again. The new
            // branch takes that size, shown when the new view is and hidden
            // when both views are, and the hidden leaf stays hidden inside
            // it. Its cached size is on the parent's axis, so inside the
            // branch it gets half of the branch less the gap instead, as a
            // split of a visible leaf would, and a split gives the new view
            // the other half rather than splitting the hidden leaf's half
            // again.
            const cachedVisibleSize =
                grandParent.getChildCachedVisibleSize(parentIndex);
            if (typeof cachedVisibleSize === 'number') {
                const branchLength = this.hiddenLeafBranchLength(
                    pathToParent,
                    rest,
                    parent
                );
                newSiblingSize = (branchLength - this.margin) / 2;
                if (typeof size !== 'number' && size.type === 'split') {
                    size = branchLength - this.margin - newSiblingSize;
                }
            }
            size = toWrappedSiblingIndex(size);

            // Replace the leaf with the new branch at the room the leaf has,
            // or keeps for when it is shown, so the siblings never change
            // size. The branch is shown when either view in it is.
            const newParent = new BranchNode(
                parent.orientation,
                this.proportionalLayout,
                this.styles,
                parent.size,
                parent.orthogonalSize,
                this.locked,
                this.margin,
                this.visibilityDistribution,
                this.sashSettings
            );
            grandParent
                .replaceChildWith(parentIndex, [
                    {
                        node: newParent,
                        shownSize: grandParent.getChildShownSize(parentIndex),
                        visible: !hidden || cachedVisibleSize === undefined,
                    },
                ])
                .dispose();

            const newSibling = new LeafNode(
                parent.view,
                grandParent.orientation,
                parent.size
            );
            newParent.adoptChild(
                newSibling,
                0,
                newSiblingSize,
                cachedVisibleSize === undefined
            );

            const node = new LeafNode(
                view,
                grandParent.orientation,
                parent.size
            );
            if (hidden) {
                newParent.addHiddenChild(node, size, index);
            } else {
                newParent.addChild(node, size, index);
            }
            // The branch held no view when it replaced the leaf, so the
            // grandparent has not yet asked its parent for the room the new
            // views need.
            grandParent.relayoutIfOverConstrained();
        }
    }

    /**
     * The length of the branch that replaces the hidden leaf at `location`:
     * the leaf's orthogonal size, which is 0 while an ancestor is hidden. The
     * grandparent's size in its own parent, kept while hidden, is that length
     * then.
     */
    private hiddenLeafBranchLength(
        pathToLeaf: BranchNode[],
        location: number[],
        leaf: LeafNode
    ): number {
        const greatGrandParent = pathToLeaf[pathToLeaf.length - 2];
        if (leaf.orthogonalSize > 0 || !greatGrandParent) {
            return leaf.orthogonalSize;
        }
        const grandParentIndex = location[location.length - 2];
        return (
            greatGrandParent.getChildCachedVisibleSize(grandParentIndex) ??
            greatGrandParent.getChildSize(grandParentIndex)
        );
    }

    public remove(view: IGridView, sizing?: Sizing): IGridView {
        const location = getGridLocation(view.element);
        return this.removeView(location, sizing);
    }

    removeView(location: number[], sizing?: Sizing): IGridView {
        if (this.hasMaximizedView()) {
            this.exitMaximizedView();
        }

        const [rest, index] = tail(location);
        const [pathToParent, parent] = this.getNode(rest);

        if (!(parent instanceof BranchNode)) {
            throw new TypeError('Invalid location');
        }

        const nodeToRemove = parent.children[index];

        if (!(nodeToRemove instanceof LeafNode)) {
            throw new TypeError('Invalid location');
        }

        parent.removeChild(index, sizing);
        nodeToRemove.dispose();

        if (parent.children.length !== 1) {
            return nodeToRemove.view;
        }

        // if the parent has only one child and we know the parent is a BranchNode we can make the tree
        // more efficiently spaced by replacing the parent BranchNode with the child.
        // if that child is a LeafNode then we simply replace the BranchNode with the child otherwise if the child
        // is a BranchNode too we should spread it's children into the grandparent.

        // refer to the remaining child as the sibling
        const sibling = parent.children[0];

        if (pathToParent.length === 0) {
            // if the parent is root

            if (sibling instanceof LeafNode) {
                // if the sibling is a leaf node no action is required
                return nodeToRemove.view;
            }

            // otherwise the sibling is a branch node. since the parent is the root and the root has only one child
            // which is a branch node we can just set this branch node to be the new root node

            // for good housekeeping we'll removing the sibling from it's existing tree
            const { size, orthogonalSize } = parent;
            parent.removeChild(0, sizing);

            // and set that sibling node to be root. It was laid out as a
            // child, with no size at all if it was hidden; as the root it
            // fills the container.
            this.root = sibling;
            this.root.layout(size, orthogonalSize);

            return nodeToRemove.view;
        }

        // otherwise the parent is apart of a large sub-tree

        const [grandParent, ..._] = [...pathToParent].reverse();
        const [parentIndex, ...__] = [...rest].reverse();

        // What moves up into the parent's place is shown only if the parent
        // is, and the sibling within it. A parent hidden in the grandparent
        // has no room to share out: what moves up stays hidden, keeping the
        // room the parent kept for when it is shown.
        const isSiblingVisible = parent.isChildVisible(0);
        const isParentVisible = grandParent.isChildVisible(parentIndex);
        const parentShownSize = grandParent.getChildShownSize(parentIndex);

        // either way we need to remove the sibling from it's existing tree
        parent.removeChild(0, sizing);

        let adopted: AdoptedChild[];

        if (sibling instanceof BranchNode) {
            // The sibling's axis is the grandparent's, so its children take
            // their place in the grandparent at the room they have, or keep,
            // along it: together, less the gaps between them, the parent's.
            adopted = sibling.children.map((node, i) => ({
                node,
                shownSize: sibling.getChildShownSize(i),
                pendingSize: sibling.getChildPendingSize(i),
                visible:
                    isParentVisible &&
                    isSiblingVisible &&
                    sibling.isChildVisible(i),
            }));

            // The sibling is disposed of below, and disposing a branch
            // disposes of the views it holds, so take them out first.
            while (sibling.children.length > 0) {
                sibling.removeChild(0, undefined, true);
            }
        } else {
            // a leaf takes the parent's place at the parent's room
            adopted = [
                {
                    node: new LeafNode(
                        sibling.view,
                        orthogonal(sibling.orientation),
                        sibling.size
                    ),
                    shownSize: parentShownSize,
                    visible: isParentVisible && isSiblingVisible,
                },
            ];
        }

        // the parent is no longer used and can be disposed of, with the
        // sibling that contained the views
        grandParent.replaceChildWith(parentIndex, adopted).dispose();
        sibling.dispose();

        return nodeToRemove.view;
    }

    public layout(width: number, height: number): void {
        const [size, orthogonalSize] =
            this.root.orientation === Orientation.HORIZONTAL
                ? [height, width]
                : [width, height];
        this.root.layout(size, orthogonalSize);
        if (this._maximizedNode?.visible) {
            this._maximizedNode.leaf.setDisplay({ width, height }, true);
        }
    }

    private getNode(
        location: number[],
        node: Node = this.root,
        path: BranchNode[] = []
    ): [BranchNode[], Node] {
        if (location.length === 0) {
            return [path, node];
        }

        if (!(node instanceof BranchNode)) {
            throw new TypeError('Invalid location');
        }

        const [index, ...rest] = location;

        if (index < 0 || index >= node.children.length) {
            throw new Error('Invalid location');
        }

        const child = node.children[index];
        path.push(node);

        return this.getNode(rest, child, path);
    }
}
