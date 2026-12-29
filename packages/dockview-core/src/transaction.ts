import { IDisposable } from './lifecycle';

export interface TransactionHooks<T> {
    /** The outermost transaction has begun. */
    onDidBegin?(info: T): void;
    /** Puts right what the work left behind. Runs before and after the work
     *  added with `beforeCommit`, so it can run several times. */
    onWillCommit?(): void;
    /** The outermost transaction is over. */
    onDidCommit?(info: T): void;
}

/** Far more rounds than work that ends would need. */
const MAX_ROUNDS = 100;

/**
 * Groups nested work into one transaction, with hooks around its commit.
 *
 * Differs from a database transaction in two ways. There is no rollback: work
 * done before an error stays done, and the commit still happens. Asynchronous
 * work can overlap rather than nest, which makes one transaction that ends
 * with the last of it and is described by the `info` of the first.
 */
export class Transaction<T = void> implements IDisposable {
    private _depth = 0;
    private _info!: T;
    private _isDisposed = false;
    private _isReporting = false;
    private _isRunningAfterCommit = false;
    private readonly _beforeCommit = new Map<object, () => void>();
    private readonly _afterCommit: (() => void)[] = [];

    constructor(private readonly hooks: TransactionHooks<T> = {}) {}

    get isOpen(): boolean {
        return this._depth > 0;
    }

    /** Returns the function that commits, to be called exactly once. */
    begin(info: T): () => void {
        this._depth++;
        if (this._depth === 1) {
            this._info = info;
            try {
                this.hooks.onDidBegin?.(info);
            } catch (error) {
                this.commit();
                throw error;
            }
        }
        return () => this.commit();
    }

    /**
     * Run `run` as part of the open transaction, just before it commits, or
     * now if none is open. A later call with the same `key` replaces it.
     */
    beforeCommit(key: object, run: () => void): void {
        if (this.isOpen) {
            this._beforeCommit.set(key, run);
        } else {
            run();
        }
    }

    /**
     * Run `run` once no transaction is open and `onDidCommit` is done, or now
     * if that is so. Calls run one at a time, in order.
     */
    afterCommit(run: () => void): void {
        if (this._isDisposed) {
            return;
        }
        this._afterCommit.push(run);
        this.runAfterCommit();
    }

    dispose(): void {
        this._isDisposed = true;
        this._beforeCommit.clear();
        this._afterCommit.length = 0;
    }

    private commit(): void {
        if (this._depth > 1) {
            this._depth--;
            return;
        }
        try {
            this.runBeforeCommit();
        } finally {
            this._depth--;
            // work held for the commit can have begun some that outlasts it,
            // which then commits
            if (!this.isOpen) {
                this.reportCommit();
            }
        }
    }

    private reportCommit(): void {
        const wasReporting = this._isReporting;
        this._isReporting = true;
        try {
            this.hooks.onDidCommit?.(this._info);
        } finally {
            this._isReporting = wasReporting;
            this.runAfterCommit();
        }
    }

    private runBeforeCommit(): void {
        const errors: unknown[] = [];
        const willCommit = (): void => this.hooks.onWillCommit?.();
        attempt(willCommit, errors);
        let rounds = 0;
        while (this._beforeCommit.size > 0) {
            const pending = [...this._beforeCommit.values()];
            this._beforeCommit.clear();
            rounds++;
            if (rounds > MAX_ROUNDS) {
                errors.push(
                    new Error(
                        'dockview: a change to the layout never ends, as a listener keeps making the change it listens for'
                    )
                );
                break;
            }
            for (const run of pending) {
                attempt(run, errors);
            }
            attempt(willCommit, errors);
        }
        throwFirst(errors);
    }

    private runAfterCommit(): void {
        if (this._isRunningAfterCommit || this._isReporting) {
            return;
        }
        const errors: unknown[] = [];
        this._isRunningAfterCommit = true;
        while (!this.isOpen && this._afterCommit.length > 0) {
            attempt(this._afterCommit.shift()!, errors);
        }
        this._isRunningAfterCommit = false;
        throwFirst(errors);
    }
}

/** One that throws must not stop the others from running. */
function attempt(run: () => void, errors: unknown[]): void {
    try {
        run();
    } catch (error) {
        errors.push(error);
    }
}

function throwFirst(errors: unknown[]): void {
    if (errors.length > 0) {
        throw errors[0];
    }
}
