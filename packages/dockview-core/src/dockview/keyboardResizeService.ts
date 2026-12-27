import { addDisposableListener } from '../events';
import { matchesBinding } from '../keybinding';
import {
    CompositeDisposable,
    Disposable,
    MutableDisposable,
} from '../lifecycle';
import { resolveMessages } from './accessibilityMessages';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { IKeyboardResizeHost, IKeyboardResizeService } from './moduleContracts';
import { defineModule } from './modules';

const STEP = 10;
const LARGE_STEP = 50;

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
    'Shift',
    'Control',
    'Alt',
    'Meta',
]);

/** The dimension each arrow key changes, and which way. */
const ARROWS: ReadonlyMap<string, readonly ['width' | 'height', 1 | -1]> =
    new Map([
        ['ArrowRight', ['width', 1]],
        ['ArrowLeft', ['width', -1]],
        ['ArrowDown', ['height', 1]],
        ['ArrowUp', ['height', -1]],
    ]);

function isStartKey(event: KeyboardEvent): boolean {
    if (matchesBinding(event, 'alt+shift+r')) {
        return true;
    }
    // Option types a symbol on a Mac, so go by where the key is there
    return (
        event.altKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.code === 'KeyR' &&
        !/^[a-z]$/i.test(event.key)
    );
}

/**
 * Resizes a group with the keyboard. `Alt+Shift+R` on a tab or the content
 * area starts it: the arrow keys then grow and shrink the group, `Enter` keeps
 * the size, and `Escape`, any other key or losing focus puts the sizes back.
 */
export class KeyboardResizeService
    extends CompositeDisposable
    implements IKeyboardResizeService
{
    private readonly _mode = new MutableDisposable();
    private _putBack: (() => void) | undefined;

    constructor(private readonly host: IKeyboardResizeHost) {
        super();

        this.addDisposables(
            this._mode,
            // the sizes to put back are those of the layout before the change
            host.onWillMutateLayout(() => this._end(false))
        );
    }

    start(group: DockviewGroupPanel, event: KeyboardEvent): void {
        const element = event.target as HTMLElement;
        const view = element.ownerDocument.defaultView;
        if (!view || !isStartKey(event) || !this._canResize(group)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        this._end(true);

        this._putBack = this.host.captureSizes(group);
        group.element.classList.add('dv-group-resizing');
        this._mode.value = new CompositeDisposable(
            // on the window, ahead of every other handler of these keys
            addDisposableListener(
                view,
                'keydown',
                (e) => this._onKeyDown(group, e),
                true
            ),
            addDisposableListener(element, 'blur', () => {
                // the element keeps focus when only the window loses it
                const root = element.getRootNode() as Document | ShadowRoot;
                if (root.activeElement !== element) {
                    this._cancel();
                }
            }),
            {
                dispose: () =>
                    group.element.classList.remove('dv-group-resizing'),
            }
        );
        this.host.announce(
            this._messages.resizeStarted(
                group.activePanel?.title ?? group.activePanel?.id ?? group.id
            )
        );
    }

    private get _messages() {
        return resolveMessages(this.host.options.messages);
    }

    private _canResize(group: DockviewGroupPanel): boolean {
        return (
            !this.host.locked &&
            !this.host.hasMaximizedGroup() &&
            !group.api.isCollapsed()
        );
    }

    private _onKeyDown(group: DockviewGroupPanel, event: KeyboardEvent): void {
        if (MODIFIER_KEYS.has(event.key)) {
            return;
        }
        const arrow = ARROWS.get(event.key);
        if (
            event.ctrlKey ||
            event.altKey ||
            event.metaKey ||
            !(arrow || event.key === 'Enter' || event.key === 'Escape') ||
            !this._canResize(group)
        ) {
            this._cancel();
            return;
        }
        event.preventDefault();
        event.stopPropagation();

        if (arrow) {
            const [dimension, direction] = arrow;
            const step = event.shiftKey ? LARGE_STEP : STEP;
            this._resize(group, dimension, direction * step);
        } else if (event.key === 'Enter') {
            this._end(false);
            this.host.announce(
                this._messages.resizeCommitted(group.width, group.height)
            );
        } else {
            this._cancel();
        }
    }

    private _resize(
        group: DockviewGroupPanel,
        dimension: 'width' | 'height',
        delta: number
    ): void {
        const before = group[dimension];
        const requested = Math.max(0, before + delta);
        this.host.resizeGroup(group, { [dimension]: requested });
        const after = group[dimension];
        if (after !== requested) {
            // ask for the size it got, or the rest would be applied as soon as
            // the layout has room for it
            this.host.resizeGroup(group, { [dimension]: after });
        }
        this.host.announce(
            after === before
                ? this._messages.resizeLimit()
                : this._messages.sizeChanged(group.width, group.height)
        );
    }

    private _cancel(): void {
        this._end(true);
        this.host.announce(this._messages.resizeCancelled());
    }

    private _end(isRestoring: boolean): void {
        const putBack = this._putBack;
        this._putBack = undefined;
        this._mode.value = Disposable.NONE;
        if (!putBack) {
            return;
        }
        if (isRestoring) {
            putBack();
        }
        // also when put back: an app can have saved a size from in between, on
        // a layout change of another kind
        this.host.fireLayoutChange('geometry');
    }
}

export const KeyboardResizeModule = defineModule<
    'keyboardResizeService',
    IKeyboardResizeHost
>({
    name: 'KeyboardResize',
    serviceKey: 'keyboardResizeService',
    create: (host) => new KeyboardResizeService(host),
});
