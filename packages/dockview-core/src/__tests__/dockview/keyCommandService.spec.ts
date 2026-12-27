import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { KeyCommand } from '../../dockview/moduleContracts';
import { IContentRenderer } from '../../dockview/types';

class TestPanel implements IContentRenderer {
    readonly element = document.createElement('div');

    constructor() {
        this.element.append(
            document.createElement('button'),
            document.createElement('input')
        );
    }

    init(): void {
        // noop
    }
}

describe('key commands', () => {
    let host: HTMLElement;
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = ({ shadow = false } = {}): void => {
        host = document.createElement('div');
        document.body.appendChild(host);
        container = document.createElement('div');
        (shadow ? host.attachShadow({ mode: 'open' }) : host).appendChild(
            container
        );
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        dockview.layout(1000, 1000);
        dockview.addPanel({ id: 'p1', component: 'default' });
    };

    const service = () => dockview.keyCommandService!;
    const button = () => container.querySelector('button')!;
    const input = () => container.querySelector('input')!;

    const command = (
        id: string,
        options: Partial<KeyCommand> = {}
    ): KeyCommand & { run: jest.Mock } => ({
        id,
        keys: 'ctrl+k',
        isEnabled: () => true,
        ...options,
        run: jest.fn(),
    });

    /** Presses Ctrl+K; returns whether the page's own action was prevented. */
    const press = (target: Element = button()): boolean =>
        !fireEvent.keyDown(target, {
            key: 'k',
            ctrlKey: true,
            composed: true,
        });

    beforeEach(() => make());

    afterEach(() => {
        dockview.dispose();
        host.remove();
        document.body.replaceChildren();
    });

    test('runs the command bound to the key and consumes the key press', () => {
        const matching = command('matching');
        const other = command('other', { keys: 'ctrl+j' });
        service().register([other, matching]);
        const panelListener = jest.fn();
        button().addEventListener('keydown', panelListener);

        expect(press()).toBe(true);
        expect(matching.run).toHaveBeenCalledTimes(1);
        expect(other.run).not.toHaveBeenCalled();
        expect(panelListener).not.toHaveBeenCalled();
    });

    test('leaves a key that no command is bound to', () => {
        service().register([command('other', { keys: 'ctrl+j' })]);
        expect(press()).toBe(false);
    });

    test('runs only the first of two commands bound to the same key', () => {
        const first = command('first');
        const second = command('second');
        service().register([first]);
        service().register([second]);

        press();
        expect(first.run).toHaveBeenCalledTimes(1);
        expect(second.run).not.toHaveBeenCalled();
    });

    test('a disabled command leaves its key to the next one', () => {
        let isEnabled = false;
        const first = command('first', { isEnabled: () => isEnabled });
        service().register([first]);
        expect(press()).toBe(false);

        const second = command('second');
        service().register([second]);
        press();
        expect(first.run).not.toHaveBeenCalled();
        expect(second.run).toHaveBeenCalledTimes(1);

        isEnabled = true;
        press();
        expect(first.run).toHaveBeenCalledTimes(1);
    });

    test('a disposed registration stops running, and leaves the others', () => {
        const kept = command('kept', { keys: 'ctrl+j' });
        const removed = command('removed');
        service().register([kept]);
        service().register([removed]).dispose();

        expect(press()).toBe(false);
        fireEvent.keyDown(button(), { key: 'j', ctrlKey: true });
        expect(removed.run).not.toHaveBeenCalled();
        expect(kept.run).toHaveBeenCalledTimes(1);
    });

    test('ignores keys from outside the dock', () => {
        const cut = command('test');
        service().register([cut]);
        const outside = document.createElement('button');
        document.body.append(outside);

        expect(press(outside)).toBe(false);
        expect(press(document.body)).toBe(false);
        expect(cut.run).not.toHaveBeenCalled();
    });

    test('ignores keys from another dock', () => {
        const cut = command('test');
        service().register([cut]);
        const container = document.createElement('div');
        document.body.append(container);
        const other = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        other.addPanel({ id: 'p1', component: 'default' });

        press(container.querySelector('button')!);
        expect(cut.run).not.toHaveBeenCalled();
        other.dispose();
    });

    test('works for a dock in a shadow root', () => {
        dockview.dispose();
        host.remove();
        make({ shadow: true });
        const cut = command('test');
        service().register([cut]);

        press();
        expect(cut.run).toHaveBeenCalledTimes(1);
        press(input());
        expect(cut.run).toHaveBeenCalledTimes(1);
    });

    test('a disposed dock runs nothing', () => {
        const cut = command('test');
        const target = button();
        service().register([cut]);
        dockview.dispose();
        document.body.append(target);

        press(target);
        expect(cut.run).not.toHaveBeenCalled();
    });

    describe('keymap', () => {
        test('replaces the default keys', () => {
            const cut = command('test', { keys: 'ctrl+j' });
            service().register([cut]);
            const keymap = service().useKeymap((id) =>
                id === 'test' ? ['f8', 'ctrl+k'] : undefined
            );

            press();
            expect(cut.run).toHaveBeenCalledTimes(1);
            fireEvent.keyDown(button(), { key: 'j', ctrlKey: true });
            expect(cut.run).toHaveBeenCalledTimes(1);

            keymap.dispose();
            expect(press()).toBe(false);
            fireEvent.keyDown(button(), { key: 'j', ctrlKey: true });
            expect(cut.run).toHaveBeenCalledTimes(2);
        });

        test('false unbinds a command; undefined keeps its default', () => {
            const unbound = command('unbound');
            const kept = command('kept');
            service().register([unbound, kept]);
            service().useKeymap((id) => (id === 'unbound' ? false : undefined));

            press();
            expect(unbound.run).not.toHaveBeenCalled();
            expect(kept.run).toHaveBeenCalledTimes(1);
            expect(service().keysOf(unbound)).toBe(false);
            expect(service().keysOf(kept)).toBe('ctrl+k');
        });
    });

    describe('mode', () => {
        test('gets every key until it ends, and commands get none', () => {
            const cut = command('test');
            service().register([cut]);
            const onKey = jest.fn();
            expect(service().isModeActive).toBe(false);

            const mode = service().enterMode({ onKey, onCancel: jest.fn() });
            expect(service().isModeActive).toBe(true);
            // a key the mode doesn't consume is left to the page
            expect(press()).toBe(false);
            expect(onKey).toHaveBeenCalledTimes(1);
            expect(cut.run).not.toHaveBeenCalled();

            mode.dispose();
            expect(service().isModeActive).toBe(false);
            press();
            expect(onKey).toHaveBeenCalledTimes(1);
            expect(cut.run).toHaveBeenCalledTimes(1);
        });

        test('a command that starts a mode does not send it the same key', () => {
            const onKey = jest.fn();
            const cut = command('test');
            cut.run.mockImplementation(() =>
                service().enterMode({ onKey, onCancel: jest.fn() })
            );
            service().register([cut]);

            press();
            expect(onKey).not.toHaveBeenCalled();
            press();
            expect(onKey).toHaveBeenCalledTimes(1);
        });

        test('starting another mode cancels the one that is running', () => {
            const onCancel = jest.fn();
            const first = service().enterMode({ onKey: jest.fn(), onCancel });
            const onKey = jest.fn();
            service().enterMode({ onKey, onCancel: jest.fn() });
            expect(onCancel).toHaveBeenCalledTimes(1);

            first.dispose();
            press();
            expect(onKey).toHaveBeenCalledTimes(1);
        });

        describe('focus leaving the dock', () => {
            let onCancel: jest.Mock;
            let mode: { dispose(): void };
            let outside: HTMLInputElement;

            const start = () => {
                onCancel = jest.fn();
                button().focus();
                mode = service().enterMode({ onKey: jest.fn(), onCancel });
            };

            const expectCancelled = (isCancelled: boolean) => {
                expect(onCancel).toHaveBeenCalledTimes(isCancelled ? 1 : 0);
                expect(service().isModeActive).toBe(!isCancelled);
            };

            /** Moves focus into an iframe, as a click in it does. */
            const focusIframe = (parent: Node) => {
                const iframe = document.createElement('iframe');
                parent.appendChild(iframe);
                iframe.focus();
                fireEvent.blur(window);
                jest.runAllTimers();
            };

            beforeEach(() => {
                jest.useFakeTimers();
                outside = document.createElement('input');
                document.body.append(outside);
                start();
            });

            afterEach(() => {
                jest.useRealTimers();
            });

            test('focus on an element outside cancels, once', () => {
                outside.focus();
                expectCancelled(true);
                expect(document.activeElement).toBe(outside);
                button().focus();
                outside.focus();
                fireEvent.pointerDown(outside);
                expectCancelled(true);
            });

            test('a press outside cancels', () => {
                fireEvent.pointerDown(document.body);
                expectCancelled(true);
            });

            test('focus and presses inside do not cancel', () => {
                input().focus();
                fireEvent.pointerDown(input());
                expectCancelled(false);
            });

            test('focus on nothing does not cancel', () => {
                button().remove();
                expect(document.activeElement).toBe(document.body);
                jest.runAllTimers();
                expectCancelled(false);
            });

            test('a layout change that moves focus does not cancel', () => {
                dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { direction: 'right' },
                });
                dockview.removePanel(dockview.getGroupPanel('p1')!);
                jest.runAllTimers();
                expectCancelled(false);
            });

            test('switching to another application does not cancel', () => {
                fireEvent.blur(window);
                jest.runAllTimers();
                expectCancelled(false);
            });

            test('focus in an iframe outside or in a panel cancels', () => {
                focusIframe(document.body);
                expectCancelled(true);
                start();
                focusIframe(button().parentElement!);
                expectCancelled(true);
            });

            test('focus in an iframe in a shadow root in a panel cancels', () => {
                const element = document.createElement('div');
                button().after(element);
                focusIframe(element.attachShadow({ mode: 'open' }));
                expectCancelled(true);
            });

            test('nothing is watched once the mode ends', () => {
                mode.dispose();
                outside.focus();
                fireEvent.pointerDown(document.body);
                expect(onCancel).not.toHaveBeenCalled();
            });

            test('a dock in a shadow root cancels for a sibling in the root', () => {
                mode.dispose();
                dockview.dispose();
                make({ shadow: true });
                const sibling = document.createElement('button');
                host.shadowRoot!.append(sibling);
                start();

                input().focus();
                expectCancelled(false);
                sibling.focus();
                expectCancelled(true);
                start();
                outside.focus();
                expectCancelled(true);
            });

            test('focus coming back into a dock in a shadow root does not cancel', () => {
                mode.dispose();
                dockview.dispose();
                make({ shadow: true });
                const sibling = document.createElement('button');
                host.shadowRoot!.append(sibling);
                start();

                button().blur();
                button().focus();
                expectCancelled(false);
                dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { direction: 'right' },
                });
                dockview.removePanel(dockview.getGroupPanel('p1')!);
                expectCancelled(false);

                button().blur();
                sibling.focus();
                expectCancelled(true);
            });

            test('focus on an element around the dock does not cancel', () => {
                host.tabIndex = -1;
                host.focus();
                expect(document.activeElement).toBe(host);
                expectCancelled(false);
            });

            test('a dock in a closed shadow root cancels for its iframes', () => {
                mode.dispose();
                dockview.dispose();
                const root = document.createElement('div');
                document.body.append(root);
                container = document.createElement('div');
                root.attachShadow({ mode: 'closed' }).append(container);
                dockview = new DockviewComponent(container, {
                    createComponent: () => new TestPanel(),
                });
                dockview.addPanel({ id: 'p1', component: 'default' });
                start();

                focusIframe(button().parentElement!);
                expectCancelled(true);
            });
        });
    });
});
