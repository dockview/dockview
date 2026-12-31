import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * What is active after a popout window closes: whatever was active before,
 * wherever its groups came from and go back to.
 */
describe('closing a popout window', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const add = (id: string, options: object = {}) =>
        api.addPanel({ id, component: 'default', ...options });
    const popout = async (whole: 'panel' | 'group') => {
        const popped = api.getPanel('popped')!;
        await api.addPopoutGroup(whole === 'panel' ? popped : popped.group);
    };

    /** Each arrangement leaves `popped` in a window. */
    const ORIGINS: Record<string, () => Promise<void>> = {
        'a grid group': async () => {
            add('popped', { position: { direction: 'right' } });
            await popout('group');
        },
        'a grid panel, alone in its group': async () => {
            add('popped', { position: { direction: 'right' } });
            await popout('panel');
        },
        'a grid panel, beside another': async () => {
            add('sibling', { position: { direction: 'right' } });
            add('popped', { position: { referencePanel: 'sibling' } });
            await popout('panel');
        },
        'a grid group that has since closed': async () => {
            add('popped', { position: { direction: 'right' } });
            await popout('group');
            const popped = api.getPanel('popped')!.group;
            api.removeGroup(
                api.groups.find((g) => g.size === 0 && g !== popped)!
            );
        },
        'a floating group': async () => {
            add('popped', { floating: { width: 400, height: 300 } });
            await popout('group');
        },
        'a floating panel, beside another': async () => {
            add('sibling', { floating: { width: 400, height: 300 } });
            add('popped', { position: { referencePanel: 'sibling' } });
            await popout('panel');
        },
        'an edge panel, beside another': async () => {
            api.addEdgeGroup('left', { id: 'edge' });
            add('sibling', { position: { referenceGroup: 'edge' } });
            add('popped', { position: { referenceGroup: 'edge' } });
            await popout('panel');
        },
        'an edge panel': async () => {
            api.addEdgeGroup('left', { id: 'edge' });
            add('popped', { position: { referenceGroup: 'edge' } });
            await popout('panel');
        },
    };

    /** What else is in the window. */
    const CONTENTS: Record<string, () => void> = {
        'on its own': () => {},
        'with another tab': () => {
            add('tab', { position: { referencePanel: 'popped' } });
        },
        'with another group': () => {
            add('member', {
                position: { referencePanel: 'popped', direction: 'right' },
            });
        },
    };

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        window.open = () =>
            fromPartial<Window>({ ...setupMockWindow(), focus: () => {} });
        dockview = new DockviewComponent(container, {
            createComponent: () => {
                const element = document.createElement('div');
                element.tabIndex = 0;
                return { element, init: () => {} };
            },
        });
        dockview.layout(1000, 600);
        api = dockview.api;
        add('first');
        add('other', { position: { direction: 'right' } });
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const CASES = Object.keys(ORIGINS).flatMap((origin) =>
        [
            ['on its own', 'popped'],
            ['on its own', 'other'],
            ['with another tab', 'popped'],
            ['with another tab', 'tab'],
            ['with another tab', 'other'],
            ['with another group', 'popped'],
            ['with another group', 'member'],
            ['with another group', 'other'],
            // the tab `popped` was beside
            ...(origin.endsWith('beside another')
                ? Object.keys(CONTENTS).map((content) => [content, 'sibling'])
                : []),
        ].map(([content, active]) => [origin, content, active] as const)
    );

    test.each(
        CASES
    )('opened from %s, %s: %s stays active', async (origin, content, active) => {
        await ORIGINS[origin]();
        CONTENTS[content]();
        const kept = api.getPanel(active)!;
        kept.api.setActive();
        const reported: (string | undefined)[] = [];
        api.onDidActivePanelChange(({ panel }) => reported.push(panel?.id));
        // a new listener is told the current panel
        reported.length = 0;

        api.getPopouts()[0].window.close();

        expect(api.getPopouts()).toHaveLength(0);
        expect(api.activePanel?.id).toBe(active);
        expect(api.activeGroup).toBe(kept.group);
        expect(kept.group.activePanel).toBe(kept);
        expect(api.groups.filter((group) => group.api.isActive)).toEqual([
            kept.group,
        ]);
        expect(reported).toEqual([]);
    });

    describe.each([
        'a floating panel, beside another',
        'an edge panel, beside another',
    ])('opened from %s', (origin) => {
        test.each([
            'popped',
            'sibling',
        ])('a maximised group stays maximised while %s has focus', async (active) => {
            await ORIGINS[origin]();
            api.getPanel('other')!.api.maximize();
            // unlike `setActive`, focus keeps the maximise
            api.getPanel(active)!.view.content.element.focus();
            await new Promise((resolve) => setTimeout(resolve, 5));
            expect(api.activePanel?.id).toBe(active);
            expect(api.hasMaximizedGroup()).toBe(true);

            api.getPopouts()[0].window.close();

            expect(api.activePanel?.id).toBe(active);
            expect(api.hasMaximizedGroup()).toBe(true);
        });
    });

    test('a panel that goes back behind a maximised group is shown', async () => {
        await ORIGINS['a grid group']();
        api.getPanel('other')!.api.maximize();
        api.getPanel('popped')!.view.content.element.focus();
        await new Promise((resolve) => setTimeout(resolve, 5));

        api.getPopouts()[0].window.close();

        expect(api.activePanel?.id).toBe('popped');
        expect(api.hasMaximizedGroup()).toBe(false);
        expect(api.getPanel('popped')!.api.isVisible).toBe(true);
    });

    test('into the active group, which is empty, reports its panel active', async () => {
        dockview.updateOptions({ closeEmptyGroups: false });
        await ORIGINS['a grid panel, beside another']();
        const { group } = api.getPanel('sibling')!;
        api.getPanel('sibling')!.api.close();
        group.api.setActive();
        expect(api.activePanel).toBeUndefined();
        let reported: string | undefined;
        api.onDidActivePanelChange(({ panel }) => {
            reported = panel?.id;
        });

        api.getPopouts()[0].window.close();

        expect(api.activePanel?.id).toBe('popped');
        expect(reported).toBe('popped');
    });
});
