import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { themeAbyss } from '../../dockview/theme';

test('a drag that ends before the next frame leaves the tab in view', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const dockview = new DockviewComponent(container, {
        theme: { ...themeAbyss, tabAnimation: 'smooth' },
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => {},
        }),
    });
    dockview.layout(1000, 600);
    dockview.addPanel({ id: 'a', component: 'default' });
    dockview.addPanel({ id: 'b', component: 'default' });
    const tab = container.querySelector('.dv-tab')!;
    const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));

    fireEvent.dragStart(tab);
    await frame();
    expect(tab.classList).toContain('dv-tab--dragging');
    fireEvent.dragEnd(tab);
    expect(tab.classList).not.toContain('dv-tab--dragging');

    fireEvent.dragStart(tab);
    fireEvent.dragEnd(tab);
    await frame();
    await frame();
    expect(tab.classList).not.toContain('dv-tab--dragging');

    dockview.dispose();
    container.remove();
});
