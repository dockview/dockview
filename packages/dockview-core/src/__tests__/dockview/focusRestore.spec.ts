import { DockviewComponent } from '../../dockview/dockviewComponent';
import { IContentRenderer } from '../../dockview/types';

class TestPanel implements IContentRenderer {
    readonly element = document.createElement('div');

    constructor() {
        this.element.appendChild(document.createElement('button'));
    }

    init(): void {
        // noop
    }
}

describe('focus restore', () => {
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
    };

    const add = (id: string, direction?: 'right') =>
        dockview.addPanel({
            id,
            component: 'default',
            position: direction && { direction },
        });

    const focused = () =>
        (container.getRootNode() as Document | ShadowRoot).activeElement;

    const buttonIn = (id: string) =>
        dockview
            .getGroupPanel(id)!
            .view.content.element.querySelector('button')!;

    const content = () =>
        dockview.activeGroup!.element.querySelector('.dv-content-container');

    const activeTab = () =>
        dockview.activeGroup!.element.querySelector<HTMLElement>(
            '.dv-tab[aria-selected="true"]'
        )!;

    afterEach(() => {
        dockview.dispose();
        host.remove();
    });

    test.each([
        false,
        true,
    ])('closing the panel with focus moves focus to the next one (shadow root: %p)', (shadow) => {
        make({ shadow });
        add('p1');
        const p2 = add('p2');
        buttonIn('p2').focus();
        expect(focused()).toBe(buttonIn('p2'));

        p2.api.close();
        expect(dockview.activePanel?.id).toBe('p1');
        expect(focused()).toBe(content());
    });

    test('closing a panel from its tab moves focus to the active tab', () => {
        make();
        add('p1');
        const p2 = add('p2');
        activeTab().focus();

        p2.api.close();
        expect(dockview.activePanel?.id).toBe('p1');
        expect(focused()).toBe(activeTab());
    });

    test('closing the group with focus moves focus to the next group', () => {
        make();
        add('p1');
        const p2 = add('p2', 'right');
        buttonIn('p2').focus();

        p2.api.close();
        expect(dockview.groups).toHaveLength(1);
        expect(focused()).toBe(content());
    });

    test('maximizing another group moves focus to it', () => {
        make();
        add('p1');
        const p2 = add('p2', 'right');
        buttonIn('p1').focus();
        // jsdom has no layout. A browser leaves focus on the hidden element
        // until its next frame.
        buttonIn('p1').checkVisibility = () => !p2.group.api.isMaximized();

        p2.group.api.maximize();
        expect(focused()).toBe(content());
        expect(p2.group.element.contains(focused())).toBe(true);
    });

    test('maximizing the group with focus leaves focus where it is', () => {
        make();
        add('p1');
        const p2 = add('p2', 'right');
        buttonIn('p2').focus();

        p2.group.api.maximize();
        expect(focused()).toBe(buttonIn('p2'));
        p2.group.api.exitMaximized();
        expect(focused()).toBe(buttonIn('p2'));
    });

    test.each([
        'group',
        'edge group',
    ])('hiding the %s with focus moves focus to one that is shown', (kind) => {
        make();
        add('p1');
        dockview.addEdgeGroup('left', { id: 'edge' });
        const hidden = dockview.addPanel({
            id: 'p2',
            component: 'default',
            position:
                kind === 'group'
                    ? { direction: 'right' }
                    : { referenceGroup: 'edge', direction: 'within' },
        });
        buttonIn('p2').focus();
        const isShown = () => dockview.isGroupShown(hidden.group);
        buttonIn('p2').checkVisibility = isShown;
        hidden.group.element.checkVisibility = isShown;
        const origins: string[] = [];
        dockview.onDidActivePanelChange(({ origin }) => origins.push(origin));
        // a new listener is told the current one
        origins.length = 0;

        if (kind === 'group') {
            hidden.group.api.setVisible(false);
        } else {
            dockview.api.setEdgeGroupVisible('left', false);
        }

        expect(dockview.activePanel?.id).toBe('p1');
        expect(focused()).toBe(content());
        // the app hid it, not the user
        expect(origins).toEqual(['api']);
    });

    test('collapsing the edge group with focus moves focus to its tab', () => {
        make();
        add('p1');
        dockview.addEdgeGroup('left', { id: 'edge' });
        const { group } = dockview.addPanel({
            id: 'p2',
            component: 'default',
            position: { referenceGroup: 'edge', direction: 'within' },
        });
        buttonIn('p2').focus();
        const area = group.element.querySelector<HTMLElement>(
            '.dv-content-container'
        )!;
        buttonIn('p2').checkVisibility = () => !group.api.isCollapsed();
        // a browser doesn't focus an element that isn't shown
        area.focus = () => undefined;

        group.api.collapse();
        expect(focused()).toBe(activeTab());
        expect(dockview.activePanel?.id).toBe('p2');
    });

    test("focus in a panel's own shadow root goes back to that element", () => {
        make();
        const { element } = add('p1').view.content;
        const widget = document.createElement('div');
        const field = document.createElement('input');
        widget.attachShadow({ mode: 'open' }).appendChild(field);
        element.appendChild(widget);
        field.focus();
        expect(focused()).toBe(widget);

        dockview.addFloatingGroup(dockview.getGroupPanel('p1')!);
        expect(widget.shadowRoot!.activeElement).toBe(field);
        expect(widget.hasAttribute('tabindex')).toBe(false);
    });

    test('moving or floating a panel keeps focus on the element in it', () => {
        make();
        add('p1');
        add('p2', 'right');
        const p3 = add('p3');
        const button = buttonIn('p3');
        button.focus();

        p3.api.moveTo({ group: dockview.getGroupPanel('p1')!.group });
        expect(focused()).toBe(button);
        p3.group.api.moveTo({ position: 'bottom' });
        expect(focused()).toBe(button);
        dockview.addFloatingGroup(p3);
        expect(p3.api.location.type).toBe('floating');
        expect(focused()).toBe(button);
    });

    test('adding a group beside a panel keeps focus on the element in it', () => {
        make();
        add('p1');
        add('p2', 'right');
        const button = buttonIn('p2');
        button.focus();

        dockview.addPanel({
            id: 'p3',
            component: 'default',
            position: { referencePanel: 'p2', direction: 'below' },
        });
        expect(focused()).toBe(button);
    });

    test('moving a panel from its tab focuses its new tab', () => {
        make();
        add('p1');
        const p2 = add('p2', 'right');
        activeTab().focus();

        p2.api.moveTo({ group: dockview.getGroupPanel('p1')!.group });
        expect(dockview.activePanel?.id).toBe('p2');
        expect(focused()).toBe(activeTab());
    });

    test('moving a panel behind another moves focus to the one shown', () => {
        make();
        add('p1');
        const p2 = add('p2', 'right');
        buttonIn('p2').focus();

        p2.api.moveTo({
            group: dockview.getGroupPanel('p1')!.group,
            skipSetActive: true,
        });
        expect(buttonIn('p2').isConnected).toBe(false);
        expect(focused()).toBe(content());
    });

    test('switching tab from the content moves focus to the new content', () => {
        make();
        const p1 = add('p1');
        add('p2');
        buttonIn('p2').focus();

        p1.api.setActive();
        expect(focused()).toBe(content());

        activeTab().focus();
        dockview.getGroupPanel('p2')!.api.setActive();
        expect((focused() as HTMLElement).classList).toContain('dv-tab');
    });

    // to `always` is covered in the browser tests: the new overlay is hidden
    // until it is placed
    test('changing the renderer from always keeps focus on the element in the panel', () => {
        make();
        const p1 = add('p1');
        p1.api.setRenderer('always');
        buttonIn('p1').focus();

        p1.api.setRenderer('onlyWhenVisible');
        expect(focused()).toBe(buttonIn('p1'));
    });

    test('a tab of a dock inside a panel is not taken for one of the same id here', () => {
        make();
        add('p1');
        add('p2', 'right');
        const outer = add('p3', 'right');
        add('p4', 'right').api.setActive();
        const inner = document.createElement('div');
        outer.view.content.element.appendChild(inner);
        const nested = new DockviewComponent(inner, {
            createComponent: () => new TestPanel(),
        });
        nested.layout(500, 500);
        nested.addPanel({ id: 'p1', component: 'default' });
        inner.querySelector<HTMLElement>('.dv-tab')!.focus();

        dockview.api.getPanel('p3')!.api.close();
        expect(focused()).toBe(content());
        nested.dispose();
    });

    test('an app that moves focus as the tab switches keeps it there', () => {
        make();
        const p1 = add('p1');
        add('p2');
        buttonIn('p2').focus();
        p1.api.onDidActiveChange(() => buttonIn('p1').focus());

        p1.api.setActive();
        expect(focused()).toBe(buttonIn('p1'));
    });

    test('focus outside the dock is left alone, and so is none at all', () => {
        make();
        const p1 = add('p1');
        const p2 = add('p2');
        add('p3');
        const outside = document.createElement('button');
        host.appendChild(outside);
        outside.focus();
        p1.api.close();
        expect(focused()).toBe(outside);

        outside.blur();
        p2.api.close();
        expect(focused()).toBe(document.body);
    });

    test('focus the app moves during the change is left alone', () => {
        make();
        add('p1');
        const p2 = add('p2');
        const outside = document.createElement('button');
        host.appendChild(outside);
        buttonIn('p2').focus();
        dockview.onDidRemovePanel(() => outside.focus());

        p2.api.close();
        expect(focused()).toBe(outside);
    });
});
