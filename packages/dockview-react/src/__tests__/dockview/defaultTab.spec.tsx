import { fireEvent, render, screen } from '@testing-library/react';
import { DockviewDefaultTab } from '../../dockview/defaultTab';
import React, { act } from 'react';
import { fromPartial } from '@total-typescript/shoehorn';
import {
    DockviewApi,
    DockviewPanelApi,
    PinnedChangeEvent,
    TitleEvent,
} from 'dockview';
import {
    DockviewEmitter as Emitter,
    DockviewDisposable as Disposable,
} from 'dockview';

describe('defaultTab', () => {
    test('has close button by default', async () => {
        const api = fromPartial<DockviewPanelApi>({
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        expect(element.querySelector('.dv-default-tab-action')).toBeTruthy();
    });

    test('that the close button is for the pointer only', () => {
        const api = fromPartial<DockviewPanelApi>({
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={fromPartial<DockviewApi>({})}
                params={{}}
            />
        );

        expect(screen.queryByRole('button', { hidden: true })).toBeNull();
        const action = screen
            .getByTestId('dockview-dv-default-tab')
            .querySelector('.dv-default-tab-action')!;
        expect(action.getAttribute('aria-hidden')).toBe('true');
        expect(action.hasAttribute('tabindex')).toBe(false);
    });

    test('that title is displayed', async () => {
        const api = fromPartial<DockviewPanelApi>({
            title: 'test_title',
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        expect(
            element.querySelector('.dv-default-tab-content')?.textContent
        ).toBe('test_title');
    });

    test('that title is updated', async () => {
        const onDidTitleChange = new Emitter<TitleEvent>();

        const api = fromPartial<DockviewPanelApi>({
            title: 'test_title',
            onDidTitleChange: onDidTitleChange.event,
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
            />
        );

        let element = await screen.getByTestId('dockview-dv-default-tab');
        expect(
            element.querySelector('.dv-default-tab-content')?.textContent
        ).toBe('test_title');

        act(() => {
            onDidTitleChange.fire({ title: 'test_title_2' });
        });

        element = await screen.getByTestId('dockview-dv-default-tab');
        expect(
            element.querySelector('.dv-default-tab-content')?.textContent
        ).toBe('test_title_2');
    });

    test('has no close button when hideClose=true', async () => {
        const api = fromPartial<DockviewPanelApi>({
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
                hideClose={true}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        expect(element.querySelector('.dv-default-tab-action')).toBeNull();
    });

    test('that settings closeActionOverride skips api.close()', async () => {
        const api = fromPartial<DockviewPanelApi>({
            close: jest.fn(),
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        const closeActionOverride = jest.fn();

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
                closeActionOverride={closeActionOverride}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        const btn = element.querySelector(
            '.dv-default-tab-action'
        ) as HTMLElement;
        fireEvent.click(btn);

        expect(closeActionOverride).toHaveBeenCalledTimes(1);
        expect(api.close).toHaveBeenCalledTimes(0);
    });

    test('that clicking close calls api.close()', async () => {
        const api = fromPartial<DockviewPanelApi>({
            close: jest.fn(),
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        const btn = element.querySelector(
            '.dv-default-tab-action'
        ) as HTMLElement;
        fireEvent.click(btn);

        expect(api.close).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['api.close()', false],
        ['closeActionOverride', true],
    ])('that a close click prevented by a capture listener on the tab does not call %s', (_name, override) => {
        const api = fromPartial<DockviewPanelApi>({
            close: jest.fn(),
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const closeActionOverride = jest.fn();
        const closed = override ? closeActionOverride : api.close;

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={fromPartial<DockviewApi>({})}
                params={{}}
                closeActionOverride={override ? closeActionOverride : undefined}
            />
        );

        const element = screen.getByTestId('dockview-dv-default-tab');
        const btn = element.querySelector(
            '.dv-default-tab-action'
        ) as HTMLElement;
        let veto = true;
        element.addEventListener(
            'click',
            (event) => {
                if (veto) {
                    event.preventDefault();
                }
            },
            true
        );

        fireEvent.click(btn);
        expect(closed).not.toHaveBeenCalled();

        veto = false;
        fireEvent.click(btn);
        expect(closed).toHaveBeenCalledTimes(1);
    });

    test('that the pin glyph reflects the pinned state', async () => {
        const onDidChangePinned = new Emitter<PinnedChangeEvent>();

        const api = fromPartial<DockviewPanelApi>({
            isPinned: false,
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: onDidChangePinned.event,
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
            />
        );

        let element = await screen.getByTestId('dockview-dv-default-tab');
        expect(element.querySelector('.dv-tab-pin')).toBeNull();

        act(() => {
            onDidChangePinned.fire({ isPinned: true });
        });

        element = await screen.getByTestId('dockview-dv-default-tab');
        expect(element.querySelector('.dv-tab-pin')).toBeTruthy();

        act(() => {
            onDidChangePinned.fire({ isPinned: false });
        });

        element = await screen.getByTestId('dockview-dv-default-tab');
        expect(element.querySelector('.dv-tab-pin')).toBeNull();
    });

    test('that a middle-click is left to core and does not close from the renderer', async () => {
        const api = fromPartial<DockviewPanelApi>({
            close: jest.fn(),
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={fromPartial<DockviewApi>({})}
                params={{}}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        fireEvent(
            element,
            new MouseEvent('pointerdown', { button: 1, bubbles: true })
        );
        fireEvent(
            element,
            new MouseEvent('pointerup', { button: 1, bubbles: true })
        );

        expect(api.close).not.toHaveBeenCalled();
    });

    test('that host pointer handlers are forwarded', async () => {
        const onPointerDown = jest.fn();
        const api = fromPartial<DockviewPanelApi>({
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={fromPartial<DockviewApi>({})}
                params={{}}
                onPointerDown={onPointerDown}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        fireEvent(
            element,
            new MouseEvent('pointerdown', { button: 0, bubbles: true })
        );

        expect(onPointerDown).toHaveBeenCalledTimes(1);
    });

    test('has close button when hideClose=false', async () => {
        const api = fromPartial<DockviewPanelApi>({
            onDidTitleChange: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
            onDidChangePinned: jest
                .fn()
                .mockImplementation(() => Disposable.NONE),
        });
        const containerApi = fromPartial<DockviewApi>({});
        const params = {};

        render(
            <DockviewDefaultTab
                tabLocation="header"
                api={api}
                containerApi={containerApi}
                params={params}
                hideClose={false}
            />
        );

        const element = await screen.getByTestId('dockview-dv-default-tab');
        expect(element.querySelector('.dv-default-tab-action')).toBeTruthy();
    });
});
