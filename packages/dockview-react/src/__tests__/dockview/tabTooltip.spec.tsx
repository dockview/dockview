import React from 'react';
import { act, render } from '@testing-library/react';
import {
    DockviewApi,
    DockviewReadyEvent,
    IDockviewPanelHeaderProps,
    IDockviewPanelProps,
} from 'dockview';
import { DockviewReact } from '../../dockview/dockview';
import { DockviewDefaultTab } from '../../dockview/defaultTab';

const components = {
    default: (_props: IDockviewPanelProps) => <div />,
};

function hover(container: HTMLElement, id: string): string | null {
    const tab = container.querySelector<HTMLElement>(
        `.dv-tab[data-tab-panel-id="${id}"]`
    )!;
    tab.dispatchEvent(new Event('pointerenter'));
    return tab.getAttribute('title');
}

describe('react tab tooltips', () => {
    test('a React tab component reports truncation through props.setTooltip', () => {
        let cut = false;
        const ChartTab = (props: IDockviewPanelHeaderProps) => {
            React.useEffect(() => {
                props.setTooltip(undefined, () => cut);
            }, []);
            return <span>{props.api.title}</span>;
        };
        let api!: DockviewApi;
        const { container } = render(
            <DockviewReact
                components={components}
                tabComponents={{ chart: ChartTab }}
                onReady={(e: DockviewReadyEvent) => {
                    api = e.api;
                }}
            />
        );
        act(() => {
            api.addPanel({
                id: 'a',
                component: 'default',
                tabComponent: 'chart',
                title: 'Alpha',
            });
        });
        expect(hover(container, 'a')).toBeNull();
        cut = true;
        expect(hover(container, 'a')).toBe('Alpha');
    });

    test('DockviewDefaultTab is measured like the core default tab and does not leak setTooltip to the DOM', () => {
        const error = jest.spyOn(console, 'error').mockImplementation();
        let api!: DockviewApi;
        const { container } = render(
            <DockviewReact
                components={components}
                defaultTabComponent={DockviewDefaultTab}
                onReady={(e: DockviewReadyEvent) => {
                    api = e.api;
                }}
            />
        );
        act(() => {
            api.addPanel({ id: 'a', component: 'default', title: 'Alpha' });
        });
        const label = container.querySelector<HTMLElement>(
            '.dv-default-tab-content'
        )!;
        Object.defineProperty(label, 'scrollWidth', { value: 300 });
        Object.defineProperty(label, 'clientWidth', { value: 100 });
        expect(hover(container, 'a')).toBe('Alpha');
        expect(
            container.querySelector('[settooltip], [setTooltip]')
        ).toBeNull();
        expect(error).not.toHaveBeenCalled();
        error.mockRestore();
    });
});
