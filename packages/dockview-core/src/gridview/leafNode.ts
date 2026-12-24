/*---------------------------------------------------------------------------------------------
 * Accreditation: This file is largly based upon the MIT licenced VSCode sourcecode found at:
 * https://github.com/microsoft/vscode/tree/main/src/vs/base/browser/ui/grid
 *--------------------------------------------------------------------------------------------*/

import { IView, LayoutPriority, Orientation } from '../splitview/splitview';
import { Emitter, Event } from '../events';
import { IGridView } from './gridview';
import { IDisposable } from '../lifecycle';

export class LeafNode implements IView {
    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();
    readonly onDidChange: Event<{ size?: number; orthogonalSize?: number }> =
        this._onDidChange.event;
    private _size: number;
    private _orthogonalSize: number;
    private readonly _disposable: IDisposable;
    /** What the view was last told, while it is not told of changes. */
    private _suspended:
        | { visible: boolean | undefined; width: number; height: number }
        | undefined;
    private _visible: boolean | undefined;

    private get minimumWidth(): number {
        return this.view.minimumWidth;
    }

    private get maximumWidth(): number {
        return this.view.maximumWidth;
    }

    private get minimumHeight(): number {
        return this.view.minimumHeight;
    }

    private get maximumHeight(): number {
        return this.view.maximumHeight;
    }

    get priority(): LayoutPriority | undefined {
        return this.view.priority;
    }

    get snap(): boolean | undefined {
        return this.view.snap;
    }

    get minimumSize(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.minimumHeight
            : this.minimumWidth;
    }

    get maximumSize(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.maximumHeight
            : this.maximumWidth;
    }

    get minimumOrthogonalSize(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.minimumWidth
            : this.minimumHeight;
    }

    get maximumOrthogonalSize(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.maximumWidth
            : this.maximumHeight;
    }

    get orthogonalSize(): number {
        return this._orthogonalSize;
    }

    get size(): number {
        return this._size;
    }

    get element(): HTMLElement {
        return this.view.element;
    }

    get width(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.orthogonalSize
            : this.size;
    }

    get height(): number {
        return this.orientation === Orientation.HORIZONTAL
            ? this.size
            : this.orthogonalSize;
    }

    constructor(
        public readonly view: IGridView,
        readonly orientation: Orientation,
        orthogonalSize: number,
        size = 0
    ) {
        this._orthogonalSize = orthogonalSize;
        this._size = size;

        this._disposable = this.view.onDidChange((event) => {
            if (event) {
                this._onDidChange.fire({
                    size:
                        this.orientation === Orientation.VERTICAL
                            ? event.width
                            : event.height,
                    orthogonalSize:
                        this.orientation === Orientation.VERTICAL
                            ? event.height
                            : event.width,
                });
            } else {
                this._onDidChange.fire({});
            }
        });
    }

    public setVisible(visible: boolean): void {
        this._visible = visible;
        if (!this._suspended) {
            this.view.setVisible?.(visible);
        }
    }

    public layout(size: number, orthogonalSize: number): void {
        this._size = size;
        this._orthogonalSize = orthogonalSize;

        if (!this._suspended) {
            this.view.layout(this.width, this.height);
        }
    }

    /**
     * Stops telling the view of visibility and layout changes until
     * `resume`, which tells it of any that remain.
     */
    public suspend(): void {
        this._suspended ??= {
            visible: this._visible,
            width: this.width,
            height: this.height,
        };
    }

    public resume(): void {
        const before = this._suspended;
        if (!before) {
            return;
        }
        this._suspended = undefined;

        if (this._visible !== undefined && this._visible !== before.visible) {
            this.view.setVisible?.(this._visible);
        }
        if (this.width !== before.width || this.height !== before.height) {
            this.view.layout(this.width, this.height);
        }
    }

    public dispose(): void {
        this._onDidChange.dispose();
        this._disposable.dispose();
    }
}
