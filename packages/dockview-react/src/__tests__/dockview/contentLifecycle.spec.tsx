import React from 'react';
import { act, render } from '@testing-library/react';
import { DockviewApi, DockviewReadyEvent, IDockviewPanelProps } from 'dockview';
import { DockviewReact } from '../../dockview/dockview';

/**
 * The React binding under the content lifecycle hook: a deferred panel mounts
 * its component only on createContent(), and releaseContent() unmounts it
 * (effects cleaned up, state lost) so a later createContent() mounts afresh.
 */
describe('dockview-react content lifecycle', () => {
    let log: string[];

    const Panel = (props: IDockviewPanelProps) => {
        const [n] = React.useState(() => Math.random());
        React.useEffect(() => {
            log.push(`mount:${props.api.id}`);
            const d = props.api.onWillReleaseContent(() =>
                log.push(`save:${props.api.id}`)
            );
            return () => {
                d.dispose();
                log.push(`unmount:${props.api.id}`);
            };
        }, [props.api]);
        return <div data-testid={props.api.id} data-n={n} />;
    };

    function setup(defer: boolean): {
        getApi: () => DockviewApi;
        container: HTMLElement;
    } {
        log = [];
        let api: DockviewApi | undefined;
        const { container } = render(
            <DockviewReact
                components={{ default: Panel }}
                defaultRenderer="always"
                deferContent={() => defer}
                onReady={(e: DockviewReadyEvent) => (api = e.api)}
            />
        );
        return { getApi: () => api!, container };
    }

    test('deferred panel mounts on createContent and remounts after release', () => {
        const { getApi, container } = setup(true);
        act(() => {
            getApi().layout(1000, 800);
            getApi().addPanel({ id: 'a', component: 'default' });
        });
        expect(log).toEqual([]);
        expect(container.querySelector('[data-testid="a"]')).toBe(null);

        const panel = getApi().getPanel('a')!;
        act(() => panel.api.createContent());
        expect(log).toEqual(['mount:a']);
        const first = container.querySelector('[data-testid="a"]')!;
        expect(first).not.toBe(null);
        const n1 = first.getAttribute('data-n');

        act(() => panel.api.releaseContent());
        expect(log).toEqual(['mount:a', 'save:a', 'unmount:a']);
        expect(container.querySelector('[data-testid="a"]')).toBe(null);

        act(() => panel.api.createContent());
        expect(log).toEqual(['mount:a', 'save:a', 'unmount:a', 'mount:a']);
        const second = container.querySelector('[data-testid="a"]')!;
        expect(second).not.toBe(null);
        expect(second.getAttribute('data-n')).not.toBe(n1);
    });
});
