import {
    addClasses,
    removeClasses,
    toggleClass,
    watchElementResize,
} from './dom';
import { addDisposableListener } from './events';
import { CompositeDisposable, Disposable } from './lifecycle';
import { clamp } from './math';

export class Scrollbar extends CompositeDisposable {
    private readonly _element: HTMLElement;
    private readonly _scrollbar: HTMLElement;
    /** Where a wheel or a drag of the scrollbar asked to scroll to, until the
     *  next frame does so. */
    private _requestedOffset: number | undefined;
    private _animationTimer: any;
    private _pendingStyleFrame: number | undefined;
    private _orientation: 'horizontal' | 'vertical' = 'horizontal';
    public static readonly MouseWheelSpeed = 1;

    get element(): HTMLElement {
        return this._element;
    }

    get orientation(): 'horizontal' | 'vertical' {
        return this._orientation;
    }
    set orientation(value: 'horizontal' | 'vertical') {
        if (this._orientation === value) {
            return;
        }
        this._requestedOffset = undefined;
        this._orientation = value;
        removeClasses(
            this._scrollbar,
            'dv-scrollbar-vertical',
            'dv-scrollbar-horizontal'
        );
        if (value === 'vertical') {
            addClasses(this._scrollbar, 'dv-scrollbar-vertical');
        } else {
            addClasses(this._scrollbar, 'dv-scrollbar-horizontal');
        }
    }

    constructor(private readonly scrollableElement: HTMLElement) {
        super();

        this._element = document.createElement('div');
        this._element.className = 'dv-scrollable';

        this._scrollbar = document.createElement('div');
        this._scrollbar.className = 'dv-scrollbar dv-scrollbar-horizontal';

        this.element.appendChild(scrollableElement);
        this.element.appendChild(this._scrollbar);

        this.addDisposables(
            addDisposableListener(this.element, 'wheel', (event) => {
                this.requestOffset(
                    this.offset + event.deltaY * Scrollbar.MouseWheelSpeed
                );
            }),
            addDisposableListener(this._scrollbar, 'pointerdown', (event) => {
                event.preventDefault();

                // Bind the drag to the scrollbar's own document so pointermove/up
                // are heard when the scrollable lives in a popout window.
                const doc = this._scrollbar.ownerDocument ?? document;

                toggleClass(this.element, 'dv-scrollable-scrolling', true);

                const originalClient =
                    this._orientation === 'horizontal'
                        ? event.clientX
                        : event.clientY;
                const originalOffset = this.offset;

                const onPointerMove = (event: PointerEvent) => {
                    const delta =
                        this._orientation === 'horizontal'
                            ? event.clientX - originalClient
                            : event.clientY - originalClient;

                    const clientSize =
                        this._orientation === 'horizontal'
                            ? this.element.clientWidth
                            : this.element.clientHeight;
                    const scrollSize =
                        this._orientation === 'horizontal'
                            ? this.scrollableElement.scrollWidth
                            : this.scrollableElement.scrollHeight;
                    const p = clientSize / scrollSize;

                    this.requestOffset(originalOffset + delta / p);
                };

                const onEnd = () => {
                    toggleClass(this.element, 'dv-scrollable-scrolling', false);

                    doc.removeEventListener('pointermove', onPointerMove);
                    doc.removeEventListener('pointerup', onEnd);
                    doc.removeEventListener('pointercancel', onEnd);
                };

                doc.addEventListener('pointermove', onPointerMove);
                doc.addEventListener('pointerup', onEnd);
                doc.addEventListener('pointercancel', onEnd);
            }),
            addDisposableListener(this.element, 'scroll', () => {
                this.scheduleStyleUpdate();
            }),
            addDisposableListener(this.scrollableElement, 'scroll', () => {
                this.scheduleStyleUpdate();
            }),
            watchElementResize(this.element, () => {
                toggleClass(this.element, 'dv-scrollable-resizing', true);

                if (this._animationTimer) {
                    clearTimeout(this._animationTimer);
                }

                this._animationTimer = setTimeout(() => {
                    clearTimeout(this._animationTimer);
                    toggleClass(this.element, 'dv-scrollable-resizing', false);
                }, 500);

                this.scheduleStyleUpdate();
            }),
            Disposable.from(() => {
                if (this._pendingStyleFrame !== undefined) {
                    cancelAnimationFrame(this._pendingStyleFrame);
                    this._pendingStyleFrame = undefined;
                }
                if (this._animationTimer !== undefined) {
                    clearTimeout(this._animationTimer);
                    this._animationTimer = undefined;
                }
            })
        );
    }

    private get offset(): number {
        return (
            this._requestedOffset ??
            (this._orientation === 'horizontal'
                ? this.scrollableElement.scrollLeft
                : this.scrollableElement.scrollTop)
        );
    }

    private requestOffset(offset: number): void {
        this._requestedOffset = offset;
        this.scheduleStyleUpdate();
    }

    /**
     * Coalesce the scrollbar restyle to one pass per animation frame. The
     * wheel / scroll / pointermove handlers can each fire many times per frame,
     * and `calculateScrollbarStyles` both reads layout (`clientWidth`/
     * `scrollWidth`) and writes styles + `scrollLeft`/`scrollTop`; running it
     * synchronously per event caused repeated read→write→read reflow. Batching
     * to a frame keeps a burst of events to a single measure+write.
     */
    private scheduleStyleUpdate(): void {
        if (this._pendingStyleFrame !== undefined) {
            return;
        }
        this._pendingStyleFrame = requestAnimationFrame(() => {
            this._pendingStyleFrame = undefined;
            this.calculateScrollbarStyles();
        });
    }

    private calculateScrollbarStyles(): void {
        const clientSize =
            this._orientation === 'horizontal'
                ? this.element.clientWidth
                : this.element.clientHeight;
        const scrollSize =
            this._orientation === 'horizontal'
                ? this.scrollableElement.scrollWidth
                : this.scrollableElement.scrollHeight;

        const hasScrollbar = scrollSize > clientSize;

        if (hasScrollbar) {
            const px = clientSize * (clientSize / scrollSize);

            if (this._orientation === 'horizontal') {
                this._scrollbar.style.width = `${px}px`;
                this._scrollbar.style.height = '';
            } else {
                this._scrollbar.style.height = `${px}px`;
                this._scrollbar.style.width = '';
            }

            const offset = clamp(this.offset, 0, scrollSize - clientSize);

            if (this._requestedOffset !== undefined) {
                if (this._orientation === 'horizontal') {
                    this.scrollableElement.scrollLeft = offset;
                } else {
                    this.scrollableElement.scrollTop = offset;
                }
            }

            const percentageComplete = offset / (scrollSize - clientSize);

            if (this._orientation === 'horizontal') {
                this._scrollbar.style.left = `${(clientSize - px) * percentageComplete}px`;
                this._scrollbar.style.top = '';
            } else {
                this._scrollbar.style.top = `${(clientSize - px) * percentageComplete}px`;
                this._scrollbar.style.left = '';
            }
        } else {
            if (this._orientation === 'horizontal') {
                this._scrollbar.style.width = '0px';
                this._scrollbar.style.left = '0px';
            } else {
                this._scrollbar.style.height = '0px';
                this._scrollbar.style.top = '0px';
            }
        }
        this._requestedOffset = undefined;
    }
}
