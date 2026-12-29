import { IDisposable } from './lifecycle';

/**
 * Runs `run` once in the next microtask or animation frame, however often it is
 * asked to before then. Disposing cancels a run that is still waiting.
 */
export class RunOnceScheduler implements IDisposable {
    private _isScheduled = false;
    private _isDisposed = false;
    private _frame: number | undefined;

    constructor(
        private readonly run: () => void,
        private readonly when: 'microtask' | 'frame'
    ) {}

    schedule(): void {
        if (this._isScheduled || this._isDisposed) {
            return;
        }
        this._isScheduled = true;

        const onRun = (): void => {
            this._frame = undefined;
            if (this._isScheduled) {
                this._isScheduled = false;
                this.run();
            }
        };

        if (this.when === 'microtask') {
            queueMicrotask(onRun);
            return;
        }
        const frame = requestAnimationFrame(onRun);
        // some hosts replace `requestAnimationFrame` with one that runs at once
        if (this._isScheduled) {
            this._frame = frame;
        }
    }

    dispose(): void {
        this._isDisposed = true;
        this._isScheduled = false;
        if (this._frame !== undefined) {
            cancelAnimationFrame(this._frame);
            this._frame = undefined;
        }
    }
}
