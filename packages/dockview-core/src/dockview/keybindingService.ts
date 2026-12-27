import { isEditableEvent, isElement } from '../dom';
import { DockviewKeyBinding, matchesBinding } from '../keybinding';
import {
    CompositeDisposable,
    Disposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import { bindDocumentListeners, eventOrigin } from '../shadowDom';
import { CommandModule } from './commandService';
import { isInPopover } from './components/popupService';
import { watchFocusLeave } from './focusLeave';
import {
    CommandKeybinding,
    IKeybindingHost,
    IKeybindingService,
    KeymapResolver,
    KeyMode,
} from './moduleContracts';
import { defineModule } from './modules';

/**
 * The dock's keyboard shortcuts: which command, if any, a key press runs.
 *
 * 1. A running mode, such as a keyboard move, gets every key that no `inMode`
 *    binding takes, and nothing else does. It is cancelled when focus leaves
 *    the dock.
 * 2. A key press a host listener has already default-prevented is left alone,
 *    and so is one from outside the dock or from an open popover.
 * 3. The first binding for the key that applies, and whose command can run,
 *    runs it, in the order they were registered. A text field keeps its keys,
 *    except for bindings marked `inTextFields`.
 *
 * Keys that belong to one control, such as the arrow keys in a tab strip or a
 * menu, are handled there and not here.
 */
export class KeybindingService
    extends CompositeDisposable
    implements IKeybindingService
{
    private _keybindings: readonly CommandKeybinding[] = [];
    private _keymap: KeymapResolver | undefined;
    private _mode: KeyMode | undefined;
    private readonly _modeFocus = new MutableDisposable();

    get isModeActive(): boolean {
        return this._mode !== undefined;
    }

    constructor(private readonly host: IKeybindingHost) {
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

    register(keybinding: CommandKeybinding): IDisposable {
        this._keybindings = [...this._keybindings, keybinding];
        return Disposable.from(() => {
            this._keybindings = this._keybindings.filter(
                (other) => other !== keybinding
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
            if (!this._runKeybinding(e, true)) {
                this._mode.onKey(e);
            }
            return;
        }
        if (!e.defaultPrevented && this._isFromDock(e)) {
            this._runKeybinding(e, false);
        }
    }

    private _runKeybinding(e: KeyboardEvent, inMode: boolean): boolean {
        const { commandService } = this.host;
        const isTextFieldKey = !inMode && isEditableEvent(e);
        const keybinding = this._keybindings.find(
            (candidate) =>
                !!candidate.inMode === inMode &&
                (!isTextFieldKey || candidate.inTextFields) &&
                matchesBinding(e, this._keysOf(candidate)) &&
                (candidate.when?.() ?? true) &&
                commandService?.canExecute(candidate.command)
        );
        if (!keybinding) {
            return false;
        }
        e.preventDefault();
        e.stopPropagation();
        commandService?.execute(keybinding.command);
        return true;
    }

    private _keysOf({ command, keys }: CommandKeybinding): DockviewKeyBinding {
        return this._keymap?.(command) ?? keys;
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

export const KeybindingModule = defineModule<
    'keybindingService',
    IKeybindingHost
>({
    name: 'Keybinding',
    serviceKey: 'keybindingService',
    create: (host) => new KeybindingService(host),
    dependsOn: [CommandModule],
});
