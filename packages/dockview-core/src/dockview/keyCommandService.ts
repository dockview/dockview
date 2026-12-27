import { isEditableEvent, isElement } from '../dom';
import { DockviewKeyBinding, matchesBinding } from '../keybinding';
import {
    CompositeDisposable,
    Disposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import { bindDocumentListeners, eventOrigin } from '../shadowDom';
import { isInPopover } from './components/popupService';
import { watchFocusLeave } from './focusLeave';
import {
    IKeyCommandHost,
    IKeyCommandService,
    KeyCommand,
    KeymapResolver,
    KeyMode,
} from './moduleContracts';
import { defineModule } from './modules';

/**
 * The dock's keyboard shortcuts. Feature modules register named commands, and
 * this service is the one place that decides which of them a key press runs:
 *
 * 1. A running mode, such as a keyboard move, gets every key and nothing else
 *    does. It is cancelled when focus leaves the dock.
 * 2. A key press a host listener has already default-prevented is left alone,
 *    and so is one from outside the dock or from an open popover.
 * 3. The first enabled command bound to the key runs, in the order they were
 *    registered. A text field keeps its keys, except for commands marked
 *    `inTextFields`.
 *
 * Keys that belong to one control, such as the arrow keys in a tab strip or a
 * menu, are handled there and not here.
 */
export class KeyCommandService
    extends CompositeDisposable
    implements IKeyCommandService
{
    private _commands: readonly KeyCommand[] = [];
    private _keymap: KeymapResolver | undefined;
    private _mode: KeyMode | undefined;
    private readonly _modeFocus = new MutableDisposable();

    get isModeActive(): boolean {
        return this._mode !== undefined;
    }

    constructor(private readonly host: IKeyCommandHost) {
        super();

        // On the document, not the dockview element: edge groups live in the
        // shell, which is created after this service. In the capture phase, so
        // a shortcut comes before panel content that handles the same key.
        this.addDisposables(
            this._modeFocus,
            bindDocumentListeners(host, [
                {
                    type: 'keydown',
                    handler: (e) => this._onKeyDown(e as KeyboardEvent),
                    capture: true,
                },
            ])
        );
    }

    register(commands: readonly KeyCommand[]): IDisposable {
        this._commands = [...this._commands, ...commands];
        return Disposable.from(() => {
            this._commands = this._commands.filter(
                (command) => !commands.includes(command)
            );
        });
    }

    useKeymap(resolver: KeymapResolver): IDisposable {
        this._keymap = resolver;
        return Disposable.from(() => {
            if (this._keymap === resolver) {
                this._keymap = undefined;
            }
        });
    }

    keysOf({ id, keys }: Pick<KeyCommand, 'id' | 'keys'>): DockviewKeyBinding {
        return this._keymap?.(id) ?? keys;
    }

    enterMode(mode: KeyMode): IDisposable {
        this._cancelMode();
        this._mode = mode;
        this._modeFocus.value = watchFocusLeave(this.host, () =>
            this._cancelMode()
        );
        return Disposable.from(() => {
            if (this._mode === mode) {
                this._endMode();
            }
        });
    }

    private _cancelMode(): void {
        const mode = this._mode;
        this._endMode();
        mode?.onCancel();
    }

    private _endMode(): void {
        this._mode = undefined;
        this._modeFocus.dispose();
    }

    private _onKeyDown(e: KeyboardEvent): void {
        // Before the `defaultPrevented` check: a host that blocks arrows or
        // Enter to stop the page scrolling would leave a mode unable to finish.
        if (this._mode) {
            this._mode.onKey(e);
            return;
        }
        if (e.defaultPrevented || !this._isFromDock(e)) {
            return;
        }
        const isEditable = isEditableEvent(e);
        const command = this._commands.find(
            (candidate) =>
                (!isEditable || candidate.inTextFields) &&
                matchesBinding(e, this.keysOf(candidate)) &&
                candidate.isEnabled()
        );
        if (command) {
            e.preventDefault();
            e.stopPropagation();
            command.run();
        }
    }

    private _isFromDock(e: KeyboardEvent): boolean {
        const target = eventOrigin(e, this.host.rootElement);
        return (
            isElement(target) &&
            this.host.ownsElement(target) &&
            !isInPopover(target)
        );
    }
}

export const KeyCommandModule = defineModule<
    'keyCommandService',
    IKeyCommandHost
>({
    name: 'KeyCommand',
    serviceKey: 'keyCommandService',
    create: (host) => new KeyCommandService(host),
});
