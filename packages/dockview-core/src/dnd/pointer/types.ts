import { Position } from '../droptarget';

export interface PointerDragEvent {
    readonly clientX: number;
    readonly clientY: number;
    readonly pointerEvent: PointerEvent;
}

export interface PointerDragEndEvent extends PointerDragEvent {
    /** False when the drag was cancelled rather than released. */
    readonly dropped: boolean;
}

export interface PointerDroptargetEvent {
    readonly position: Position;
    readonly nativeEvent: PointerEvent;
}

export interface IPointerDropTargetHandle {
    readonly element: HTMLElement;
    handleDragOver(event: PointerDragEvent): void;
    handleDragLeave(): void;
    handleDrop(event: PointerDragEvent): void;
    /**
     * Skip this target during hit-testing so the ancestor walk continues past
     * it. A target that merely declines on drop still shadows its ancestors.
     */
    isHitTestTransparent?(x: number, y: number): boolean;
    /**
     * Take a point ahead of `innermost`, the target inside this one that is
     * under the pointer, as a target further
     * out does with HTML5, whose events are captured from the outside in.
     * Returns what draws the overlay when the target takes the point.
     */
    capture?(
        event: PointerDragEvent,
        innermost: HTMLElement
    ): (() => void) | undefined;
}
