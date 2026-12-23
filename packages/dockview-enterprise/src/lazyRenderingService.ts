import {
    DockviewCompositeDisposable as CompositeDisposable,
    defineModule,
    type DockviewModule,
    type IContentLifecycleService,
    type DockviewIDisposable as IDisposable,
    type IDockviewPanel,
    type ILazyRenderingHost,
} from 'dockview';

/** Longer `setTimeout` delays overflow and fire at once. */
const MAX_TIMEOUT_MS = 2_147_483_647;

interface Entry {
    readonly panel: IDockviewPanel;
    readonly disposable: IDisposable;
    /** Order of the last hide, for releasing the one hidden longest ago. */
    lastHidden: number;
    /** The content is uncreated because this service deferred or released it. */
    pending: boolean;
    /** The renderer last seen, to act only when it moves into or out of lazy. */
    lazy: boolean;
    timer?: ReturnType<typeof setTimeout>;
}

/**
 * `renderer: 'lazy'`: a panel's content is created the first time the panel
 * is shown and then kept like `'always'`. With `lazyRendering` limits, the content
 * of hidden lazy panels is released, the one hidden longest ago first or
 * after a time hidden, and created again on the next show.
 */
export class LazyRenderingService implements IContentLifecycleService {
    private readonly entries = new Map<IDockviewPanel, Entry>();
    private readonly disposable: CompositeDisposable;
    private hideCount = 0;
    private maxCached: number | undefined;
    private enforceScheduled = false;
    private isDisposed = false;

    constructor(private readonly host: ILazyRenderingHost) {
        this.maxCached = host.options.lazyRendering?.maxCached;
        this.disposable = new CompositeDisposable(
            host.onDidRemovePanel((panel) => this.forgetPanel(panel)),
            host.onDidOptionsChange(() => this.optionsChanged()),
            host.onDidMaximizedGroupChange(() => this.maximizedChanged())
        );
    }

    deferContent(panel: IDockviewPanel): boolean | undefined {
        const entry = this.track(panel);
        if (panel.api.renderer !== 'lazy') {
            return undefined;
        }
        // created by the panel's first `onDidVisibilityChange`
        entry.pending = true;
        return true;
    }

    dispose(): void {
        this.isDisposed = true;
        for (const entry of this.entries.values()) {
            this.clearTimer(entry);
            entry.disposable.dispose();
        }
        this.entries.clear();
        this.disposable.dispose();
    }

    private track(panel: IDockviewPanel): Entry {
        const existing = this.entries.get(panel);
        if (existing) {
            return existing;
        }
        const entry: Entry = {
            panel,
            lastHidden: 0,
            pending: false,
            lazy: panel.api.renderer === 'lazy',
            disposable: new CompositeDisposable(
                panel.api.onDidVisibilityChange(({ isVisible }) => {
                    if (isVisible) {
                        this.shown(entry);
                    } else {
                        entry.lastHidden = ++this.hideCount;
                        this.hidden(entry);
                    }
                }),
                panel.api.onDidRendererChange(() =>
                    this.rendererChanged(entry)
                ),
                panel.api.onDidLocationChange(() => this.locationChanged(entry))
            ),
        };
        this.entries.set(panel, entry);
        return entry;
    }

    forgetPanel(panel: IDockviewPanel): void {
        const entry = this.entries.get(panel);
        if (entry) {
            this.clearTimer(entry);
            entry.disposable.dispose();
            this.entries.delete(panel);
        }
    }

    private optionsChanged(): void {
        // `defaultRenderer` can move panels into or out of lazy
        for (const entry of this.entries.values()) {
            this.rendererChanged(entry);
        }
        const maxCached = this.host.options.lazyRendering?.maxCached;
        if (maxCached !== this.maxCached) {
            this.maxCached = maxCached;
            this.enforceMaxCached();
        }
    }

    /**
     * Panels outside a maximised group are kept until the maximise ends;
     * their `releaseAfterMs` then counts from that moment.
     */
    private maximizedChanged(): void {
        for (const entry of this.entries.values()) {
            if (this.isHeld(entry.panel)) {
                this.clearTimer(entry);
            } else if (entry.panel.api.isVisible) {
                if (entry.pending) {
                    this.create(entry);
                }
            } else if (entry.timer === undefined) {
                this.hidden(entry);
            }
        }
    }

    private rendererChanged(entry: Entry): void {
        const lazy = entry.panel.api.renderer === 'lazy';
        if (lazy === entry.lazy) {
            return;
        }
        entry.lazy = lazy;
        if (!lazy) {
            this.clearTimer(entry);
            if (entry.pending) {
                this.create(entry);
            }
        } else if (entry.panel.api.isVisible) {
            // shown without content the app's deferContent held back
            this.create(entry);
        } else {
            this.hidden(entry);
        }
    }

