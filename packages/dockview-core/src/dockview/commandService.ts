import { CompositeDisposable, Disposable, IDisposable } from '../lifecycle';
import { DockviewCommand, ICommandService } from './moduleContracts';
import { defineModule } from './modules';

/**
 * What the dock can be told to do, by name. The feature that owns an action
 * registers it here; a keybinding or a menu item then runs it by its id.
 */
export class CommandService
    extends CompositeDisposable
    implements ICommandService
{
    private readonly _commands = new Map<string, DockviewCommand>();

    constructor() {
        super();
        this.addDisposables(Disposable.from(() => this._commands.clear()));
    }

    register(command: DockviewCommand): IDisposable {
        const { id } = command;
        if (this._commands.has(id)) {
            throw new Error(`dockview: command "${id}" is already registered`);
        }
        this._commands.set(id, command);
        return Disposable.from(() => {
            if (this._commands.get(id) === command) {
                this._commands.delete(id);
            }
        });
    }

    canExecute(id: string): boolean {
        const command = this._commands.get(id);
        return !!command && (command.isEnabled?.() ?? true);
    }

    execute(id: string): boolean {
        if (!this.canExecute(id)) {
            return false;
        }
        this._commands.get(id)!.run();
        return true;
    }
}

export const CommandModule = defineModule<'commandService', unknown>({
    name: 'Command',
    serviceKey: 'commandService',
    create: () => new CommandService(),
});
