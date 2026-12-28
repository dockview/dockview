import { createEvent, fireEvent } from '@testing-library/dom';
import { DockviewComponent, themeSlate, themeSlateDark } from 'dockview-core';
import { IContentRenderer } from 'dockview-core';
import { withHostVeto } from './__test_utils__/hostVeto';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    constructor() {
        this.element.className = 'dv-test-content';
    }
    init(): void {
        // noop
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

/**
 * Auto-hide ("pinnable") edge groups follow the VS tool-window model. A collapsed
 * edge group's native tabs are click triggers (no hover): click a tab → peek it as a
 * non-reflowing overlay with a title bar (title + pin); click it again /
 * outside / Esc → hide; pin → dock. Panels close from their tab.
 */
describe('auto-hide edge groups', () => {
    let container: HTMLElement;

    const make = (
        autoHideEdgeGroups: DockviewComponent['options']['autoHideEdgeGroups'],
        extra: Partial<DockviewComponent['options']> = {}
    ): DockviewComponent => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            autoHideEdgeGroups,
            ...extra,
        });
        dockview.layout(1000, 1000);
        return dockview;
    };

    const collapsedEdgeWithPanel = (
        dockview: DockviewComponent,
        title = 'Explorer'
    ): void => {
        dockview.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        dockview.addPanel({
            id: 'p1',
            component: 'default',
            title,
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        dockview.autoHideEdgeGroup('left');
    };

    const peek = (): HTMLElement | null =>
        container.querySelector('.dv-edge-peek');
    const collapsed = (d: DockviewComponent): boolean =>
        d.getEdgeGroup('left')!.isCollapsed();
    const strip = (d: DockviewComponent): HTMLElement =>
        d.getEdgeGroupPanel('left')!.element;
    const tabs = (d: DockviewComponent): HTMLElement[] =>
        Array.from(strip(d).querySelectorAll('.dv-tab'));
    const closeButton = (tab: HTMLElement): HTMLElement => {
        const button = tab.querySelector<HTMLElement>('.dv-default-tab-action');
        if (!button) {
            throw new Error('expected a close button');
        }
        return button;
    };

    afterEach(() => {
        container.remove();
    });

    test('api.peekEdgeGroup opens a non-reflowing peek with the content reparented', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);

        d.api.peekEdgeGroup('left', true);
        const overlay = peek();
        expect(overlay).toBeTruthy();
        expect(overlay!.querySelector('.dv-test-content')).toBeTruthy();
        expect(collapsed(d)).toBe(true); // no grid reflow

        d.api.peekEdgeGroup('left', false);
        expect(peek()).toBeNull();
        expect(strip(d).querySelector('.dv-test-content')).toBeTruthy();

        d.dispose();
    });

    describe('with its tab in a pinned row', () => {
        const makePinned = () => {
            const d = make(true, {
                pinnedTabs: { enabled: true, mode: 'separate-row' },
            });
            collapsedEdgeWithPanel(d);
            d.getGroupPanel('p1')!.api.setPinned(true);
            return d;
        };
        const rowTab = () =>
            container.querySelector<HTMLElement>('.dv-pinned-tab')!;

        test('a click, Enter and Space peek, and closing goes back to the tab', () => {
            const d = makePinned();
            fireEvent.click(rowTab());
            expect(peek()).toBeTruthy();
            fireEvent.click(rowTab());
            expect(peek()).toBeNull();

            for (const key of ['Enter', ' ']) {
                rowTab().focus();
                fireEvent.keyDown(rowTab(), { key });
                expect(peek()).toBeTruthy();
                expect(collapsed(d)).toBe(true);
                expect(peek()!.contains(document.activeElement)).toBe(true);
                d.api.peekEdgeGroup('left', false);
                expect(document.activeElement).toBe(rowTab());
            }
            d.dispose();
        });

        test('its pin glyph unpins it without a peek', () => {
            const d = makePinned();
            fireEvent.click(rowTab().querySelector('.dv-pinned-tab-unpin')!);
            expect(peek()).toBeNull();
            expect(d.getGroupPanel('p1')!.api.isPinned).toBe(false);
            d.dispose();
        });
    });

    test('clicking a tab peeks it; clicking it again hides it (no reflow)', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);

        fireEvent.click(tabs(d)[0]);
        expect(peek()).toBeTruthy();
        expect(collapsed(d)).toBe(true); // native expand suppressed

        fireEvent.click(tabs(d)[0]);
        expect(peek()).toBeNull();
        expect(collapsed(d)).toBe(true);

        d.dispose();
    });

    test('fromJSON docks or undocks an edge group added before the restore', () => {
        const d = make(false);
        d.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        d.addPanel({
            id: 'p1',
            component: 'default',
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        const edge = d.getEdgeGroup('left');
        edge?.setAutoHide(true);
        const docked = d.toJSON();
        edge?.setAutoHide(false);
        const plain = d.toJSON();
        const isToolWindow = () =>
            strip(d).classList.contains('dv-edge-tool-window');
        expect(isToolWindow()).toBe(false);

        d.fromJSON(docked);
        expect(isToolWindow()).toBe(true);

        d.fromJSON(plain);
        expect(isToolWindow()).toBe(false);

        d.dispose();
    });

    test('a vetoed click does not peek', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);

        withHostVeto('click', () => {
            fireEvent.click(tabs(d)[0]);
        });
        expect(peek()).toBeNull();
        expect(collapsed(d)).toBe(true);

        d.dispose();
    });

    test('a vetoed Enter does not peek', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);

        withHostVeto('keydown', () => {
            fireEvent.keyDown(tabs(d)[0], { key: 'Enter' });
        });
        expect(peek()).toBeNull();

        fireEvent.keyDown(tabs(d)[0], { key: 'Enter' });
        expect(peek()).toBeTruthy();

        d.dispose();
    });

    test('Space and Enter in a control inside a tab are left to the control', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);
        const content = tabs(d)[0].firstElementChild as HTMLElement;
        // an inline rename input as the tab's whole content
        const input = document.createElement('input');
        content.replaceChildren(input);

        for (const key of [' ', 'Enter']) {
            const event = createEvent.keyDown(input, { key });
            fireEvent(input, event);
            expect(event.defaultPrevented).toBe(false);
        }
        expect(peek()).toBeNull();

        d.dispose();
    });

    test('the peek has a title bar with the title and a pin button', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d, 'Explorer');
        d.api.peekEdgeGroup('left', true);

        const title = container.querySelector('.dv-edge-peek-title');
        const pin = container.querySelector('.dv-edge-peek-pin');
        expect(title?.textContent).toBe('Explorer');
        expect(pin?.getAttribute('aria-label')).toBe('Pin');
        expect(container.querySelector('.dv-edge-peek-close')).toBeNull();
        expect(
            container.querySelectorAll('.dv-edge-peek-header button')
        ).toHaveLength(1);

        d.dispose();
    });

    test('the pin button re-docks (expands) the group and removes the peek', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);
        d.api.peekEdgeGroup('left', true);

        (container.querySelector('.dv-edge-peek-pin') as HTMLElement).click();

        expect(collapsed(d)).toBe(false);
        expect(peek()).toBeNull();

        d.dispose();
    });

    describe('closing from a strip tab', () => {
        const ids = (d: DockviewComponent): string[] =>
            d.panels.map((p) => p.id);

        test('the close button closes the panel without opening a peek', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);

            fireEvent.click(closeButton(tabs(d)[0]));

            expect(ids(d)).not.toContain('p1');
            expect(peek()).toBeNull();

            d.dispose();
        });

        test("the peeked tab's close button closes it and removes the peek", () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            fireEvent.click(tabs(d)[0]);
            expect(peek()).toBeTruthy();

            fireEvent.click(closeButton(tabs(d)[0]));

            expect(ids(d)).not.toContain('p1');
            expect(peek()).toBeNull();

            d.dispose();
        });

        test('closing the peeked tab dismisses the peek even with other tabs left', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            d.addPanel({
                id: 'p2',
                component: 'default',
                title: 'Search',
                position: { referenceGroup: 'edge-left', direction: 'within' },
            });
            const [first] = tabs(d);
            fireEvent.click(first);
            expect(peek()).toBeTruthy();

            fireEvent.click(closeButton(first));

            expect(ids(d)).toEqual(['p2']);
            expect(peek()).toBeNull();
            expect(collapsed(d)).toBe(true);

            d.dispose();
        });

        test('closing the peeked panel from the API dismisses the peek', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            d.api.peekEdgeGroup('left', true);

            d.api.getPanel('p1')?.api.close();

            expect(peek()).toBeNull();

            d.dispose();
        });

        test('closing another tab while peeking keeps the peek', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            d.addPanel({
                id: 'p2',
                component: 'default',
                title: 'Search',
                position: { referenceGroup: 'edge-left', direction: 'within' },
            });
            const [first, second] = tabs(d);
            fireEvent.click(first);
            expect(
                container.querySelector('.dv-edge-peek-title')?.textContent
            ).toBe('Explorer');

            fireEvent.click(closeButton(second));

            expect(ids(d)).toEqual(['p1']);
            expect(peek()).toBeTruthy();
            expect(
                container.querySelector('.dv-edge-peek-title')?.textContent
            ).toBe('Explorer');

            d.dispose();
        });

        test('a button in a custom tab renderer works without opening a peek', () => {
            const onClick = jest.fn();
            const d = make(true, {
                defaultTabComponent: 'custom',
                createTabComponent: () => {
                    const element = document.createElement('div');
                    const label = document.createElement('span');
                    label.textContent = 'Explorer';
                    element.appendChild(label);
                    const button = document.createElement('button');
                    button.className = 'custom-tab-button';
                    button.addEventListener('click', onClick);
                    element.appendChild(button);
                    return {
                        element,
                        init: () => {
                            // noop
                        },
                    };
                },
            });
            collapsedEdgeWithPanel(d);

            const button =
                tabs(d)[0].querySelector<HTMLElement>('.custom-tab-button');
            if (!button) {
                throw new Error('expected the custom button');
            }
            fireEvent.click(button);

            expect(onClick).toHaveBeenCalledTimes(1);
            expect(peek()).toBeNull();
            expect(d.getEdgeGroupPanel('left')?.api.isCollapsed()).toBe(true);

            d.dispose();
        });

        test.each([
            ['the renderer root', false],
            ['a wrapper around the whole renderer', true],
        ])('a tab whose content is a <button> (%s) still peeks', (_name, wrapped) => {
            const d = make(true, {
                defaultTabComponent: 'custom',
                createTabComponent: () => {
                    const button = document.createElement('button');
                    button.className = 'custom-tab-root';
                    button.textContent = 'Explorer';
                    let element: HTMLElement = button;
                    if (wrapped) {
                        element = document.createElement('div');
                        element.appendChild(button);
                    }
                    return {
                        element,
                        init: () => {
                            // noop
                        },
                    };
                },
            });
            collapsedEdgeWithPanel(d);

            const button =
                tabs(d)[0].querySelector<HTMLElement>('.custom-tab-root');
            if (!button) {
                throw new Error('expected the custom tab button');
            }
            fireEvent.click(button);

            expect(peek()).toBeTruthy();

            d.dispose();
        });

        test('clicking the tab itself still peeks', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            const label = tabs(d)[0].querySelector<HTMLElement>(
                '.dv-default-tab-content'
            );
            if (!label) {
                throw new Error('expected the tab label');
            }

            fireEvent.click(label);

            expect(peek()).toBeTruthy();

            d.dispose();
        });
    });

    test('Escape closes the peek, restores content, stays collapsed', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);
        d.api.peekEdgeGroup('left', true);
        expect(peek()).toBeTruthy();

        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        );

        expect(peek()).toBeNull();
        expect(collapsed(d)).toBe(true);
        expect(strip(d).querySelector('.dv-test-content')).toBeTruthy();

        d.dispose();
    });

    test('clicking outside hides; clicking empty strip space does not', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);
        d.api.peekEdgeGroup('left', true);

        // give the strip a real box; the peek/overlay rects stay 0×0 at origin
        jest.spyOn(strip(d), 'getBoundingClientRect').mockReturnValue({
            left: 0,
            top: 0,
            right: 40,
            bottom: 600,
            width: 40,
            height: 600,
            x: 0,
            y: 0,
            toJSON() {},
        } as DOMRect);

        // pointer-down on empty strip space → stays open
        fireEvent.pointerDown(document, { clientX: 20, clientY: 300 });
        expect(peek()).toBeTruthy();

        // pointer-down outside the strip + peek → hides
        fireEvent.pointerDown(document, { clientX: 500, clientY: 300 });
        expect(peek()).toBeNull();

        d.dispose();
    });

    test('group.api.isPeeking + onDidPeekChange reflect the peek', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);
        const api = d.getEdgeGroup('left')!;
        const events: boolean[] = [];
        const sub = api.onDidPeekChange((e) => events.push(e.isPeeking));

        expect(api.isPeeking()).toBe(false);
        d.api.peekEdgeGroup('left', true);
        expect(api.isPeeking()).toBe(true);
        d.api.peekEdgeGroup('left', false);
        expect(api.isPeeking()).toBe(false);
        expect(events).toEqual([true, false]);

        sub.dispose();
        d.dispose();
    });

    test('clicking a different tab switches the peeked panel and retitles', () => {
        const d = make(true);
        d.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        const p1 = d.addPanel({
            id: 'p1',
            component: 'default',
            title: 'One',
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        d.addPanel({
            id: 'p2',
            component: 'default',
            title: 'Two',
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        p1.api.setActive();
        d.autoHideEdgeGroup('left');

        fireEvent.click(tabs(d)[0]); // peek One
        expect(peek()).toBeTruthy();
        expect(
            container.querySelector('.dv-edge-peek-title')?.textContent
        ).toBe('One');

        fireEvent.click(tabs(d)[1]); // switch to Two
        expect(peek()).toBeTruthy();
        expect(d.getEdgeGroupPanel('left')!.activePanel!.id).toBe('p2');
        expect(
            container.querySelector('.dv-edge-peek-title')?.textContent
        ).toBe('Two');

        d.dispose();
    });

    test('the peek gets an opaque background so it is never see-through', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);
        strip(d).style.backgroundColor = 'rgb(10, 20, 30)';

        d.api.peekEdgeGroup('left', true);
        expect(peek()!.style.backgroundColor).toBe('rgb(10, 20, 30)');

        d.dispose();
    });

    test('the title bar takes the tab-bar colour, the backdrop the group frame', () => {
        const d = make(true);
        collapsedEdgeWithPanel(d);
        // Distinct frame (group) vs tab-bar (tab strip) colours — in dark/spaced
        // themes the frame is the near-black inter-group gap colour, so the title
        // bar must take the lighter tab-bar colour rather than reading as black.
        strip(d).style.backgroundColor = 'rgb(11, 6, 17)'; // frame
        const stripBar = strip(d).querySelector(
            '.dv-tabs-and-actions-container'
        ) as HTMLElement;
        expect(stripBar).toBeTruthy();
        stripBar.style.backgroundColor = 'rgb(22, 18, 31)'; // tab bar

        d.api.peekEdgeGroup('left', true);
        const header = container.querySelector(
            '.dv-edge-peek-header'
        ) as HTMLElement;
        expect(header.style.backgroundColor).toBe('rgb(22, 18, 31)'); // tab bar
        expect(peek()!.style.backgroundColor).toBe('rgb(11, 6, 17)'); // frame

        d.dispose();
    });

    test('off (default): peeking is a no-op', () => {
        const d = make(undefined);
        collapsedEdgeWithPanel(d);

        expect(collapsed(d)).toBe(true);
        d.api.peekEdgeGroup('left', true);
        expect(peek()).toBeNull();

        d.dispose();
    });

    describe('docked (pinned) tool-window chrome', () => {
        test('pinning renders a docked title bar and moves tabs to the bottom', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d, 'Explorer');
            expect(collapsed(d)).toBe(true);

            // pin (expand)
            d.api.peekEdgeGroup('left', true);
            (
                container.querySelector('.dv-edge-peek-pin') as HTMLElement
            ).click();
            expect(collapsed(d)).toBe(false);

            // docked chrome: a title bar inside the group + header at the bottom
            const bar = strip(d).querySelector(
                '.dv-edge-peek-header'
            ) as HTMLElement;
            expect(bar).toBeTruthy();
            expect(bar.querySelector('.dv-edge-peek-title')?.textContent).toBe(
                'Explorer'
            );
            expect(d.getEdgeGroupPanel('left')!.api.getHeaderPosition()).toBe(
                'bottom'
            );

            d.dispose();
        });

        test('auto-hiding (docked pin) removes the chrome and restores the strip orientation', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d, 'Explorer');
            d.api.peekEdgeGroup('left', true);
            (
                container.querySelector('.dv-edge-peek-pin') as HTMLElement
            ).click(); // dock
            expect(collapsed(d)).toBe(false);

            // the docked pushpin auto-hides
            (
                strip(d).querySelector('.dv-edge-peek-pin') as HTMLElement
            ).click();

            expect(collapsed(d)).toBe(true);
            expect(strip(d).querySelector('.dv-edge-peek-header')).toBeNull();
            // strip orientation restored to the edge position
            expect(d.getEdgeGroupPanel('left')!.api.getHeaderPosition()).toBe(
                'left'
            );

            d.dispose();
        });

        test('pinning tags the group as a tool window; auto-hiding untags it', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            d.api.peekEdgeGroup('left', true);

            // pin (dock) → the group is a tool window (spaced themes reshape its
            // rounding off this class)
            (
                container.querySelector('.dv-edge-peek-pin') as HTMLElement
            ).click();
            expect(strip(d).classList.contains('dv-edge-tool-window')).toBe(
                true
            );

            // the docked pushpin auto-hides → the tag is removed
            (
                strip(d).querySelector('.dv-edge-peek-pin') as HTMLElement
            ).click();
            expect(strip(d).classList.contains('dv-edge-tool-window')).toBe(
                false
            );

            d.dispose();
        });

        test('a theme switch re-resolves the docked title bar colour', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            const stripBar = strip(d).querySelector(
                '.dv-tabs-and-actions-container'
            ) as HTMLElement;
            stripBar.style.backgroundColor = 'rgb(22, 18, 31)';
            d.api.peekEdgeGroup('left', true);
            (
                container.querySelector('.dv-edge-peek-pin') as HTMLElement
            ).click(); // dock

            const bar = strip(d).querySelector(
                '.dv-edge-peek-header'
            ) as HTMLElement;
            expect(bar.style.backgroundColor).toBe('rgb(22, 18, 31)');

            // The colour is resolved once and set inline, so a runtime theme
            // change (which repaints the strip) must re-resolve it.
            stripBar.style.backgroundColor = 'rgb(237, 237, 238)';
            d.updateOptions({ theme: themeSlate });
            expect(bar.style.backgroundColor).toBe('rgb(237, 237, 238)');

            d.dispose();
        });

        test('a theme switch re-resolves the peek backdrop and title bar', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            strip(d).style.backgroundColor = 'rgb(11, 6, 17)'; // frame
            const stripBar = strip(d).querySelector(
                '.dv-tabs-and-actions-container'
            ) as HTMLElement;
            stripBar.style.backgroundColor = 'rgb(22, 18, 31)'; // tab bar
            d.api.peekEdgeGroup('left', true);

            strip(d).style.backgroundColor = 'rgb(28, 28, 28)';
            stripBar.style.backgroundColor = 'rgb(40, 40, 40)';
            d.updateOptions({ theme: themeSlateDark });

            const header = container.querySelector(
                '.dv-edge-peek-header'
            ) as HTMLElement;
            expect(header.style.backgroundColor).toBe('rgb(40, 40, 40)');
            expect(peek()!.style.backgroundColor).toBe('rgb(28, 28, 28)');

            d.dispose();
        });

        test('the docked title bar has no close button', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            d.api.pinEdgeGroup('left');

            expect(strip(d).querySelector('.dv-edge-peek-header')).toBeTruthy();
            expect(strip(d).querySelector('.dv-edge-peek-close')).toBeNull();

            d.dispose();
        });

        test("a docked tab's close button closes the panel", () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            d.api.pinEdgeGroup('left');

            fireEvent.click(closeButton(tabs(d)[0]));

            expect(d.panels.find((p) => p.id === 'p1')).toBeUndefined();

            d.dispose();
        });
    });

    describe('accessibility', () => {
        test('Enter on a focused tab toggles the peek (focus into content)', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            const tab = tabs(d)[0];
            tab.focus();

            fireEvent.keyDown(tab, { key: 'Enter' });
            expect(peek()).toBeTruthy();
            expect(peek()!.contains(document.activeElement)).toBe(true);

            fireEvent.keyDown(tab, { key: 'Enter' });
            expect(peek()).toBeNull();

            d.dispose();
        });

        test('Enter on a tab closes a context menu opened on it, and peeks', () => {
            const d = make(true, { getTabContextMenuItems: () => ['close'] });
            collapsedEdgeWithPanel(d);
            const tab = tabs(d)[0];
            tab.focus();
            fireEvent.contextMenu(tab);
            expect(document.querySelector('.dv-context-menu')).not.toBeNull();

            const notCancelled = fireEvent.keyDown(tab, { key: 'Enter' });
            expect(notCancelled).toBe(true);
            expect(document.querySelector('.dv-context-menu')).toBeNull();
            expect(peek()).toBeTruthy();

            d.dispose();
        });

        test('a menu opened on the tab is part of the peek', () => {
            const d = make(true, { getTabContextMenuItems: () => ['close'] });
            collapsedEdgeWithPanel(d);
            const tab = tabs(d)[0];
            tab.focus();
            fireEvent.keyDown(tab, { key: 'Enter' });
            expect(peek()).toBeTruthy();

            tab.focus();
            fireEvent.contextMenu(tab);
            const item = document.querySelector<HTMLElement>(
                '.dv-context-menu-item'
            )!;
            // jsdom boxes are all empty, so place the item outside the peek
            jest.spyOn(item, 'getBoundingClientRect').mockReturnValue({
                left: 500,
                top: 500,
                width: 100,
                height: 20,
            } as DOMRect);
            item.focus();

            expect(document.activeElement).toBe(item);
            expect(peek()).toBeTruthy();

            fireEvent.pointerDown(item, { clientX: 550, clientY: 510 });
            expect(peek()).toBeTruthy();
            fireEvent.pointerDown(document.body, {
                clientX: 550,
                clientY: 510,
            });
            expect(peek()).toBeNull();

            d.dispose();
        });

        test('Space on a tab is default-prevented and peeks', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            const tab = tabs(d)[0];
            tab.focus();

            const notCancelled = fireEvent.keyDown(tab, { key: ' ' });
            expect(notCancelled).toBe(false);
            expect(peek()).toBeTruthy();

            d.dispose();
        });

        test('Escape returns focus to the tab', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            const tab = tabs(d)[0];
            tab.focus();
            fireEvent.keyDown(tab, { key: 'Enter' });
            expect(peek()!.contains(document.activeElement)).toBe(true);

            document.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            );

            expect(peek()).toBeNull();
            expect(document.activeElement).toBe(tab);

            d.dispose();
        });

        test('Escape returns focus to the tab inside a shadow root', () => {
            // `document.activeElement` is the shadow host here, so the close
            // must read the shadow root's focus to see it was inside the peek.
            const shadowHost = document.createElement('div');
            document.body.appendChild(shadowHost);
            const shadow = shadowHost.attachShadow({ mode: 'open' });
            container = document.createElement('div');
            shadow.appendChild(container);
            const d = new DockviewComponent(container, {
                createComponent: () => new TestPanel(),
                autoHideEdgeGroups: true,
            });
            d.layout(1000, 1000);
            collapsedEdgeWithPanel(d);
            const tab = tabs(d)[0];
            tab.focus();
            fireEvent.keyDown(tab, { key: 'Enter' });
            expect(peek()?.contains(shadow.activeElement)).toBe(true);

            document.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            );

            expect(peek()).toBeNull();
            expect(shadow.activeElement).toBe(tab);

            d.dispose();
            shadowHost.remove();
        });

        test('focus landing outside the peek closes it (keyboard tab-away)', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d);
            d.api.peekEdgeGroup('left', true);
            expect(peek()).toBeTruthy();

            // the strip is the keep-open region (peek/header rects stay 0×0)
            jest.spyOn(strip(d), 'getBoundingClientRect').mockReturnValue({
                left: 0,
                top: 0,
                right: 40,
                bottom: 600,
                width: 40,
                height: 600,
                x: 0,
                y: 0,
                toJSON() {},
            } as DOMRect);

            const mkAt = (cx: number, cy: number): HTMLElement => {
                const el = document.createElement('button');
                document.body.appendChild(el);
                jest.spyOn(el, 'getBoundingClientRect').mockReturnValue({
                    left: cx - 5,
                    top: cy - 5,
                    right: cx + 5,
                    bottom: cy + 5,
                    width: 10,
                    height: 10,
                    x: cx - 5,
                    y: cy - 5,
                    toJSON() {},
                } as DOMRect);
                return el;
            };

            // focus inside the region → stays open
            const inside = mkAt(20, 300);
            inside.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            expect(peek()).toBeTruthy();

            // focus outside → closes
            const outside = mkAt(500, 500);
            outside.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            expect(peek()).toBeNull();

            inside.remove();
            outside.remove();
            d.dispose();
        });

        test('announces the panel when peeked and when pinned', () => {
            const messages: string[] = [];
            const d = make(true, {
                announcer: (e) => messages.push(e.message),
            });
            collapsedEdgeWithPanel(d, 'Explorer');

            d.api.peekEdgeGroup('left', true);
            expect(messages).toContain('Explorer shown');

            (
                container.querySelector('.dv-edge-peek-pin') as HTMLElement
            ).click();
            expect(messages).toContain('Explorer pinned');

            d.dispose();
        });

        test('the pin is renamed when the messages option changes', () => {
            const d = make(true);
            collapsedEdgeWithPanel(d, 'Explorer');
            const pin = () =>
                container.querySelector<HTMLElement>('.dv-edge-peek-pin')!;
            const messages = (suffix: string) => ({
                edgeGroupPin: () => `Épingler ${suffix}`,
                edgeGroupAutoHide: () => `Masquer ${suffix}`,
            });

            d.api.peekEdgeGroup('left', true);
            d.updateOptions({ messages: messages('1') });
            expect(pin().getAttribute('aria-label')).toBe('Épingler 1');

            pin().click();
            expect(pin().getAttribute('aria-label')).toBe('Masquer 1');
            d.updateOptions({ messages: messages('2') });
            expect(pin().getAttribute('aria-label')).toBe('Masquer 2');
            expect(pin().title).toBe('Masquer 2');
            d.dispose();
        });

        test('takes its text from the messages option', () => {
            const messages: string[] = [];
            const d = make(true, {
                announcer: (e) => messages.push(e.message),
                messages: {
                    edgeGroupPin: () => 'Épingler',
                    edgePanelShown: (title) => `${title} affiché`,
                    edgePanelPinned: (title) => `${title} épinglé`,
                },
            });
            collapsedEdgeWithPanel(d, 'Explorer');

            d.api.peekEdgeGroup('left', true);
            const pin =
                container.querySelector<HTMLElement>('.dv-edge-peek-pin')!;
            expect(pin.title).toBe('Épingler');
            expect(pin.getAttribute('aria-label')).toBe('Épingler');
            pin.click();

            expect(messages).toEqual(
                expect.arrayContaining(['Explorer affiché', 'Explorer épinglé'])
            );
            d.dispose();
        });
    });
});