    /**
     * A group `fromJSON` restores into a floating or popout window opens its
     * panels before it is placed there, so behind a restored maximise its
     * active panel reads as leaving the maximise until its location settles.
     */
    private locationChanged(entry: Entry): void {
        if (
            entry.pending &&
            entry.panel.api.isVisible &&
            !this.isLeavingMaximise(entry.panel)
        ) {
            this.create(entry);
        }
    }

    private shown(entry: Entry): void {
        this.clearTimer(entry);
        if (this.isLeavingMaximise(entry.panel)) {
            // created by `maximizedChanged` once the maximise has ended
            return;
        }
        if (entry.pending || entry.panel.api.renderer === 'lazy') {
            this.create(entry);
        }
    }

    private hidden(entry: Entry): void {
        if (!this.isReleasable(entry.panel)) {
            return;
        }
        const ms = this.host.options.lazyRendering?.releaseAfterMs;
        if (
            ms !== undefined &&
            ms <= MAX_TIMEOUT_MS &&
            !this.isHeld(entry.panel)
        ) {
            this.clearTimer(entry);
            entry.timer = setTimeout(() => {
                entry.timer = undefined;
                this.release(entry);
            }, ms);
        }
        this.scheduleEnforceMaxCached();
    }

    /**
     * Creating content runs the app's component code, which can throw (an
     * unknown component name, say). Log it rather than let it escape the
     * visibility event that triggered it and break the panel's activation.
     */
    private create(entry: Entry): void {
        try {
            entry.panel.api.createContent();
        } catch (err) {
            console.error(
                `dockview: could not create the content of panel '${entry.panel.id}'`,
                err
            );
        }
        entry.pending = !entry.panel.api.isContentCreated;
    }

    private release(entry: Entry): void {
        this.clearTimer(entry);
        entry.panel.api.releaseContent();
        entry.pending = true;
    }

    private isReleasable(panel: IDockviewPanel): boolean {
        return panel.api.renderer === 'lazy' && panel.api.isContentCreated;
    }

    /** Hidden behind another group that is maximised. */
    private isHeld(panel: IDockviewPanel): boolean {
        return (
            this.host.hasMaximizedGroup() &&
            !this.host.isMaximizedGroup(panel.api.group)
        );
    }

    /**
     * A grid panel shows while another grid group is maximised only while
     * the maximise is ending, or while `toJSON` ends it and maximises again
     * without firing `onDidMaximizedGroupChange`.
     */
    private isLeavingMaximise(panel: IDockviewPanel): boolean {
        return (
            this.isHeld(panel) && panel.api.group.api.location.type === 'grid'
        );
    }

    /**
     * A tab switch, a restore or a peek reports the panel leaving before the
     * one arriving, so a panel being shown can still read as hidden while
     * the hides are reported. Counting once those reports are done sees
     * where the panels ended up, and stops the `releaseAfterMs` of a panel
     * hidden while `toJSON` ended and restored a maximise.
     */
    private scheduleEnforceMaxCached(): void {
        if (this.enforceScheduled) {
            return;
        }
        this.enforceScheduled = true;
        void Promise.resolve().then(() => {
            this.enforceScheduled = false;
            if (this.isDisposed) {
                return;
            }
            for (const entry of this.entries.values()) {
                if (this.isHeld(entry.panel)) {
                    this.clearTimer(entry);
                }
            }
            try {
                this.enforceMaxCached();
            } catch (err) {
                console.error(
                    'dockview: could not release the content of a hidden panel',
                    err
                );
            }
        });
    }

    private enforceMaxCached(): void {
        const max = this.host.options.lazyRendering?.maxCached;
        if (max === undefined) {
            return;
        }
        const hidden = [...this.entries.values()]
            .filter(
                (entry) =>
                    !entry.panel.api.isVisible &&
                    this.isReleasable(entry.panel) &&
                    !this.isHeld(entry.panel)
            )
            .sort((a, b) => a.lastHidden - b.lastHidden);
        for (const entry of hidden.slice(0, Math.max(0, hidden.length - max))) {
            this.release(entry);
        }
    }

    private clearTimer(entry: Entry): void {
        if (entry.timer !== undefined) {
            clearTimeout(entry.timer);
            entry.timer = undefined;
        }
    }
}

export const LazyRenderingModule: DockviewModule<ILazyRenderingHost> =
    defineModule<'contentLifecycleService', ILazyRenderingHost>({
        name: 'LazyRendering',
        options: ['lazyRendering', 'defaultRenderer'],
        serviceKey: 'contentLifecycleService',
        create: (host) => new LazyRenderingService(host),
    });
