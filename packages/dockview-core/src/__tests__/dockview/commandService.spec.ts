import { CommandService } from '../../dockview/commandService';

describe('commands', () => {
    let service: CommandService;

    beforeEach(() => {
        service = new CommandService();
    });

    afterEach(() => service.dispose());

    test('runs a command by its id', () => {
        const run = jest.fn();
        service.register({ id: 'test', run });

        expect(service.canExecute('test')).toBe(true);
        expect(service.execute('test')).toBe(true);
        expect(run).toHaveBeenCalledTimes(1);
    });

    test('does nothing for an id that is not registered', () => {
        expect(service.canExecute('test')).toBe(false);
        expect(service.execute('test')).toBe(false);
    });

    test('does not run a disabled command', () => {
        let isEnabled = false;
        const run = jest.fn();
        service.register({ id: 'test', isEnabled: () => isEnabled, run });
        expect(service.canExecute('test')).toBe(false);
        expect(service.execute('test')).toBe(false);
        expect(run).not.toHaveBeenCalled();

        isEnabled = true;
        expect(service.execute('test')).toBe(true);
        expect(run).toHaveBeenCalledTimes(1);
    });

    test('refuses an id that is taken, until it is disposed', () => {
        const first = jest.fn();
        const registration = service.register({ id: 'test', run: first });
        expect(() => service.register({ id: 'test', run: jest.fn() })).toThrow(
            'dockview: command "test" is already registered'
        );
        service.execute('test');
        expect(first).toHaveBeenCalledTimes(1);

        registration.dispose();
        expect(service.canExecute('test')).toBe(false);
        const second = jest.fn();
        service.register({ id: 'test', run: second });
        // disposing twice leaves the command that took the id since
        registration.dispose();
        service.execute('test');
        expect(second).toHaveBeenCalledTimes(1);
    });

    test('holds nothing once disposed', () => {
        service.register({ id: 'test', run: jest.fn() });
        service.dispose();
        expect(service.canExecute('test')).toBe(false);
    });
});
