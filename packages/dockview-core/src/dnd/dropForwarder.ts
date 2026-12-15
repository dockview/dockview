import { addDisposableListener } from '../events';
import { CompositeDisposable } from '../lifecycle';
import { PointerDragController } from './pointer/pointerDragController';
import { PointerDragEvent } from './pointer/types';

/**
 * A drop target that takes the drag events a container passes on for a point
 * it owns outside its own element.
 */
export interface IForwardedDropTarget<E> {
    contains(node: Node | null): boolean;
    forwardDragOver(event: E): void;
    forwardDragLeave(): void;
    forwardDrop(event: E): void;
}

export type ResolveForwardedTarget<E> = (
    x: number,
    y: number
) => IForwardedDropTarget<E> | undefined;

/**
 * Passes on the drags that land on a container itself, rather than on one of
 * its children, to the target that owns the point (a tab strip passes a drag
 * in the gap between two tabs to the nearer tab). The owner is worked out per
 * event, so nothing is laid out in advance and nothing waits for the drag to
 * reach the container.
 */
export class Html5DropForwarder extends CompositeDisposable {
    private _current: IForwardedDropTarget<DragEvent> | undefined;

    constructor(
        container: HTMLElement,
        resolve: ResolveForwardedTarget<DragEvent>
    ) {
        super();

        const over = (e: DragEvent): void => {
            const target = resolve(e.clientX, e.clientY);
            if (target !== this._current) {
                this._current?.forwardDragLeave();
                this._current = target;
            }
            target?.forwardDragOver(e);
        };

        this.addDisposables(
            addDisposableListener(container, 'dragenter', (e) => {
                if (e.target === container) {
                    over(e);
                    return;
                }
                // Into a child. The target it belongs to takes over with its
                // own events; any other target the drag was passed to is left.
                if (!this._current?.contains(e.target as Node | null)) {
                    this._current?.forwardDragLeave();
                }
                this._current = undefined;
            }),
            addDisposableListener(container, 'dragover', (e) => {
                if (e.target === container) {
                    over(e);
                }
            }),
            // Off the container: a move into a child is an enter there first.
            addDisposableListener(container, 'dragleave', (e) => {
                if (e.target === container) {
                    this._current?.forwardDragLeave();
                    this._current = undefined;
                }
            }),
            addDisposableListener(container, 'drop', (e) => {
                if (e.target === container) {
                    const target = this._current;
                    this._current = undefined;
                    target?.forwardDrop(e);
                }
            })
        );
    }
}

/** The pointer backend's {@link Html5DropForwarder}. */
export class PointerDropForwarder extends CompositeDisposable {
    private _current: IForwardedDropTarget<PointerDragEvent> | undefined;

    constructor(
        container: HTMLElement,
        resolve: ResolveForwardedTarget<PointerDragEvent>,
        isHitTestTransparent?: () => boolean
    ) {
        super();

        this.addDisposables(
            PointerDragController.getInstance().registerTarget({
                element: container,
                handleDragOver: (e) => {
                    const target = resolve(e.clientX, e.clientY);
                    if (target !== this._current) {
                        this._current?.forwardDragLeave();
                        this._current = target;
                    }
                    target?.forwardDragOver(e);
                },
                handleDragLeave: () => {
                    this._current?.forwardDragLeave();
                    this._current = undefined;
                },
                handleDrop: (e) => {
                    const target = this._current;
                    this._current = undefined;
                    target?.forwardDrop(e);
                },
                // A point some target owns always stops here.
                isHitTestTransparent: (x, y) =>
                    !resolve(x, y) && (isHitTestTransparent?.() ?? false),
            })
        );
    }
}
